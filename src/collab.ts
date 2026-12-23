// Collaboration core: CRDT design + dependency-free pure functions.
//
// Design (implemented in the app shell with Yjs; see ARCHITECTURE.md appendix):
//  - One Y.Doc per project. The script lives in a Y.XmlFragment mirroring the
//    ProseMirror doc (y-prosemirror), one XML element per ScriptNode kind,
//    attributes id/kind/sceneNumber/revisionId. Text inside elements is
//    Y.XmlText, so character-level concurrent edits merge without conflicts.
//  - Metadata (scene colours, tags, shots, beats) lives in Y.Maps keyed by
//    stable node id; comments in a Y.Array of Y.Maps (thread = one map with
//    a nested Y.Array of replies); presence via Yjs Awareness (ephemeral,
//    never persisted): { user, color, cursorNodeId, selectionRange }.
//  - Offline: Yjs updates are append-only and merge in any order; the local
//    store keeps the update log + periodic full-state snapshots. Transport
//    (websocket/WebRTC/file exchange) is pluggable and not required offline.
//  - Fountain file on disk remains the human-readable truth; the CRDT state
//    is a collaboration layer over the same ScriptNode[] model.
//
// This module implements the parts that are testable without Yjs: stable
// node-id assignment, a deterministic operation log (used for snapshot
// diffs, audit, and as the offline-merge fallback), log compaction, and
// comment-thread/presence merging. Conflict rule for concurrent whole-block
// text replacement in the op log: last-writer-wins by (lamport, clientId);
// character-level merging is Yjs's job in the live editor.
import type { Comment, ID, ScriptNode } from './types.ts';

/** Structural description of the Yjs schema (no Yjs dependency here). */
export const COLLAB_SCHEMA = {
  doc: 'Y.Doc (one per project)',
  script: 'Y.XmlFragment "script" — element per ScriptNode kind, attrs id/sceneNumber/revisionId, Y.XmlText content',
  sceneMeta: 'Y.Map "sceneMeta" — sceneId -> { color, synopsis, status, arcs }',
  tags: 'Y.Map "tags" — tagId -> BreakdownTag',
  shots: 'Y.Map "shots" — shotId -> Shot',
  beats: 'Y.Map "beats" — beatId -> Beat',
  comments: 'Y.Array "comments" — Y.Map per thread { id, nodeId, author, body, resolved, replies: Y.Array }',
  awareness: 'Awareness (ephemeral) — { user, color, cursorNodeId, selection: {from,to} | null, updatedAt }',
} as const;

export interface Presence {
  clientId: string; user: string; color: string;
  cursorNodeId?: ID; selection?: { from: number; to: number } | null;
  updatedAt: number; // epoch ms
}
/** Drop presence entries older than ttlMs (crashed/closed clients). */
export function prunePresence(list: Presence[], now: number, ttlMs = 30_000): Presence[] {
  // Far-future updatedAt (clock poison) would otherwise never expire and
  // would win every mergePresence; allow one TTL of clock skew.
  return list.filter(p => Number.isFinite(p.updatedAt)
    && now - p.updatedAt <= ttlMs && p.updatedAt - now <= ttlMs);
}

/**
 * Assign stable, globally-unique ids to nodes that lack one (or carry a
 * throwaway parser id like "n7"). Existing stable ids are preserved so
 * comments/tags/shots keep pointing at the right block across merges.
 * Id format: `${clientId}-${counter}` — collision-free across clients
 * without coordination, sortable per client.
 */
export function assignNodeIds(
  nodes: ScriptNode[], clientId: string, startCounter = 1,
): { nodes: ScriptNode[]; nextCounter: number } {
  let counter = Number.isFinite(startCounter) ? Math.max(1, Math.floor(startCounter)) : 1;
  // Prescan: reserve every existing stable id first, so a minted
  // `${clientId}-1` can never collide with a stable id later in the list.
  const reserved = new Set(nodes.map(n => n.id)
    .filter(id => id && !/^n\d+$/.test(id)));
  const seen = new Set<string>();
  const out = nodes.map(n => {
    const stable = n.id && !/^n\d+$/.test(n.id) && !seen.has(n.id);
    let id: string;
    if (stable) id = n.id;
    else {
      do { id = `${clientId}-${counter++}`; }
      while (reserved.has(id) || seen.has(id));
    }
    seen.add(id);
    return id === n.id ? n : { ...n, id };
  });
  return { nodes: out, nextCounter: counter };
}

// --- Operation log ---
export type Op =
  | { type: 'insert'; nodeId: ID; index: number; node: ScriptNode; lamport: number; clientId: string }
  | { type: 'delete'; nodeId: ID; lamport: number; clientId: string }
  | { type: 'updateText'; nodeId: ID; text: string; lamport: number; clientId: string }
  | { type: 'move'; nodeId: ID; toIndex: number; lamport: number; clientId: string }
  | { type: 'setAttr'; nodeId: ID; attr: string; value: unknown; lamport: number; clientId: string };

/** Deterministic total order for concurrent ops: (lamport, clientId). */
export function sortOps(ops: Op[]): Op[] {
  // Deterministic tie-break for same (lamport, clientId) fork ops:
  // arrival order must not decide the winner.
  return [...ops].sort((a, b) =>
    a.lamport - b.lamport
    || (a.clientId < b.clientId ? -1 : a.clientId > b.clientId ? 1 : 0)
    || (JSON.stringify(a) < JSON.stringify(b) ? -1
      : JSON.stringify(a) > JSON.stringify(b) ? 1 : 0));
}

