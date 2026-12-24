// Track changes: block-level change recording over ScriptNode[].
//
// Model: one ChangeOp per block (node). A replace carries the full before/
// after nodes (so text-level detail is "old block text -> new block text";
// intra-block word diffing is a UI concern layered on top, not stored here).
// Ops are immutable values; accept/reject return new op arrays. Nothing here
// reads the clock or generates random ids — author/time/id are supplied by
// the caller (or an idGen), so diffs and tests are deterministic.
//
// Views:
// - original      : base nodes, no ops applied.
// - previewClean  : pending + accepted applied, rejected skipped
//                   ("accept-all" preview).
// - applyAccepted : accepted only; pending stay unapplied, rejected dropped.
// - serializeMarkup: Fountain with pending ops shown as [[+ … +]] / [[- … -]]
//                   notes (accepted applied cleanly, rejected omitted).
// Conflicts never throw: an op whose target/anchor is missing (or whose
// insert id already exists) is skipped and reported in `skipped`.
import type { ScriptNode, TitlePage } from './types.ts';
import { serializeFountain } from './fountain.ts';

export type ChangeType = 'insert' | 'delete' | 'replace';
export type ChangeStatus = 'pending' | 'accepted' | 'rejected';

export interface ChangeOp {
  id: string;
  type: ChangeType;
  /** Target node for delete/replace. */
  nodeId?: string;
  /** Insert anchor: new node goes after this id; null/undefined = at start. */
  afterNodeId?: string | null;
  before?: ScriptNode; // delete/replace: original block
  after?: ScriptNode;  // insert/replace: new block
  author: string;
  createdAt: string;   // ISO string, caller-supplied
  status: ChangeStatus;
  note?: string;
}

export interface ChangeSet {
  id?: string;
  baseNodeIds?: string[]; // node ids of the document the ops were made against
  ops: ChangeOp[];
}

export interface ChangeMeta {
  id?: string;
  idGen?: () => string;
  author: string;
  createdAt: string;
  note?: string;
  status?: ChangeStatus;
}
function opId(meta: ChangeMeta): string {
  const id = meta.id ?? meta.idGen?.();
  if (!id) throw new TypeError(
    'track-changes: supply meta.id or meta.idGen (ids are never invented)');
  return id;
}
const base = (meta: ChangeMeta) => ({
  id: opId(meta), author: meta.author, createdAt: meta.createdAt,
  status: meta.status ?? 'pending' as ChangeStatus,
  ...(meta.note ? { note: meta.note } : {}),
});

export function recordInsert(
  meta: ChangeMeta, node: ScriptNode, afterNodeId: string | null = null,
): ChangeOp {
  return { ...base(meta), type: 'insert', afterNodeId, after: node };
}
export function recordDelete(meta: ChangeMeta, node: ScriptNode): ChangeOp {
  return { ...base(meta), type: 'delete', nodeId: node.id, before: node };
}
export function recordReplace(
  meta: ChangeMeta, before: ScriptNode, after: ScriptNode,
): ChangeOp {
  return { ...base(meta), type: 'replace', nodeId: before.id, before, after };
}

// --- Diff -----------------------------------------------------------------------

const stableStringify = (root: unknown): string => {
  // Iterative: deeply nested node fields must not overflow the stack.
  const parts: string[] = [];
  const stack: { v?: unknown; raw?: string }[] = [{ v: root }];
  while (stack.length) {
    const item = stack.pop()!;
    if (item.raw !== undefined) { parts.push(item.raw); continue; }
    const v = item.v;
    if (Array.isArray(v)) {
      stack.push({ raw: ']' });
      for (let i = v.length - 1; i >= 0; i--) {
        stack.push({ v: v[i] });
        if (i > 0) stack.push({ raw: ',' });
      }
      stack.push({ raw: '[' });
    } else if (v && typeof v === 'object') {
      const entries = Object.entries(v as Record<string, unknown>)
        .filter(([, val]) => val !== undefined)
        .sort(([a], [b]) => a < b ? -1 : 1);
      stack.push({ raw: '}' });
      for (let i = entries.length - 1; i >= 0; i--) {
        stack.push({ v: entries[i][1] });
        stack.push({ raw: `${JSON.stringify(entries[i][0])}:` });
        if (i > 0) stack.push({ raw: ',' });
      }
      stack.push({ raw: '{' });
    } else parts.push(JSON.stringify(v) ?? 'undefined');
  }
  return parts.join('');
};
/** Deep compare every field except id: sceneNumber/extension/omitted/
 *  depth/notes/tagIds/revisionId/dual sides all count as changes. */
const nodeChanged = (a: ScriptNode, b: ScriptNode): boolean => {
  const { id: _a, ...restA } = a as ScriptNode & Record<string, unknown>;
  const { id: _b, ...restB } = b as ScriptNode & Record<string, unknown>;
  return stableStringify(restA) !== stableStringify(restB);
};

