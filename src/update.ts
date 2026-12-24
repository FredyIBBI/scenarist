// P4: app update checking — strict semver + update-feed parsing/selection.
//
// Pure and deterministic: fetching the feed is the caller's job; this module
// only parses/validates it and picks the best applicable release.
//
// Feed validation policy: THROW on anything structurally invalid, skip
// nothing silently. A malformed feed is a publishing bug; quietly dropping
// a broken release could strand users on an old version with no signal.
// Unknown extra fields are ignored (forward compatibility).

export interface SemVer {
  major: number;
  minor: number;
  patch: number;
  /** Prerelease identifiers; numeric ones as numbers. [] = release. */
  prerelease: (string | number)[];
  /** Build metadata verbatim (ignored for precedence); absent if none. */
  build?: string;
}

// Official semver.org grammar, plus an optional leading "v".
const SEMVER_RE = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

/** Parse a semver string (optional leading "v"). Null when invalid. */
export function parseSemver(v: string): SemVer | null {
  if (typeof v !== 'string' || v.length > 256) return null;
  const m = SEMVER_RE.exec(v.trim());
  if (!m) return null;
  // Absurd digit counts would parse to Infinity / lose integer precision
  // and break precedence comparisons; reject beyond safe integers.
  const numericParts = [m[1], m[2], m[3],
    ...(m[4] ? m[4].split('.').filter(id => /^\d+$/.test(id)) : [])];
  if (numericParts.some(part => !Number.isSafeInteger(Number(part))))
    return null;
  const out: SemVer = {
    major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]),
    prerelease: m[4]
      ? m[4].split('.').map(id => (/^\d+$/.test(id) ? Number(id) : id))
      : [],
  };
  if (m[5] !== undefined) out.build = m[5];
  return out;
}

const coerce = (v: string | SemVer): SemVer => {
  if (typeof v !== 'string') return v;
  const parsed = parseSemver(v);
  if (!parsed) throw new RangeError(`invalid semver version: ${JSON.stringify(v)}`);
  return parsed;
};

/**
 * Semver precedence: -1 / 0 / 1. Build metadata is ignored.
 * Prerelease rules: a release outranks its prereleases; identifiers compare
 * left to right — numeric numerically, alphanumeric lexically (ASCII),
 * numeric < alphanumeric, and a shorter list is lower when it is a prefix.
 * Throws RangeError on an unparseable string argument.
 */
export function compareSemver(a: string | SemVer, b: string | SemVer): -1 | 0 | 1 {
  const x = coerce(a), y = coerce(b);
  for (const k of ['major', 'minor', 'patch'] as const)
    if (x[k] !== y[k]) return x[k] < y[k] ? -1 : 1;
  const xp = x.prerelease, yp = y.prerelease;
  if (xp.length === 0 && yp.length === 0) return 0;
  if (xp.length === 0) return 1;  // release > prerelease
  if (yp.length === 0) return -1;
  for (let i = 0; i < Math.max(xp.length, yp.length); i++) {
    if (i >= xp.length) return -1; // shorter prefix list is lower
    if (i >= yp.length) return 1;
    const xi = xp[i], yi = yp[i];
    if (xi === yi) continue;
    if (typeof xi === 'number' && typeof yi === 'number') return xi < yi ? -1 : 1;
    if (typeof xi === 'number') return -1; // numeric < alphanumeric
    if (typeof yi === 'number') return 1;
    return xi < yi ? -1 : 1;
  }
  return 0;
}

/** True when candidate is strictly newer than current. */
export function isNewer(candidate: string | SemVer, current: string | SemVer): boolean {
  return compareSemver(candidate, current) > 0;
}

// --- Update feed -------------------------------------------------------------
export type UpdateChannel = 'stable' | 'beta';