/** Apply an op log to a node list (pure; input not mutated). */
export function applyOps(nodes: ScriptNode[], ops: Op[]): ScriptNode[] {
  let out = [...nodes];
  for (const op of sortOps(ops)) {
    switch (op.type) {
      case 'insert':
        if (!out.some(n => n.id === op.nodeId))
          out.splice(Math.max(0, Math.min(op.index, out.length)), 0, op.node);
        break;
      case 'delete': out = out.filter(n => n.id !== op.nodeId); break;
      case 'updateText':
        out = out.map(n => n.id === op.nodeId ? { ...n, text: op.text } as ScriptNode : n);
        break;
      case 'move': {
        const i = out.findIndex(n => n.id === op.nodeId);
        if (i >= 0) {
          const [node] = out.splice(i, 1);
          out.splice(Math.max(0, Math.min(op.toIndex, out.length)), 0, node);
        }
        break;
      }
      case 'setAttr':
        out = out.map(n => n.id === op.nodeId
          ? { ...n, [op.attr]: op.value } as ScriptNode : n);
        break;
    }
  }
  return out;
}

/**
 * Compact an op log without changing its effect on ANY base state.
 *
 * Only provably-safe drops are made: an updateText/setAttr superseded by a
 * later updateText/setAttr for the same node (and attr) is dead — text and
 * attrs don't affect positions, and whatever incarnation of the node the
 * earlier write landed on, the later write overwrites it (or the node is
 * deleted/reinserted in between, making the earlier write moot).
 *
 * Insert/delete/move are never dropped: their indices are absolute, so
 * removing one shifts where later inserts/moves land (insert A, insert B
 * at index 1, delete A ≠ insert B at index 1), an insert of an id already
 * in the base is a no-op whose paired delete still deletes the base node,
 * and a superseded move still changes the list that intermediate inserts
 * were positioned against. The previous implementation cancelled
 * insert+delete pairs and kept only the last move; fuzzing found base
 * states where that changed the result, so it was removed.
 */
export function compactOps(ops: Op[]): Op[] {
  const sorted = sortOps(ops);
  // A setAttr 'id' write renames a node: writes before it may land on the
  // pre-rename incarnation and writes after it (addressed to the old id)
  // may land on a different node entirely, so an id write is a barrier —
  // a write is only superseded by a later same-target write with no id
  // rename of that node in between.
  const barrierAfter = new Map<string, number>();
  sorted.forEach((op, i) => {
    if (op.type === 'setAttr' && op.attr === 'id') barrierAfter.set(op.nodeId, i);
  });
  const lastIndex = new Map<string, number>();
  sorted.forEach((op, i) => {
    if (op.type === 'updateText') lastIndex.set(`text:${op.nodeId}`, i);
    if (op.type === 'setAttr' && op.attr !== 'id')
      lastIndex.set(`attr:${op.nodeId}:${op.attr}`, i);
  });
  const superseded = (key: string, nodeId: string, i: number): boolean => {
    const last = lastIndex.get(key);
    if (last === undefined || last === i) return false;
    const barrier = barrierAfter.get(nodeId);
    return barrier === undefined || !(i < barrier && barrier < last);
  };
  return sorted.filter((op, i) => {
    if (op.type === 'updateText') return !superseded(`text:${op.nodeId}`, op.nodeId, i);
    if (op.type === 'setAttr' && op.attr !== 'id')
      return !superseded(`attr:${op.nodeId}:${op.attr}`, op.nodeId, i);
    return true;
  });
}

/** Merge two comment lists (offline peers): union by id, replies unioned,
 *  resolved = OR (a resolve on either side wins), sorted by createdAt. */
export function mergeComments(a: Comment[], b: Comment[]): Comment[] {
  const byId = new Map<string, Comment>();
  // Commutative: conflicting scalar fields resolve to a deterministic
  // winner (lexicographically larger serialization), not argument order,
  // so merge(a,b) === merge(b,a) even when a body was edited on one side.
  const winner = (x: Comment, y: Comment): Comment => {
    const sx = JSON.stringify({ ...x, replies: undefined, resolved: undefined });
    const sy = JSON.stringify({ ...y, replies: undefined, resolved: undefined });
    return sx >= sy ? x : y;
  };
  for (const c of [...a, ...b]) {
    const prev = byId.get(c.id);
    if (!prev) { byId.set(c.id, { ...c, replies: [...(c.replies ?? [])] }); continue; }
    const replies = new Map<string, Comment>();
    for (const r of [...(prev.replies ?? []), ...(c.replies ?? [])]) {
      const pr = replies.get(r.id);
      // Recurse: nested replies union too, not just the top level.
      replies.set(r.id, pr ? mergeComments([pr], [r])[0] : r);
    }
    byId.set(c.id, { ...winner(prev, c), resolved: prev.resolved || c.resolved,
      replies: [...replies.values()].sort((x, y) =>
        x.createdAt.localeCompare(y.createdAt) || x.id.localeCompare(y.id)) });
  }
  return [...byId.values()].sort((x, y) =>
    x.createdAt.localeCompare(y.createdAt) || x.id.localeCompare(y.id));
}
