// P4: folder / cloud-drive sync state logic (pure; no filesystem access).
//
// The caller lists files on each side (and, ideally, remembers the manifest
// from the last successful sync as `base`), and this module decides what
// happened and what to do. It never guesses from clocks:
//
//   - Identical content hash = 'clean', whatever the mtimes say.
//   - With a base: the side that changed relative to base wins
//     ('local-newer' = local changed, remote didn't — "newer" means
//     "the changed side", not a clock comparison). Both sides changed to
//     different content = 'conflict'. Delete-vs-modify = 'conflict'.
//   - Without a base: same path, different content = 'conflict', always.
//     mtime is never used to pick a winner — clocks skew, drives rewrite
//     timestamps, and silently overwriting the wrong copy loses writing.
//   - A path present on one side only (no base) is 'local-only' /
//     'remote-only' (a new file, not a deletion — we can't know).
//     With a base proving it existed, absence is 'deleted-local' /
//     'deleted-remote' (propagate the deletion), or 'both-deleted'.
//
// Content equality: hash equality when both sides have hashes (hashes
// differing = different content, full stop). If either hash is missing,
// equality falls back to size AND mtime both matching — the best available
// signal, documented here because it can false-positive on a same-size,
// same-mtime rewrite. Prefer always hashing (hashContent / buildManifest).
import { createHash } from 'node:crypto';

export interface FileState {
  /** Normalized relative path, forward slashes (see normalizePath). */
  path: string;
  /** sha256 hex of content, when known. */
  hash?: string;
  mtimeMs: number;
  size: number;
}

export type SyncClassification =
  | 'clean' | 'local-only' | 'remote-only'
  | 'local-newer' | 'remote-newer' | 'conflict'
  | 'deleted-local' | 'deleted-remote' | 'both-deleted';

export type SyncAction =
  | 'upload' | 'download' | 'none' | 'conflict' | 'delete-remote' | 'delete-local';