export interface UpdateRelease {
  version: string;
  channel: UpdateChannel;
  date?: string;
  notes?: string;
  /** Platform key (caller's convention, e.g. "win32-x64") → download URL. */
  downloads?: Record<string, string>;
  /**
   * Oldest version allowed to keep running: a current version below this
   * makes the update mandatory (see SelectedUpdate.mandatory).
   */
  minSupportedVersion?: string;
}
export interface UpdateFeed {
  channel?: UpdateChannel;
  releases: UpdateRelease[];
}
export interface SelectedUpdate extends UpdateRelease {
  /** downloads[platform] when a platform was given and present. */
  downloadUrl?: string;
  /** True when current < release.minSupportedVersion (forced update). */
  mandatory: boolean;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isChannel = (v: unknown): v is UpdateChannel => v === 'stable' || v === 'beta';

/**
 * Parse + validate an update feed (JSON string or already-parsed value).
 * Throws a descriptive Error on any structural problem — invalid version,
 * missing/unknown channel, non-string download URL, duplicate
 * version+channel, … — and never silently skips a release. (The same
 * version may appear once per channel: a beta later promoted to stable.)
 * Returns a normalized copy; the input is not mutated.
 */
export function parseUpdateFeed(json: string | unknown): UpdateFeed {
  let raw: unknown = json;
  if (typeof json === 'string') {
    try { raw = JSON.parse(json); }
    catch (e) { throw new Error(`update feed is not valid JSON: ${(e as Error).message}`); }
  }
  if (!isRecord(raw)) throw new Error('update feed must be a JSON object');
  if (raw.channel !== undefined && !isChannel(raw.channel))
    throw new Error(`update feed channel must be "stable" or "beta", got ${JSON.stringify(raw.channel)}`);
  if (!Array.isArray(raw.releases)) throw new Error('update feed releases must be an array');

  const seen = new Set<string>();
  const releases: UpdateRelease[] = raw.releases.map((r, i) => {
    const at = `releases[${i}]`;
    if (!isRecord(r)) throw new Error(`${at} must be an object`);
    if (typeof r.version !== 'string' || !parseSemver(r.version))
      throw new Error(`${at}.version is not a valid semver: ${JSON.stringify(r.version)}`);
    if (!isChannel(r.channel))
      throw new Error(`${at}.channel must be "stable" or "beta", got ${JSON.stringify(r.channel)}`);
    // Build metadata is ignored for precedence, so 1.0.0+build1 and
    // 1.0.0+build2 (or v1.0.0) are the same release slot in a channel.
    const parsed = parseSemver(r.version)!;
    const key = `${r.channel}:${parsed.major}.${parsed.minor}.${parsed.patch}` +
      (parsed.prerelease.length ? `-${parsed.prerelease.join('.')}` : '');
    if (seen.has(key)) throw new Error(`duplicate release in feed: ${r.version} (${r.channel})`);
    seen.add(key);
    if (r.date !== undefined && typeof r.date !== 'string')
      throw new Error(`${at}.date must be a string`);
    if (r.notes !== undefined && typeof r.notes !== 'string')
      throw new Error(`${at}.notes must be a string`);
    if (r.minSupportedVersion !== undefined &&
        (typeof r.minSupportedVersion !== 'string' || !parseSemver(r.minSupportedVersion)))
      throw new Error(`${at}.minSupportedVersion is not a valid semver: ${JSON.stringify(r.minSupportedVersion)}`);
    let downloads: Record<string, string> | undefined;
    if (r.downloads !== undefined) {
      if (!isRecord(r.downloads)) throw new Error(`${at}.downloads must be an object of platform → URL`);
      downloads = {};
      for (const [platform, url] of Object.entries(r.downloads)) {
        if (typeof url !== 'string' || !url.trim())
          throw new Error(`${at}.downloads[${JSON.stringify(platform)}] must be a non-empty URL string`);
        Object.defineProperty(downloads, platform, {
          value: url, enumerable: true, writable: true, configurable: true,
        });
      }
    }
    const out: UpdateRelease = { version: r.version, channel: r.channel };
    if (r.date !== undefined) out.date = r.date as string;
    if (r.notes !== undefined) out.notes = r.notes as string;
    if (downloads !== undefined) out.downloads = downloads;
    if (r.minSupportedVersion !== undefined)
      out.minSupportedVersion = r.minSupportedVersion as string;
    return out;
  });

  const feed: UpdateFeed = { releases };
  if (raw.channel !== undefined) feed.channel = raw.channel as UpdateChannel;
  return feed;
}

export interface SelectUpdateOptions {
  /** Default 'stable'. Stable sees only stable; beta sees both. */
  channel?: UpdateChannel;
  /**
   * Platform key into release.downloads. Attaches downloadUrl when present;
   * does NOT filter out releases lacking that platform (the caller decides
   * what a missing downloadUrl means — e.g. "update exists, no build yet").
   */
  platform?: string;
}

/**
 * Best (highest-version) release newer than currentVersion and visible to
 * the channel, or null. A version present in both channels resolves to the
 * stable entry (promotion). Throws RangeError on invalid currentVersion.
 */
export function selectUpdate(
  feed: UpdateFeed,
  currentVersion: string,
  opts: SelectUpdateOptions = {},
): SelectedUpdate | null {
  const current = coerce(currentVersion);
  const channel = opts.channel ?? 'stable';
  let best: UpdateRelease | null = null;
  for (const r of feed.releases) {
    if (channel === 'stable' && r.channel !== 'stable') continue;
    if (compareSemver(r.version, current) <= 0) continue;
    if (!best) { best = r; continue; }
    const cmp = compareSemver(r.version, best.version);
    if (cmp > 0 || (cmp === 0 && r.channel === 'stable' && best.channel === 'beta'))
      best = r;
  }
  if (!best) return null;
  return {
    ...best,
    downloads: best.downloads ? { ...best.downloads } : undefined,
    downloadUrl: opts.platform && best.downloads
      && Object.prototype.hasOwnProperty.call(best.downloads, opts.platform)
      && typeof best.downloads[opts.platform] === 'string'
      ? best.downloads[opts.platform] : undefined,
    mandatory: best.minSupportedVersion !== undefined &&
      compareSemver(current, best.minSupportedVersion) < 0,
  };
}

/** Convenience boolean over selectUpdate. */
export function updateAvailable(
  feed: UpdateFeed,
  currentVersion: string,
  opts: SelectUpdateOptions = {},
): boolean {
  return selectUpdate(feed, currentVersion, opts) !== null;
}
