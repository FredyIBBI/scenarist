// Block-level convergent sync protocol (P4). Extends collab.ts.
//
// LIMIT (by design): this is NOT a character-level CRDT. A block's text is
// replaced whole and concurrent edits to the same block resolve
// last-writer-wins — one writer's text wins, the other's is lost. The live
// editor plan remains Yjs (Y.XmlText per block, see collab.ts header); this
// protocol is the dependency-free offline/file-exchange/transport fallback
// and the testable convergence core. It also keeps the full op log in state
// (event-sourced replica), so memory grows with history; log compaction /
// snapshot-and-truncate is future work, snapshotMessage() is the seam.
//
// Convergence argument: a replica is fully determined by (base nodes, set of
// ops). applyOp only adds the op to the log (deduped by opId) and re-derives
// state by folding the log in the deterministic total order
// (lamport, clientId, opId), then ordering blocks by an anchor tree (below).
// Same op set => same fold => identical visible nodes, tombstones, versions
// and order, regardless of arrival order. All state is plain JSON data
// (records/arrays/strings/numbers/null — no Map/Set), so a replica can be
// JSON.stringify'd as-is for storage or transport.
//
// Conflict rules (stamp = (lamport, clientId, opId), higher wins):
//  - update vs update (same block): last-writer-wins per block, whole patch.
//  - delete vs update: higher stamp wins. A delete creates a tombstone
//    (content retained); an update stamped after the delete resurrects the
//    block with its patch applied; an update stamped before it is buried.
//  - insert of an id that already exists (visible): ignored (first in total
//    order wins). Insert of a tombstoned id stamped after the tombstone:
//    resurrects with the inserted node. Stamped before: stays deleted.
//  - move vs edit: independent — both apply. Move vs move (same block):
//    last-writer-wins by stamp. A move never resurrects a deleted block,
//    but its anchor is remembered if the block later resurrects.
//  - Order: each block anchors to a predecessor (afterId, null = head).
//    Visible order is a depth-first walk of the anchor tree; siblings under
//    one anchor sort by order stamp DESCENDING (newest closest to the
//    anchor, RGA-style), ties by node id. So concurrent inserts after the
//    same anchor order deterministically by (lamport, clientId, opId), a
//    fresh insert lands immediately after its anchor (before older
//    siblings), and a move lands immediately after its target anchor.
//    Tombstoned blocks still anchor their children positionally.
//    Anchor cycles (concurrent moves A-after-B and B-after-A) are broken
//    deterministically: unreachable blocks are appended in stamp order.
//  - Ops referencing a not-yet-inserted block (out-of-causal-order crafted
//    ops) are kept as shadow records and merged when the insert folds in,
//    by the same stamp rules.
import type { ScriptNode } from './types.ts';
import { ELEMENT_KINDS } from './types.ts';
import { prunePresence } from './collab.ts';
import type { Presence } from './collab.ts';

export type { Presence };

export interface Stamp { lamport: number; clientId: string; opId: string }
export const ZERO_STAMP: Stamp = { lamport: 0, clientId: '', opId: '' };

export function compareStamp(a: Stamp, b: Stamp): number {
  return a.lamport - b.lamport
    || (a.clientId < b.clientId ? -1 : a.clientId > b.clientId ? 1 : 0)
    || (a.opId < b.opId ? -1 : a.opId > b.opId ? 1 : 0);
}
const stampOf = (op: SyncOp): Stamp =>
  ({ lamport: op.lamport, clientId: op.clientId, opId: op.opId });

interface OpBase { opId: string; clientId: string; lamport: number; nonce?: string }
export type SyncOp =
  | (OpBase & { type: 'insert'; node: ScriptNode; afterId: string | null })
  | (OpBase & { type: 'update'; nodeId: string; patch: Partial<ScriptNode> })
  | (OpBase & { type: 'delete'; nodeId: string })
  | (OpBase & { type: 'move'; nodeId: string; afterId: string | null });

export type SyncOpInput =
  | { type: 'insert'; node: ScriptNode; afterId: string | null }
  | { type: 'update'; nodeId: string; patch: Partial<ScriptNode> }
  | { type: 'delete'; nodeId: string }
  | { type: 'move'; nodeId: string; afterId: string | null };

/** Per-block record. node=null is a shadow (ops seen before the insert). */
export interface NodeEntry {
  node: ScriptNode | null;
  afterId: string | null;
  insertStamp: Stamp | null;
  versionStamp: Stamp;          // last content writer (insert/update)
  orderStamp: Stamp;            // last insert/move that set the anchor
  deleteStamp: Stamp | null;    // tombstone stamp while deleted
  deleted: boolean;
  pendingPatch?: Partial<ScriptNode>; // shadow updates awaiting insert
}