/** sha256 hex digest of a string (UTF-8) or bytes. */
export function hashContent(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

/**
 * Normalize a relative sync path: backslashes → slashes, duplicate slashes
 * and '.' segments collapsed, leading './' and '/' stripped, trailing '/'
 * stripped. Throws on empty paths, NUL, and '..' segments (a sync path must
 * never escape the synced folder).
 */
export function normalizePath(p: string): string {
  if (typeof p !== 'string' || p.includes('\0'))
    throw new RangeError(`invalid sync path (NUL): ${JSON.stringify(p)}`);
  // Absolute Windows drive (C:\x, C:/x, drive-relative C:x) and UNC
  // (\\server\share, //server/share) paths escape the synced folder.
  if (/^[A-Za-z]:/.test(p) || /^\\\\/.test(p) || /^\/\//.test(p))
    throw new RangeError(`invalid sync path (absolute/drive/UNC): ${JSON.stringify(p)}`);
  // Control chars (incl. newline) break manifest rootHash line framing
  // and every downstream log/terminal; trailing dot/space and reserved
  // device names collide or fail on Windows filesystems.
  if (/[\u0000-\u001f\u007f]/.test(p))
    throw new RangeError(`invalid sync path (control character): ${JSON.stringify(p)}`);
  const parts = p.replace(/\\/g, '/').split('/').filter(seg => seg !== '' && seg !== '.');
  if (parts.some(seg => seg === '..'))
    throw new RangeError(`invalid sync path (".." segment): ${JSON.stringify(p)}`);
  if (parts.some(seg => /[. ]$/.test(seg)
      || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(seg)))
    throw new RangeError(`invalid sync path (Windows-reserved/trailing dot-space): ${JSON.stringify(p)}`);
  if (parts.length === 0) throw new RangeError(`invalid sync path (empty): ${JSON.stringify(p)}`);
  return parts.join('/');
}

function sameContent(a: FileState, b: FileState): boolean {
  if (a.hash && b.hash) return a.hash.toLowerCase() === b.hash.toLowerCase();
  return a.size === b.size && a.mtimeMs === b.mtimeMs;
}

/**
 * Classify one path. `null` = absent on that side. `base` = state at last
 * successful sync (null/omitted = unknown / never synced). Semantics are
 * documented at the top of this file.
 */
export function classifySync(
  local: FileState | null,
  remote: FileState | null,
  base?: FileState | null,
): SyncClassification {
  if (!local && !remote) return base ? 'both-deleted' : 'clean';
  if (!local) {
    if (!base) return 'remote-only';
    // Existed at base, gone locally: deletion, unless remote also changed.
    return sameContent(remote as FileState, base) ? 'deleted-local' : 'conflict';
  }
  if (!remote) {
    if (!base) return 'local-only';
    return sameContent(local, base) ? 'deleted-remote' : 'conflict';
  }
  if (sameContent(local, remote)) return 'clean';
  if (!base) return 'conflict'; // never guess a winner from mtime
  const localChanged = !sameContent(local, base);
  const remoteChanged = !sameContent(remote, base);
  if (localChanged && !remoteChanged) return 'local-newer';
  if (remoteChanged && !localChanged) return 'remote-newer';
  return 'conflict'; // both changed differently (or hash-less fallback edge)
}

const ACTION_FOR: Record<SyncClassification, SyncAction> = {
  clean: 'none',
  'both-deleted': 'none',
  'local-only': 'upload',
  'local-newer': 'upload',
  'remote-only': 'download',
  'remote-newer': 'download',
  'deleted-local': 'delete-remote',
  'deleted-remote': 'delete-local',
  conflict: 'conflict',
};

export interface SyncEntry {
  path: string;
  classification: SyncClassification;
  action: SyncAction;
  local: FileState | null;
  remote: FileState | null;
  base: FileState | null;
}
export type SyncSummary = Record<SyncClassification, number> & { total: number };
export interface ManifestComparison {
  /** One entry per path in the union of all sides, sorted by path. */
  entries: SyncEntry[];
  summary: SyncSummary;
  /**
   * Action plan for every path (sorted), including 'none' — filter those
   * out to execute. `actions` is an alias of the same list.
   */
  plan: { path: string; action: SyncAction }[];
  actions: { path: string; action: SyncAction }[];
}

function indexByPath(files: FileState[], side: string): Map<string, FileState> {
  const map = new Map<string, FileState>();
  const folded = new Map<string, string>();
  for (const f of files) {
    const path = normalizePath(f.path);
    if (map.has(path)) throw new RangeError(`duplicate path in ${side} manifest: ${path}`);
    const fold = path.toLowerCase();
    const clash = folded.get(fold);
    if (clash !== undefined && clash !== path)
      throw new RangeError(
        `case-colliding paths in ${side} manifest: ${clash} vs ${path}`);
    folded.set(fold, path);
    map.set(path, { ...f, path });
  }
  return map;
}

export function compareManifests(
  local: FileState[],
  remote: FileState[],
  base: FileState[] = [],
): ManifestComparison {
  const l = indexByPath(local, 'local');
  const r = indexByPath(remote, 'remote');
  const b = indexByPath(base, 'base');
  const paths = [...new Set([...l.keys(), ...r.keys(), ...b.keys()])].sort();

  const summary: SyncSummary = {
    total: paths.length, clean: 0, 'local-only': 0, 'remote-only': 0,
    'local-newer': 0, 'remote-newer': 0, conflict: 0,
    'deleted-local': 0, 'deleted-remote': 0, 'both-deleted': 0,
  };
  // Paths that differ only by case across sides collide on
  // case-insensitive filesystems: never auto-sync either spelling.
  const foldCount = new Map<string, number>();
  for (const path of paths)
    foldCount.set(path.toLowerCase(), (foldCount.get(path.toLowerCase()) ?? 0) + 1);
  const entries: SyncEntry[] = paths.map(path => {
    const lf = l.get(path) ?? null, rf = r.get(path) ?? null, bf = b.get(path) ?? null;
    const classification = (foldCount.get(path.toLowerCase()) ?? 0) > 1
      ? 'conflict' as const : classifySync(lf, rf, bf);
    summary[classification]++;
    return { path, classification, action: ACTION_FOR[classification], local: lf, remote: rf, base: bf };
  });
  const plan = entries.map(e => ({ path: e.path, action: e.action }));
  return { entries, summary, plan, actions: plan };
}

// --- Manifests ---------------------------------------------------------------
export interface Manifest {
  version: 1;
  /** Caller-supplied generation timestamp (ISO string or epoch ms). */
  generatedAt: string | number;
  deviceId: string;
  /** Sorted by normalized path; every entry carries a content hash. */
  files: FileState[];
  /**
   * sha256 hex of the lines `${path}:${hash}` for files sorted by path,
   * joined with '\n' (no trailing newline; empty manifest = sha256 of '').
   * Stable across devices/orderings for identical content.
   */
  rootHash: string;
}

const rootHashOf = (files: FileState[]): string =>
  hashContent(files.map(f => `${f.path}:${(f.hash as string).toLowerCase()}`).join('\n'));

export interface ManifestFileInput {
  path: string;
  content: string | Uint8Array;
  /** Defaults to numeric generatedAt, else 0. */
  mtimeMs?: number;
}

export function buildManifest(
  files: ManifestFileInput[],
  opts: { generatedAt: string | number; deviceId: string },
): Manifest {
  if (!opts.deviceId?.trim()) throw new RangeError('deviceId must not be empty');
  const seen = new Set<string>();
  const foldedSeen = new Map<string, string>();
  const states: FileState[] = files.map(f => {
    const path = normalizePath(f.path);
    if (seen.has(path)) throw new RangeError(`duplicate path in manifest: ${path}`);
    const clash = foldedSeen.get(path.toLowerCase());
    if (clash !== undefined && clash !== path)
      throw new RangeError(`case-colliding paths in manifest: ${clash} vs ${path}`);
    foldedSeen.set(path.toLowerCase(), path);
    seen.add(path);
    const bytes = typeof f.content === 'string'
      ? new TextEncoder().encode(f.content) : f.content;
    return {
      path,
      hash: hashContent(f.content),
      mtimeMs: f.mtimeMs ?? (typeof opts.generatedAt === 'number' ? opts.generatedAt : 0),
      size: bytes.byteLength,
    };
  }).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return {
    version: 1,
    generatedAt: opts.generatedAt,
    deviceId: opts.deviceId,
    files: states,
    rootHash: rootHashOf(states),
  };
}

const HEX64 = /^[0-9a-f]{64}$/i;
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Parse + validate a manifest (JSON string or already-parsed value).
 * Throws a descriptive Error on anything malformed — including a rootHash
 * that doesn't match the file list (tampered/corrupt manifest). Unknown
 * extra fields are ignored (forward compatibility within version 1);
 * returned files are sorted by normalized path.
 */
export function parseManifest(json: string | unknown): Manifest {
  let raw: unknown = json;
  if (typeof json === 'string') {
    try { raw = JSON.parse(json); }
    catch (e) { throw new Error(`manifest is not valid JSON: ${(e as Error).message}`); }
  }
  if (!isRecord(raw)) throw new Error('manifest must be a JSON object');
  if (raw.version !== 1) throw new Error(`unsupported manifest version: ${JSON.stringify(raw.version)} (expected 1)`);
  if (typeof raw.generatedAt !== 'string' &&
      !(typeof raw.generatedAt === 'number' && Number.isFinite(raw.generatedAt)))
    throw new Error('manifest.generatedAt must be a string or finite number');
  if (typeof raw.deviceId !== 'string' || !raw.deviceId.trim())
    throw new Error('manifest.deviceId must be a non-empty string');
  if (!Array.isArray(raw.files)) throw new Error('manifest.files must be an array');
  if (typeof raw.rootHash !== 'string' || !HEX64.test(raw.rootHash))
    throw new Error('manifest.rootHash must be a sha256 hex string');

  const seen = new Set<string>();
  const foldedSeen = new Map<string, string>();
  const files: FileState[] = raw.files.map((f, i) => {
    if (!isRecord(f)) throw new Error(`manifest.files[${i}] must be an object`);
    if (typeof f.path !== 'string') throw new Error(`manifest.files[${i}].path must be a string`);
    let path: string;
    try { path = normalizePath(f.path); }
    catch (e) { throw new Error(`manifest.files[${i}]: ${(e as Error).message}`); }
    if (seen.has(path)) throw new Error(`manifest has duplicate path: ${path}`);
    seen.add(path);
    const clash = foldedSeen.get(path.toLowerCase());
    if (clash !== undefined && clash !== path)
      throw new Error(`manifest has case-colliding paths: ${clash} vs ${path}`);
    foldedSeen.set(path.toLowerCase(), path);
    if (typeof f.hash !== 'string' || !HEX64.test(f.hash))
      throw new Error(`manifest.files[${i}] (${path}).hash must be a sha256 hex string`);
    if (typeof f.mtimeMs !== 'number' || !Number.isFinite(f.mtimeMs) || f.mtimeMs < 0)
      throw new Error(`manifest.files[${i}] (${path}).mtimeMs must be a finite number >= 0`);
    if (typeof f.size !== 'number' || !Number.isInteger(f.size) || f.size < 0)
      throw new Error(`manifest.files[${i}] (${path}).size must be an integer >= 0`);
    return { path, hash: f.hash.toLowerCase(), mtimeMs: f.mtimeMs, size: f.size };
  }).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  const expected = rootHashOf(files);
  if (expected !== raw.rootHash.toLowerCase())
    throw new Error(`manifest rootHash mismatch (expected ${expected}, got ${raw.rootHash}) — manifest is corrupt or tampered`);
  return {
    version: 1,
    generatedAt: raw.generatedAt as string | number,
    deviceId: raw.deviceId,
    files,
    rootHash: expected,
  };
}