/**
 * Diff two node lists into ops via LCS on node ids. Matched id with changed
 * kind/text/dual-sides -> replace; unmatched before -> delete; unmatched
 * after -> insert anchored after the preceding node in `after` (null at the
 * start). A moved block therefore diffs as delete+insert (documented).
 * Op order: deletes/replaces in before-order, then inserts in after-order.
 * Op ids: meta.idGen, else `${meta.idPrefix ?? 'chg'}-1, -2, …`.
 */
export function diffNodes(
  before: ScriptNode[], after: ScriptNode[],
  meta: { author: string; createdAt: string; idGen?: () => string;
          idPrefix?: string; note?: string },
): ChangeOp[] {
  // LCS over id sequences (classic DP; scripts are thousands of blocks max).
  const a = before.map(n => n.id), b = after.map(n => n.id);
  const dp: number[][] = Array.from({ length: a.length + 1 },
    () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const matchedBefore = new Set<number>(), matchedAfter = new Set<number>();
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { matchedBefore.add(i); matchedAfter.add(j); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  let seq = 0;
  const nextMeta = (): ChangeMeta => ({
    author: meta.author, createdAt: meta.createdAt, note: meta.note,
    id: meta.idGen ? meta.idGen() : `${meta.idPrefix ?? 'chg'}-${++seq}`,
  });
  const ops: ChangeOp[] = [];
  const afterById = new Map(after.map(n => [n.id, n]));
  before.forEach((node, idx) => {
    if (!matchedBefore.has(idx)) ops.push(recordDelete(nextMeta(), node));
    else {
      const next = afterById.get(node.id)!;
      if (nodeChanged(node, next)) ops.push(recordReplace(nextMeta(), node, next));
    }
  });
  after.forEach((node, idx) => {
    if (!matchedAfter.has(idx))
      ops.push(recordInsert(nextMeta(), node, idx > 0 ? after[idx - 1].id : null));
  });
  return ops;
}

// --- Applying -------------------------------------------------------------------

export interface ApplyResult { nodes: ScriptNode[]; skipped: string[]; }

function applyOps(nodes: ScriptNode[], ops: ChangeOp[]): ApplyResult {
  const out = [...nodes], skipped: string[] = [];
  // Inserts sharing one anchor keep op order (each lands after the
  // previous insert at that anchor, not immediately after the anchor).
  const lastInsertAt = new Map<string | null, string>();
  for (const op of ops) {
    if (op.type === 'delete') {
      const idx = out.findIndex(n => n.id === (op.nodeId ?? op.before?.id));
      if (idx < 0) { skipped.push(op.id); continue; }
      out.splice(idx, 1);
    } else if (op.type === 'replace') {
      const idx = out.findIndex(n => n.id === (op.nodeId ?? op.before?.id));
      if (idx < 0 || !op.after) { skipped.push(op.id); continue; }
      out[idx] = { ...op.after, id: out[idx].id };
    } else { // insert
      if (!op.after || out.some(n => n.id === op.after!.id)) {
        skipped.push(op.id); continue;
      }
      const anchorKey = op.afterNodeId ?? null;
      const anchor = lastInsertAt.get(anchorKey) ?? anchorKey;
      if (anchor === null) out.unshift(op.after);
      else {
        const idx = out.findIndex(n => n.id === anchor);
        if (idx < 0) { skipped.push(op.id); continue; }
        out.splice(idx + 1, 0, op.after);
      }
      lastInsertAt.set(anchorKey, op.after.id);
    }
  }
  return { nodes: out, skipped };
}

/** Accepted ops only; pending unapplied, rejected dropped. */
export const applyAccepted = (nodes: ScriptNode[], ops: ChangeOp[]): ApplyResult =>
  applyOps(nodes, ops.filter(o => o.status === 'accepted'));

/** Accept-all preview: pending + accepted applied, rejected skipped. */
export const previewClean = (nodes: ScriptNode[], ops: ChangeOp[]): ApplyResult =>
  applyOps(nodes, ops.filter(o => o.status !== 'rejected'));

/**
 * mode 'original' = base nodes untouched; 'clean' = previewClean;
 * 'markup' is not a node list — it throws and points at serializeMarkup.
 */
export function applyChanges(
  nodes: ScriptNode[], ops: ChangeOp[], mode: 'clean' | 'markup' | 'original',
): ApplyResult {
  if (mode === 'original') return { nodes: [...nodes], skipped: [] };
  if (mode === 'clean') return previewClean(nodes, ops);
  throw new Error('applyChanges: markup is a serialization, use serializeMarkup()');
}

// --- Accept / reject (immutable) --------------------------------------------------

const withStatus = (ops: ChangeOp[], id: string, status: ChangeStatus) =>
  ops.map(o => o.id === id ? { ...o, status } : o);
export const acceptChange = (ops: ChangeOp[], id: string) => withStatus(ops, id, 'accepted');
export const rejectChange = (ops: ChangeOp[], id: string) => withStatus(ops, id, 'rejected');
export const acceptAll = (ops: ChangeOp[]) =>
  ops.map(o => o.status === 'pending' ? { ...o, status: 'accepted' as const } : o);
export const rejectAll = (ops: ChangeOp[]) =>
  ops.map(o => o.status === 'pending' ? { ...o, status: 'rejected' as const } : o);

// --- Serialization ----------------------------------------------------------------

const renderNode = (node: ScriptNode): string =>
  serializeFountain({ id: 'doc', titlePage: {}, nodes: [node],
    pageSize: 'us-letter' }).trimEnd();

/**
 * Fountain with pending changes shown inline:
 *   inserted block  ->  [[+ <fountain of block> +]]
 *   deleted block   ->  [[- <fountain of block> -]]
 *   replaced block  ->  [[- old -]] then [[+ new +]]
 * Accepted ops are applied cleanly, rejected ops omitted. A boneyard header
 * records authors/dates/counts. Markup is for reading/review, not round-trip;
 * use serializeClean for a parseable document.
 */
export function serializeMarkup(
  nodes: ScriptNode[], ops: ChangeOp[],
  opts: { titlePage?: TitlePage } = {},
): string {
  const pending = ops.filter(o => o.status === 'pending');
  // Start from accepted-applied base, then walk it emitting pending markup.
  const baseNodes = applyAccepted(nodes, ops).nodes;
  const deleteOrReplace = new Map<string, ChangeOp>();
  const insertsAfter = new Map<string | null, ChangeOp[]>();
  for (const op of pending) {
    if (op.type === 'insert') {
      const key = op.afterNodeId ?? null;
      insertsAfter.set(key, [...(insertsAfter.get(key) ?? []), op]);
    } else deleteOrReplace.set(op.nodeId ?? op.before?.id ?? '', op);
  }
  const emitted = new Set<string>();
  const blocks: string[] = [];
  const emitInserts = (anchor: string | null) => {
    for (const op of insertsAfter.get(anchor) ?? []) {
      if (emitted.has(op.id) || !op.after) continue;
      emitted.add(op.id);
      blocks.push(`[[+ ${renderNode(op.after)} +]]`);
      emitInserts(op.after.id); // chained inserts keep their order
    }
  };
  emitInserts(null);
  for (const node of baseNodes) {
    const op = deleteOrReplace.get(node.id);
    if (!op) blocks.push(renderNode(node));
    else if (op.type === 'delete') blocks.push(`[[- ${renderNode(node)} -]]`);
    else blocks.push(`[[- ${renderNode(node)} -]]`,
      `[[+ ${op.after ? renderNode(op.after) : ''} +]]`);
    emitInserts(node.id);
  }
  // Orphan inserts (anchor not in base): appended, never silently dropped.
  for (const op of pending)
    if (op.type === 'insert' && !emitted.has(op.id) && op.after)
      blocks.push(`[[+ ${renderNode(op.after)} +]]`);

  const authors = [...new Set(ops.map(o => o.author))].join(', ') || '—';
  const dates = ops.map(o => o.createdAt).sort();
  const header = `/* Track changes: ${pending.length} pending, ` +
    `${ops.filter(o => o.status === 'accepted').length} accepted, ` +
    `${ops.filter(o => o.status === 'rejected').length} rejected; ` +
    `authors: ${authors}` +
    (dates.length ? `; ${dates[0]} … ${dates[dates.length - 1]}` : '') + ' */';
  const title = opts.titlePage && Object.keys(opts.titlePage).length
    ? serializeFountain({ id: 'doc', titlePage: opts.titlePage, nodes: [],
        pageSize: 'us-letter' }).trimEnd() + '\n\n' : '';
  return `${title}${header}\n\n${blocks.join('\n\n')}\n`;
}

/** Clean Fountain of the accept-all preview. Round-trips through
 *  parseFountain to the clean nodes' text/kinds (ids are regenerated). */
export function serializeClean(
  nodes: ScriptNode[], ops: ChangeOp[], titlePage: TitlePage = {},
): string {
  return serializeFountain({ id: 'doc', titlePage,
    nodes: previewClean(nodes, ops).nodes, pageSize: 'us-letter' });
}

// --- Summary ----------------------------------------------------------------------

export interface ChangeSummary {
  total: number;
  byType: Record<ChangeType, number>;
  byStatus: Record<ChangeStatus, number>;
  byAuthor: Record<string, number>;
}
export function summarizeChanges(ops: ChangeOp[]): ChangeSummary {
  const s: ChangeSummary = { total: ops.length,
    byType: { insert: 0, delete: 0, replace: 0 },
    byStatus: { pending: 0, accepted: 0, rejected: 0 }, byAuthor: {} };
  for (const o of ops) {
    if (Object.prototype.hasOwnProperty.call(s.byType, o.type)) s.byType[o.type]++;
    if (Object.prototype.hasOwnProperty.call(s.byStatus, o.status)) s.byStatus[o.status]++;
    const prev = Object.prototype.hasOwnProperty.call(s.byAuthor, o.author)
      ? s.byAuthor[o.author] : 0;
    Object.defineProperty(s.byAuthor, o.author,
      { value: prev + 1, writable: true, enumerable: true, configurable: true });
  }
  return s;
}