export interface ReplicaState {
  clientId: string;
  lamport: number;                       // max lamport seen
  vector: Record<string, number>;        // clientId -> max lamport seen
  base: ScriptNode[];                    // initial nodes both peers share
  entries: Record<string, NodeEntry>;
  nodes: ScriptNode[];                   // visible, in converged order
  tombstones: Record<string, Stamp>;
  versions: Record<string, Stamp>;
  orderStamps: Record<string, Stamp>;
  seenOpIds: string[];
  /** Per-client contiguous lamport intervals actually seen (hole-aware). */
  ranges: Record<string, [number, number][]>;
  opLog: SyncOp[];
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
export const MAX_LAMPORT = 1_000_000_000;
const clampLamport = (n: number): number =>
  Number.isFinite(n) ? Math.min(MAX_LAMPORT, Math.max(0, Math.floor(n))) : 0;
/** Identity of an op: opId alone collides when two forks of one clientId
 *  both mint `${clientId}:${lamport}`; the nonce separates them. Legacy
 *  ops without a nonce keep opId identity. */
export const opKey = (op: SyncOp): string =>
  op.nonce ? `${op.opId}#${op.nonce}` : op.opId;
let nonceCounter = 0;
function makeNonce(): string {
  nonceCounter = (nonceCounter + 1) % 0xffffffff;
  const rand = typeof globalThis.crypto?.getRandomValues === 'function'
    ? [...globalThis.crypto.getRandomValues(new Uint8Array(6))]
        .map(b => b.toString(16).padStart(2, '0')).join('')
    : Math.floor(Math.random() * 0xffffffffffff).toString(16);
  return `${nonceCounter.toString(36)}-${rand}`;
}
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export const NOTE_CATEGORIES = ['rewrite','directing','camera','production','general'];
const isValidBlock = (b: unknown): boolean =>
  !!b && typeof b === 'object' && !Array.isArray(b)
  && typeof (b as any).character === 'string'
  && typeof (b as any).dialogue === 'string'
  && ((b as any).extension === undefined || typeof (b as any).extension === 'string')
  && ((b as any).parenthetical === undefined || typeof (b as any).parenthetical === 'string');
/** Whitelist+type-filter a patch/node field set; invalid fields dropped. */
function sanitizeFields(input: Record<string, unknown>, isPatch: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const strKeys = ['text','extension','sceneNumber','characterId','shotId','revisionId'];
  for (const k of strKeys) if (typeof input[k] === 'string') out[k] = input[k];
  // Category is an enum on the wire; a bogus value would make the whole
  // op fail isSyncOp, so drop it here rather than broadcasting it.
  if (typeof input.category === 'string' && NOTE_CATEGORIES.includes(input.category))
    out.category = input.category;
  if (!isPatch && typeof input.id === 'string') out.id = input.id;
  if (typeof input.kind === 'string' && (ELEMENT_KINDS as readonly string[]).includes(input.kind)) {
    if (input.kind !== 'dualDialogue' || (isValidBlock(input.left) && isValidBlock(input.right)))
      out.kind = input.kind;
  }
  const cleanBlock = (b: unknown) => {
    const blk = b as Record<string, unknown>;
    const o: Record<string, unknown> = { character: blk.character, dialogue: blk.dialogue };
    if (typeof blk.extension === 'string') o.extension = blk.extension;
    if (typeof blk.parenthetical === 'string') o.parenthetical = blk.parenthetical;
    return o;
  };
  if (isValidBlock(input.left)) out.left = cleanBlock(input.left);
  if (isValidBlock(input.right)) out.right = cleanBlock(input.right);
  if (typeof input.omitted === 'boolean') out.omitted = input.omitted;
  if (typeof input.depth === 'number' && Number.isFinite(input.depth)) out.depth = input.depth;
  if (Array.isArray(input.tagIds) && input.tagIds.every(t => typeof t === 'string'))
    out.tagIds = [...input.tagIds];
  if (Array.isArray(input.notes) && input.notes.every(n =>
      n && typeof n === 'object' && typeof (n as any).id === 'string'
      && typeof (n as any).text === 'string'))
    out.notes = input.notes.map(n => {
      const note = n as Record<string, unknown>;
      const o: Record<string, unknown> = { id: note.id, text: note.text };
      if (typeof note.category === 'string' && NOTE_CATEGORIES.includes(note.category))
        o.category = note.category;
      return o;
    });
  return out;
}
function sanitizeNode(node: ScriptNode): ScriptNode {
  const clean = sanitizeFields(node as unknown as Record<string, unknown>, false);
  if (typeof clean.id !== 'string') clean.id = String((node as any)?.id ?? '');
  if (typeof clean.text !== 'string') clean.text = '';
  if (typeof clean.kind !== 'string') clean.kind = 'action';
  if (clean.kind === 'dualDialogue') {
    if (!isValidBlock(clean.left)) clean.left = { character: '', dialogue: '' };
    if (!isValidBlock(clean.right)) clean.right = { character: '', dialogue: '' };
  }
  if (clean.kind === 'section' && typeof clean.depth !== 'number') clean.depth = 1;
  return clean as unknown as ScriptNode;
}

/** Whitelist-sanitize a whole op so the result is always wire-valid
 *  (isSyncOp): invalid patch/node fields dropped, ids coerced to strings,
 *  lamport clamped. localOp returns this form, never the raw input, so a
 *  broadcast op can never be rejected by the receiving peer. */
export function sanitizeSyncOp(op: SyncOp): SyncOp {
  const clean = clone(op) as SyncOp;
  clean.lamport = clampLamport(clean.lamport);
  switch (clean.type) {
    case 'insert':
      clean.node = sanitizeNode(clean.node);
      if (typeof clean.afterId !== 'string') clean.afterId = null;
      break;
    case 'update':
      clean.nodeId = String(clean.nodeId ?? '');
      clean.patch = sanitizeFields(
        (clean.patch && typeof clean.patch === 'object' ? clean.patch : {}) as Record<string, unknown>,
        true) as Partial<ScriptNode>;
      break;
    case 'delete':
      clean.nodeId = String(clean.nodeId ?? '');
      break;
    case 'move':
      clean.nodeId = String(clean.nodeId ?? '');
      if (typeof clean.afterId !== 'string') clean.afterId = null;
      break;
  }
  return clean;
}

export function sortSyncOps(ops: SyncOp[]): SyncOp[] {
  // Tie-break on opKey (incl. nonce): forked clients can mint ops with
  // identical (lamport, clientId, opId) but different nonces/payloads;
  // without this the fold order was arrival order and replicas diverged.
  return [...ops].sort((a, b) => compareStamp(stampOf(a), stampOf(b))
    || (opKey(a) < opKey(b) ? -1 : opKey(a) > opKey(b) ? 1 : 0));
}

/** Assign as an own data property even for '__proto__'/'constructor' keys:
 *  node ids and client ids are peer-controlled, and plain assignment
 *  entries['__proto__'] = … would mutate Object.prototype (and lose the
 *  node). defineProperty creates a shadowing own property instead. */
function setOwn<T>(obj: Record<string, T>, key: string, value: T): void {
  Object.defineProperty(obj, key,
    { value, writable: true, enumerable: true, configurable: true });
}
const getOwn = <T>(obj: Record<string, T>, key: string): T | undefined =>
  Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined;

/** Derive full state from (base, op set). The one place semantics live. */
function derive(baseIn: ScriptNode[], opLogIn: SyncOp[], clientId: string): ReplicaState {
  const base = baseIn.map(sanitizeNode);
  // Dedupe by op identity deterministically: same identity with different
  // payloads (forked/forged) resolves to the lexicographically smallest
  // serialization on every replica, regardless of arrival order.
  const byKey = new Map<string, SyncOp>();
  for (const raw of opLogIn) {
    const op = sanitizeSyncOp(raw);
    const k = opKey(op); const prev = byKey.get(k);
    if (!prev || JSON.stringify(op) < JSON.stringify(prev)) byKey.set(k, op);
  }
  const opLog = [...byKey.values()];
  const entries: Record<string, NodeEntry> = {};
  const entry = (id: string): NodeEntry => {
    let e = getOwn(entries, id);
    if (!e) {
      e = {
        node: null, afterId: null, insertStamp: null,
        versionStamp: { ...ZERO_STAMP }, orderStamp: { ...ZERO_STAMP },
        deleteStamp: null, deleted: false,
      };
      setOwn(entries, id, e);
    }
    return e;
  };
  let prev: string | null = null;
  for (const node of base) {
    const e = entry(node.id);
    e.node = clone(node); e.afterId = prev;
    e.insertStamp = { ...ZERO_STAMP };
    prev = node.id;
  }
  const vector: Record<string, number> = {};
  let lamport = 0;
  for (const op of sortSyncOps(opLog)) {
    const stamp = stampOf(op);
    lamport = Math.max(lamport, op.lamport);
    setOwn(vector, op.clientId, Math.max(getOwn(vector, op.clientId) ?? 0, op.lamport));
    switch (op.type) {
      case 'insert': {
        const e = entry(op.node.id);
        if (e.node && !e.deleted) break;                 // duplicate id: first wins
        if (e.node && e.deleted && e.deleteStamp
            && compareStamp(stamp, e.deleteStamp) <= 0) break; // tombstone wins
        const pending = e.pendingPatch;
        const pendingWins = pending && compareStamp(e.versionStamp, stamp) > 0;
        e.node = pendingWins
          ? { ...clone(op.node), ...clone(pending), id: op.node.id } as ScriptNode
          : clone(op.node);
        if (!pendingWins) e.versionStamp = stamp;
        delete e.pendingPatch;
        if (compareStamp(e.orderStamp, stamp) <= 0) {    // no newer pending move
          e.afterId = op.afterId === op.node.id ? null : op.afterId;
          e.orderStamp = stamp;
        }
        e.insertStamp = stamp;
        e.deleted = !!(e.deleteStamp && compareStamp(e.deleteStamp, stamp) > 0);
        if (!e.deleted) e.deleteStamp = null;
        break;
      }
      case 'update': {
        const e = entry(op.nodeId);
        if (compareStamp(stamp, e.versionStamp) < 0) break; // stale writer
        const patch = { ...clone(op.patch) } as Record<string, unknown>;
        delete patch.id;                                  // id is immutable
        if (e.node) e.node = { ...e.node, ...patch } as ScriptNode;
        else e.pendingPatch = { ...e.pendingPatch, ...patch } as Partial<ScriptNode>;
        e.versionStamp = stamp;
        if (e.deleted && e.deleteStamp && compareStamp(stamp, e.deleteStamp) > 0) {
          e.deleted = false; e.deleteStamp = null;        // resurrect
        }
        break;
      }
      case 'delete': {
        const e = entry(op.nodeId);
        if (compareStamp(stamp, e.versionStamp) < 0) break; // newer update wins
        e.deleted = true; e.deleteStamp = stamp;
        break;
      }
      case 'move': {
        if (op.afterId === op.nodeId) break;              // self-anchor: no-op
        const e = entry(op.nodeId);
        if (compareStamp(stamp, e.orderStamp) > 0) {
          e.afterId = op.afterId; e.orderStamp = stamp;
        }
        break;
      }
    }
  }
  // Anchor-tree walk: children of an anchor, newest order-stamp first.
  const children = new Map<string | null, string[]>();
  for (const [id, e] of Object.entries(entries)) {
    const anchor = e.afterId !== null && e.afterId !== id && getOwn(entries, e.afterId)
      ? e.afterId : null;
    const list = children.get(anchor) ?? [];
    list.push(id); children.set(anchor, list);
  }
  const bySibling = (a: string, b: string): number =>
    compareStamp(entries[b].orderStamp, entries[a].orderStamp)
    || (a < b ? -1 : a > b ? 1 : 0);
  for (const list of children.values()) list.sort(bySibling);

  const nodes: ScriptNode[] = [];
  const visited = new Set<string>();
  const walk = (roots: string[]): void => {
    const stack = [...roots].reverse();
    while (stack.length) {
      const id = stack.pop() as string;
      if (visited.has(id)) continue;
      visited.add(id);
      const e = entries[id];
      if (e.node && !e.deleted) nodes.push(clone(e.node));
      const kids = children.get(id) ?? [];
      for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
    }
  };
  walk(children.get(null) ?? []);
  // Anchor cycles: anything unreachable, appended in deterministic order.
  const rest = Object.keys(entries).filter(id => !visited.has(id)).sort(bySibling);
  walk(rest);

  const tombstones: Record<string, Stamp> = {};
  const versions: Record<string, Stamp> = {};
  const orderStamps: Record<string, Stamp> = {};
  for (const [id, e] of Object.entries(entries)) {
    if (e.deleted && e.deleteStamp) setOwn(tombstones, id, e.deleteStamp);
    setOwn(versions, id, e.versionStamp);
    setOwn(orderStamps, id, e.orderStamp);
  }
  const lamportsByClient = new Map<string, number[]>();
  for (const op of opLog) {
    const list = lamportsByClient.get(op.clientId) ?? [];
    list.push(op.lamport); lamportsByClient.set(op.clientId, list);
  }
  const ranges: Record<string, [number, number][]> = {};
  for (const [cid, list] of lamportsByClient) {
    const sorted = [...new Set(list)].sort((a, b) => a - b);
    const iv: [number, number][] = [];
    for (const l of sorted) {
      const last = iv[iv.length - 1];
      if (last && l <= last[1] + 1) last[1] = Math.max(last[1], l);
      else iv.push([l, l]);
    }
    setOwn(ranges, cid, iv);
  }
  return {
    clientId, lamport, vector, base: clone(base), entries, nodes,
    tombstones, versions, orderStamps,
    seenOpIds: opLog.map(opKey), ranges, opLog: clone(opLog),
  };
}

export function createReplica(nodes: ScriptNode[] = [], clientId?: string): ReplicaState {
  // Unique default: two replicas both defaulting to 'local' mint identical
  // opIds/stamps and silently drop each other's ops on merge.
  return derive(nodes, [], clientId ?? `local-${makeNonce()}`);
}

/** Stamp a local op: lamport = state.lamport + 1, opId `${clientId}:${lamport}`. */
export function makeOp(state: ReplicaState, clientId: string, input: SyncOpInput): SyncOp {
  const lamport = Math.min(MAX_LAMPORT, clampLamport(state.lamport) + 1);
  return sanitizeSyncOp({ ...clone(input), opId: `${clientId}:${lamport}`, clientId, lamport,
    nonce: makeNonce() } as SyncOp);
}

/** Make + apply a local op in one step; returns the op to broadcast. */
export function localOp(
  state: ReplicaState, input: SyncOpInput,
): { state: ReplicaState; op: SyncOp } {
  const op = makeOp(state, state.clientId, input);
  const next = applyOp(state, op);
  // Return the sanitized op exactly as stored in the log — that is the
  // wire-valid form to broadcast (raw input may carry fields the wire
  // validator would reject on the peer).
  const stored = next.opLog.find(o => opKey(o) === opKey(op)) ?? op;
  return { state: next, op: clone(stored) };
}

/** Apply one op (any arrival order). Idempotent: known opId = no-op.
 *  Input state is not mutated. */
export function applyOp(state: ReplicaState, op: SyncOp): ReplicaState {
  // Duplicate identity: identical op is a no-op (same state object), but a
  // forked payload under the same identity must resolve exactly as derive
  // would (smallest serialization wins) or arrival order would diverge.
  const existing = state.opLog.find(o => opKey(o) === opKey(op));
  if (existing && JSON.stringify(clone(op)) >= JSON.stringify(existing))
    return state;
  return derive(state.base, [...state.opLog, clone(op)], state.clientId);
}

/** Apply a batch; equivalent to folding applyOp, one re-derive. */
export function applyOps(state: ReplicaState, ops: SyncOp[]): ReplicaState {
  const byKey = new Map(state.opLog.map(o => [opKey(o), o]));
  const fresh = ops.filter(o => {
    const prev = byKey.get(opKey(o));
    if (prev && JSON.stringify(clone(o)) >= JSON.stringify(prev)) return false;
    byKey.set(opKey(o), o);
    return true;
  });
  if (!fresh.length) return state;
  return derive(state.base, [...state.opLog, ...clone(fresh)], state.clientId);
}

// --- Presence (extends collab.ts Presence) ---

/** Merge incoming presence (one or many) into a list: latest updatedAt per
 *  clientId wins, expired entries pruned, result sorted by clientId. */
export function mergePresence(
  list: Presence[], incoming: Presence | Presence[], now: number, ttlMs = 30_000,
): Presence[] {
  const byClient = new Map<string, Presence>();
  for (const p of [...list, ...(Array.isArray(incoming) ? incoming : [incoming])]) {
    // Far-future entries must not win the merge then get pruned,
    // taking the real entry with them.
    if (!Number.isFinite(p.updatedAt) || p.updatedAt - now > ttlMs) continue;
    const prev = byClient.get(p.clientId);
    if (!prev || p.updatedAt >= prev.updatedAt) byClient.set(p.clientId, p);
  }
  return prunePresence([...byClient.values()], now, ttlMs)
    .sort((a, b) => (a.clientId < b.clientId ? -1 : a.clientId > b.clientId ? 1 : 0));
}

// --- Wire protocol (JSON) ---

export type SyncMessage =
  | { type: 'hello'; clientId: string; lamport: number; vector: Record<string, number>;
      seenOpIds?: string[]; ranges?: Record<string, [number, number][]> }
  | (CatchUpRequest & { type: 'catchUp' })
  | { type: 'snapshot'; state: ReplicaState; lamport: number }
  | { type: 'ops'; ops: SyncOp[] }
  | { type: 'presence'; presence: Presence };

export function helloMessage(state: ReplicaState): SyncMessage {
  // seenOpIds (exact opKeys) + ranges make the hello hole-aware: a bare
  // vector cannot express "saw lamport 3 but not 1-2", so catchUp(peer,
  // hello) used to skip the hole. Feed the decoded hello straight to
  // catchUp().
  return { type: 'hello', clientId: state.clientId, lamport: state.lamport,
    vector: { ...state.vector },
    seenOpIds: [...(state.seenOpIds ?? state.opLog.map(opKey))],
    ranges: clone(state.ranges ?? {}) };
}
export function opsMessage(ops: SyncOp[]): SyncMessage {
  return { type: 'ops', ops: clone(ops) };
}
export function presenceMessage(presence: Presence): SyncMessage {
  return { type: 'presence', presence: clone(presence) };
}
export function snapshotMessage(state: ReplicaState): SyncMessage {
  return { type: 'snapshot', state: clone(state), lamport: state.lamport };
}

export function encodeMessage(msg: SyncMessage): string {
  return JSON.stringify(msg);
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const PATCH_STR_KEYS = ['text','extension','sceneNumber','characterId','shotId','revisionId'];
function hasDangerousKey(v: unknown, depth = 0): boolean {
  if (!v || typeof v !== 'object' || depth > 8) return false;
  if (Array.isArray(v)) return v.some(x => hasDangerousKey(x, depth + 1));
  return Object.entries(v as Record<string, unknown>).some(([k, val]) =>
    DANGEROUS_KEYS.has(k) || hasDangerousKey(val, depth + 1));
}
function isValidNodeFields(v: Record<string, unknown>, isPatch: boolean): boolean {
  if (hasDangerousKey(v)) return false;
  const allowed = new Set(['id','kind','text','notes','revisionId','tagIds','sceneNumber',
    'omitted','extension','characterId','left','right','shotId','depth','category']);
  for (const [k, val] of Object.entries(v)) {
    if (!allowed.has(k)) return false;
    if (k === 'kind') {
      if (!isStr(val) || !(ELEMENT_KINDS as readonly string[]).includes(val)) return false;
    } else if (PATCH_STR_KEYS.includes(k) || k === 'id') {
      if (!isStr(val)) return false;
    } else if (k === 'category') {
      if (!isStr(val) || !NOTE_CATEGORIES.includes(val)) return false;
    } else if (k === 'omitted') {
      if (typeof val !== 'boolean') return false;
    } else if (k === 'depth') {
      if (!isNum(val)) return false;
    } else if (k === 'left' || k === 'right') {
      if (!isValidBlock(val)) return false;
    } else if (k === 'tagIds') {
      if (!Array.isArray(val) || !val.every(isStr)) return false;
    } else if (k === 'notes') {
      if (!Array.isArray(val) || !val.every(n => isRecord(n) && isStr(n.id) && isStr(n.text)
          && (n.category === undefined
            || (isStr(n.category) && NOTE_CATEGORIES.includes(n.category))))) return false;
    }
  }
  if (v.kind === 'dualDialogue' && !(isValidBlock(v.left) && isValidBlock(v.right)))
    return false;
  void isPatch;
  return true;
}
export function isSyncOp(v: unknown): v is SyncOp {
  if (!isRecord(v) || !isStr(v.opId) || !v.opId || !isStr(v.clientId) || !v.clientId
      || !isNum(v.lamport) || !Number.isInteger(v.lamport)
      || v.lamport < 0 || v.lamport > MAX_LAMPORT
      || (v.nonce !== undefined && !isStr(v.nonce))) return false;
  switch (v.type) {
    case 'insert':
      return isRecord(v.node) && isStr(v.node.id) && isStr(v.node.kind)
        && isStr(v.node.text) && isValidNodeFields(v.node, false)
        && (v.afterId === null || isStr(v.afterId));
    case 'update':
      return isStr(v.nodeId) && isRecord(v.patch) && isValidNodeFields(v.patch, true)
        && !('id' in v.patch);
    case 'delete': return isStr(v.nodeId);
    case 'move': return isStr(v.nodeId) && (v.afterId === null || isStr(v.afterId));
    default: return false;
  }
}

/** A base/snapshot node list is only safe to derive from when every entry
 *  is a node-shaped record; [null] or [42] used to crash derive() with an
 *  undocumented TypeError instead of the documented validation Error. */
const isNodeList = (v: unknown): v is ScriptNode[] =>
  Array.isArray(v) && v.every(n =>
    isRecord(n) && isStr(n.id) && isStr(n.kind) && isStr(n.text)
    && isValidNodeFields(n, false));

function isValidRanges(v: unknown): boolean {
  return isRecord(v) && Object.entries(v).every(([k, iv]) =>
    !DANGEROUS_KEYS.has(k) && Array.isArray(iv) && iv.every(p =>
      Array.isArray(p) && p.length === 2 && isNum(p[0]) && isNum(p[1])
      && Number.isInteger(p[0]) && Number.isInteger(p[1])
      && p[0] >= 0 && p[1] >= p[0] && p[1] <= MAX_LAMPORT));
}
/** Parse + validate a wire message. Throws on anything malformed. */
export function decodeMessage(json: string): SyncMessage {
  let v: unknown;
  try { v = JSON.parse(json); } catch { throw new Error('decodeMessage: invalid JSON'); }
  if (!isRecord(v) || !isStr(v.type)) throw new Error('decodeMessage: not a message object');
  const isValidVector = (x: unknown): boolean =>
    isRecord(x) && !Object.keys(x).some(k => DANGEROUS_KEYS.has(k))
    && Object.values(x).every(n => isNum(n) && Number.isInteger(n)
      && n >= 0 && n <= MAX_LAMPORT);
  const isValidSeen = (x: unknown): boolean =>
    x === undefined || (Array.isArray(x) && x.every(isStr));
  switch (v.type) {
    case 'hello':
      if (!isStr(v.clientId) || !isNum(v.lamport)
          || !Number.isInteger(v.lamport) || v.lamport < 0
          || v.lamport > MAX_LAMPORT || !isValidVector(v.vector)
          || !isValidSeen(v.seenOpIds)
          || (v.ranges !== undefined && !isValidRanges(v.ranges)))
        throw new Error('decodeMessage: malformed hello');
      break;
    case 'catchUp':
      if ((v.vector === undefined && v.seenOpIds === undefined && v.ranges === undefined)
          || (v.vector !== undefined && !isValidVector(v.vector))
          || !isValidSeen(v.seenOpIds)
          || (v.ranges !== undefined && !isValidRanges(v.ranges)))
        throw new Error('decodeMessage: malformed catchUp');
      break;
    case 'snapshot':
      if (!isNum(v.lamport) || !Number.isInteger(v.lamport) || v.lamport < 0 || v.lamport > MAX_LAMPORT || !isRecord(v.state) || !isNodeList(v.state.nodes)
          || !Array.isArray(v.state.opLog) || !isNodeList(v.state.base)
          || !v.state.opLog.every(isSyncOp))
        throw new Error('decodeMessage: malformed snapshot');
      break;
    case 'ops':
      if (!Array.isArray(v.ops) || !v.ops.every(isSyncOp))
        throw new Error('decodeMessage: malformed ops');
      break;
    case 'presence':
      if (!isRecord(v.presence) || !isStr(v.presence.clientId)
          || !isStr(v.presence.user) || !isNum(v.presence.updatedAt)
          || hasDangerousKey(v.presence)
          || (v.presence.color !== undefined && !isStr(v.presence.color))
          || (v.presence.cursorNodeId !== undefined && !isStr(v.presence.cursorNodeId)))
        throw new Error('decodeMessage: malformed presence');
      break;
    default:
      throw new Error(`decodeMessage: unknown type ${JSON.stringify(v.type)}`);
  }
  return v as SyncMessage;
}

export interface CatchUpRequest {
  /** Present on the wire form (catchUpRequest()); optional so plain
   *  {seenOpIds}/{ranges} literals remain valid catchUp() inputs. */
  type?: 'catchUp';
  vector?: Record<string, number>;
  /** Exact op identities: opKey() values ("opId#nonce"), not bare opIds.
   *  A bare opId is ambiguous between forks of one clientId — catchUp
   *  treats it as proving only a legacy no-nonce op and resends nonce
   *  ops (the peer dedupes), rather than losing a fork op. */
  seenOpIds?: string[];
  ranges?: Record<string, [number, number][]>;
}
/** Hole-aware catch-up request for a peer: seen op identities + lamport
 *  ranges. A bare version vector (max lamport per client) cannot express
 *  "saw lamport 3 but not 1-2", so vector-only catch-up silently skipped
 *  the hole. This is a SyncMessage: encodeMessage(catchUpRequest(state))
 *  on the sender, decodeMessage(...) then catchUp(local, decoded) on the
 *  peer. helloMessage carries the same seen/ranges fields. */
export function catchUpRequest(
  state: ReplicaState,
): CatchUpRequest & { type: 'catchUp' } {
  return { type: 'catchUp', vector: { ...state.vector },
    seenOpIds: [...(state.seenOpIds ?? state.opLog.map(opKey))],
    ranges: clone(state.ranges ?? {}) };
}

/**
 * Ops from opLog (default: the local log) that a peer is missing.
 * Preferred input: catchUpRequest(peer) / the decoded catchUp or hello
 * SyncMessage / the peer ReplicaState — all hole-aware. Legacy inputs
 * (bare vector record or lamport number) remain lossy: they assume the
 * peer saw everything up to that clock. Result in total order.
 *
 * Nonce rules (fork safety): only an exact opKey in seenOpIds proves a
 * nonce op was seen. A bare opId proves only a legacy no-nonce op; for
 * nonce ops it is ambiguous between forks, so they are resent (peer
 * dedupes by opKey). Lamport ranges are a summary: they prove an op
 * unless the local log itself holds colliding forks at that
 * (clientId, lamport) — ranges cannot tell those apart, so colliding
 * fork ops are resent unless their exact opKey was seen. The same
 * applies when the peer's seen list itself proves a fork exists: a
 * seen opKey sharing this op's opId under a different nonce (the
 * hello/catchUp of a replica that took the other fork), or a bare
 * opId for a nonce op, means the range covering that lamport may be
 * the other fork's — ranges must not suppress the resend, or each
 * side of a fork would believe the other already has its op and the
 * fork would never heal. Partial seenOpIds + ranges otherwise
 * combine: ranges still cover the ops the partial seen list omits,
 * so nothing already-seen is needlessly resent.
 */
export function catchUp(
  localState: ReplicaState,
  remote: Record<string, number> | number | CatchUpRequest | ReplicaState
    | SyncMessage | string[],
  opLog: SyncOp[] = localState.opLog,
): SyncOp[] {
  let missing: SyncOp[];
  if (typeof remote === 'number') {
    missing = opLog.filter(o => o.lamport > remote);
  } else if (Array.isArray(remote)) {
    const seen = new Set(remote);
    missing = opLog.filter(o =>
      !seen.has(opKey(o)) && (o.nonce || !seen.has(o.opId)));
  } else if (remote && (Array.isArray((remote as CatchUpRequest).seenOpIds)
      || (remote as CatchUpRequest).ranges)) {
    const req = remote as CatchUpRequest;
    const seen = new Set(req.seenOpIds ?? []);
    const ranges = req.ranges;
    // Distinct op identities per (clientId, lamport) in the local log:
    // >1 means forks collide there and ranges cannot prove either one.
    const forksAt = new Map<string, Set<string>>();
    for (const o of opLog) {
      const k = `${o.clientId}\0${o.lamport}`;
      const set = forksAt.get(k) ?? new Set<string>();
      set.add(opKey(o)); forksAt.set(k, set);
    }
    // opIds the peer proves it saw under some identity: exact opKeys
    // contribute their bare opId, bare entries contribute themselves.
    const seenOpIdForms = new Set<string>();
    for (const k of seen) {
      seenOpIdForms.add(k);
      const hash = k.indexOf('#');
      if (hash > 0) seenOpIdForms.add(k.slice(0, hash));
    }
    missing = opLog.filter(o => {
      if (seen.has(opKey(o))) return false;
      if (!o.nonce && seen.has(o.opId)) return false;
      // Fork evidence: peer saw this opId but not this opKey (a
      // different nonce, or only the bare ambiguous form). Its range
      // at this lamport cannot prove it saw THIS fork.
      if (o.nonce && seenOpIdForms.has(o.opId)) return true;
      if (ranges) {
        if (o.nonce && (forksAt.get(`${o.clientId}\0${o.lamport}`)?.size ?? 0) > 1)
          return true; // colliding forks: ranges are ambiguous, resend
        const iv = getOwn(ranges, o.clientId);
        if (iv && iv.some(([lo, hi]) => o.lamport >= lo && o.lamport <= hi))
          return false;
      }
      return true;
    });
  } else {
    const vector = (remote as CatchUpRequest)?.vector
      ?? remote as Record<string, number>;
    missing = opLog.filter(o =>
      o.lamport > (getOwn(vector, o.clientId) ?? 0));
  }
  return sortSyncOps(clone(missing));
}

/**
 * Adopt a snapshot if it carries anything new. Rather than blindly replacing
 * (which would drop local ops the snapshot predates), op logs are unioned
 * and state re-derived — so an older snapshot never regresses a newer
 * replica, and a fresh replica adopting a snapshot gets its full state.
 * Assumes both replicas share the same document/base origin.
 */
export function applySnapshot(
  state: ReplicaState, snapshot: SyncMessage | ReplicaState,
): ReplicaState {
  const remote = (snapshot as SyncMessage).type === 'snapshot'
    ? (snapshot as { state: ReplicaState }).state
    : snapshot as ReplicaState;
  const byKey = new Map(state.opLog.map(o => [opKey(o), o]));
  const fresh = remote.opLog.filter(o => {
    const prev = byKey.get(opKey(o));
    return !prev || JSON.stringify(clone(o)) < JSON.stringify(prev);
  });
  const adoptBase = remote.lamport >= state.lamport || state.base.length === 0;
  if (!fresh.length && !adoptBase) return state;
  if (!fresh.length && state.lamport > 0) return state; // nothing new to learn
  return derive(
    adoptBase ? remote.base : state.base,
    [...state.opLog, ...clone(fresh)],
    state.clientId,
  );
}

export function serializeReplica(state: ReplicaState): string {
  return JSON.stringify(state);
}
export function deserializeReplica(json: string): ReplicaState {
  let v: unknown;
  try { v = JSON.parse(json); } catch { throw new Error('deserializeReplica: invalid JSON'); }
  if (!isRecord(v) || !isNodeList(v.base) || !Array.isArray(v.opLog)
      || !v.opLog.every(isSyncOp) || !isStr(v.clientId))
    throw new Error('deserializeReplica: malformed replica state');
  // Re-derive rather than trusting stored derived fields.
  return derive(v.base as ScriptNode[], v.opLog as SyncOp[], v.clientId);
}
