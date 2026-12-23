// TrueType font subsetting, pure TypeScript, zero dependencies.
//
// Given a glyf-flavoured TTF and the set of codepoints actually used, builds
// a new, much smaller TTF containing only those glyphs (plus .notdef and the
// transitive closure of composite-glyph components, so accented letters built
// from base+accent components keep rendering). GIDs are remapped densely;
// cmap (format 4), loca (long format), glyf (composite component indices
// rewritten), hmtx, head/hhea/maxp and table checksums are all rebuilt.
//
// Deliberately dropped: hinting bytecode (fpgm/prep/cvt), name/OS-2/post
// name strings (post is rewritten as format 3.0), GSUB/GPOS shaping tables.
// Screenplay text is monospace Courier with no ligatures/shaping, so none of
// those affect rendering; dropping them is where most of the size goes.
// CFF-flavoured OpenType (.otf) is rejected with a clear error — the caller
// falls back to embedding the font whole.

export interface SubsetResult {
  bytes: Uint8Array;
  /** old GID -> new GID (only for glyphs kept, incl. composite components) */
  gidMap: Map<number, number>;
  /** codepoint -> new GID (0 when the font has no glyph for it) */
  codepointToGid: Map<number, number>;
  glyphCount: number;       // glyphs in the subset (incl. .notdef)
  originalGlyphCount: number;
}

interface TableDir { offset: number; length: number; }

function tableDirectory(bytes: Uint8Array): Map<string, TableDir> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (tag === 'OTTO') throw new Error('CFF-flavoured OpenType font: subsetting unsupported');
  if (tag === 'ttcf') throw new Error('TrueType Collection: subsetting unsupported');
  const tables = new Map<string, TableDir>();
  for (let i = 0, n = dv.getUint16(4); i < n; i++) {
    const o = 12 + i * 16;
    tables.set(String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]),
      { offset: dv.getUint32(o + 8), length: dv.getUint32(o + 12) });
  }
  if (!tables.has('glyf') || !tables.has('loca'))
    throw new Error('font has no glyf/loca tables: subsetting unsupported');
  return tables;
}

/** cmap reader (format 4 + 12), best subtable wins — same policy as pdf-writer. */
export function cmapLookup(bytes: Uint8Array, tables: Map<string, TableDir>) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (o: number) => dv.getUint16(o), u32 = (o: number) => dv.getUint32(o);
  const cmapTable = tables.get('cmap');
  if (!cmapTable) throw new Error('font has no cmap table: subsetting unsupported');
  const cmap = cmapTable.offset;
  let sub = -1, best = -1, fmt = -1;
  try {
    for (let i = 0, n = u16(cmap + 2); i < n; i++) {
      const plat = u16(cmap + 4 + i * 8), enc = u16(cmap + 6 + i * 8);
      const off = cmap + u32(cmap + 8 + i * 8), f = u16(off);
      const score = (plat === 3 && enc === 10 && f === 12) ? 4
        : plat === 0 ? 3 : (plat === 3 && enc === 1) ? 2 : f === 4 || f === 12 ? 1 : 0;
      if (score > best) { best = score; sub = off; fmt = f; }
    }
  } catch (e) {
    if (e instanceof RangeError)
      throw new Error(`corrupt or truncated font cmap: ${e.message}`);
    throw e;
  }
  if (sub < 0) return () => 0; // no subtables: no glyphs
  const lookup = (cp: number): number => {
    if (fmt === 12) {
      let lo = 0, hi = u32(sub + 12) - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1, o = sub + 16 + mid * 12;
        const start = u32(o), end = u32(o + 4);
        if (cp < start) hi = mid - 1; else if (cp > end) lo = mid + 1;
        else return u32(o + 8) + (cp - start);
      }
      return 0;
    }
    if (fmt === 4 && cp <= 0xffff) {
      const segCount = u16(sub + 6) / 2;
      const endOff = sub + 14, startOff = endOff + 2 * segCount + 2;
      const deltaOff = startOff + 2 * segCount, rangeOff = deltaOff + 2 * segCount;
      for (let s = 0; s < segCount; s++) {
        if (cp > u16(endOff + s * 2)) continue;
        const start = u16(startOff + s * 2); if (cp < start) return 0;
        const delta = dv.getInt16(deltaOff + s * 2), ro = u16(rangeOff + s * 2);
        if (!ro) return (cp + delta) & 0xffff;
        const g = u16(rangeOff + s * 2 + ro + (cp - start) * 2);
        return g ? (g + delta) & 0xffff : 0;
      }
    }
    return 0;
  };
  // Hostile segment offsets can point outside the file; that is "no glyph
  // for this codepoint", not a RangeError leaking to the caller.
  return (cp: number): number => {
    try { return lookup(cp); } catch (e) {
      if (e instanceof RangeError) return 0;
      throw e;
    }
  };
}

const align4 = (n: number) => (n + 3) & ~3;
function checksum(data: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) {
    let word = 0;
    for (let j = 0; j < 4; j++) word = (word << 8) | (data[i + j] ?? 0);
    sum = (sum + word) >>> 0;
  }
  return sum >>> 0;
}

export function subsetTtf(fontBytes: Uint8Array, codepoints: Iterable<number>): SubsetResult {
  try {
    return subsetTtfInner(fontBytes, codepoints);
  } catch (e) {
    // Truncated/corrupt tables surface as DataView RangeErrors deep in
    // the parser; callers get one documented error type instead.
    if (e instanceof RangeError)
      throw new Error(`corrupt or truncated font: ${e.message}`);
    throw e;
  }
}

function subsetTtfInner(fontBytes: Uint8Array, codepoints: Iterable<number>): SubsetResult {
  const tables = tableDirectory(fontBytes);
  const dv = new DataView(fontBytes.buffer, fontBytes.byteOffset, fontBytes.byteLength);
  const u16 = (o: number) => dv.getUint16(o), i16 = (o: number) => dv.getInt16(o);
  const u32 = (o: number) => dv.getUint32(o);
  const head = tables.get('head'), hhea = tables.get('hhea'), maxp = tables.get('maxp');
  const hmtx = tables.get('hmtx'), glyf = tables.get('glyf'), loca = tables.get('loca');
  if (!head || !hhea || !maxp || !hmtx || !glyf || !loca)
    throw new Error('font is missing required tables (head/hhea/maxp/hmtx/glyf/loca): subsetting unsupported');
  const numGlyphs = u16(maxp.offset + 4);
  const locaLong = i16(head.offset + 50) === 1;
  const glyphOffset = (gid: number) => locaLong
    ? u32(loca.offset + gid * 4) : u16(loca.offset + gid * 2) * 2;
  const glyphData = (gid: number): Uint8Array =>
    fontBytes.subarray(glyf.offset + glyphOffset(gid), glyf.offset + glyphOffset(gid + 1));

  // --- glyph closure: used glyphs + composite components, recursively ---
  const gidOf = cmapLookup(fontBytes, tables);
  const codepointToOld = new Map<number, number>();
  const keep = new Set<number>([0]); // .notdef always
  for (const cp of codepoints) {
    const gid = gidOf(cp);
    codepointToOld.set(cp, gid);
    if (gid) keep.add(gid);
  }
  const componentGids = (gid: number): number[] => {
    const data = glyphData(gid);
    if (data.length < 10) return [];
    const gdv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    if (gdv.getInt16(0) >= 0) return []; // simple glyph
    const out: number[] = [];
    let o = 10;
    for (;;) {
      const flags = gdv.getUint16(o);
      out.push(gdv.getUint16(o + 2));
      o += 4;
      o += (flags & 0x0001) ? 4 : 2;          // ARG_1_AND_2_ARE_WORDS
      if (flags & 0x0008) o += 2;              // WE_HAVE_A_SCALE
      else if (flags & 0x0040) o += 4;         // WE_HAVE_AN_X_AND_Y_SCALE
      else if (flags & 0x0080) o += 8;         // WE_HAVE_A_TWO_BY_TWO
      if (!(flags & 0x0020)) break;            // MORE_COMPONENTS
    }
    return out;
  };
  const queue = [...keep];
  while (queue.length) {
    for (const comp of componentGids(queue.pop()!))
      if (!keep.has(comp)) { keep.add(comp); queue.push(comp); }
  }
  // Dense remap, .notdef stays 0, rest in original order (stable output).
  const keptSorted = [...keep].sort((a, b) => a - b);
  const gidMap = new Map<number, number>(keptSorted.map((old, i) => [old, i]));
  const newCount = keptSorted.length;

  // --- glyf + loca (long format), composite indices rewritten ---
  const glyfChunks: Uint8Array[] = [];
  const locaOffsets: number[] = [];
  let glyfLen = 0;
  for (const oldGid of keptSorted) {
    locaOffsets.push(glyfLen);
    const raw = glyphData(oldGid);
    if (raw.length) {
      const data = new Uint8Array(raw); // copy: we may rewrite component ids
      const gdv = new DataView(data.buffer);
      if (data.length >= 10 && gdv.getInt16(0) < 0) {
        let o = 10;
        for (;;) {
          const flags = gdv.getUint16(o);
          gdv.setUint16(o + 2, gidMap.get(gdv.getUint16(o + 2)) ?? 0);
          o += 4;
          o += (flags & 0x0001) ? 4 : 2;
          if (flags & 0x0008) o += 2;
          else if (flags & 0x0040) o += 4;
          else if (flags & 0x0080) o += 8;
          if (!(flags & 0x0020)) break;
        }
      }
      glyfChunks.push(data);
      glyfLen += align4(data.length);
      if (align4(data.length) > data.length)
        glyfChunks.push(new Uint8Array(align4(data.length) - data.length));
    }
  }
  locaOffsets.push(glyfLen);
  const glyfTable = new Uint8Array(glyfLen);
  { let p = 0; for (const c of glyfChunks) { glyfTable.set(c, p); p += c.length; } }
  const locaTable = new Uint8Array((newCount + 1) * 4);
  { const ldv = new DataView(locaTable.buffer);
    locaOffsets.forEach((off, i) => ldv.setUint32(i * 4, off)); }

  // --- hmtx: full metrics for every kept glyph ---
  const longMetrics = u16(hhea.offset + 34);
  const advanceOf = (gid: number) => u16(hmtx.offset + Math.min(gid, longMetrics - 1) * 4);
  const lsbOf = (gid: number) => gid < longMetrics
    ? i16(hmtx.offset + gid * 4 + 2)
    : i16(hmtx.offset + longMetrics * 4 + (gid - longMetrics) * 2);
  const hmtxTable = new Uint8Array(newCount * 4);
  { const hdv = new DataView(hmtxTable.buffer);
    keptSorted.forEach((oldGid, i) => {
      hdv.setUint16(i * 4, advanceOf(oldGid));
      hdv.setInt16(i * 4 + 2, lsbOf(oldGid));
    }); }

  // --- cmap format 4: used BMP codepoints -> new GIDs ---
  const cmapEntries = [...codepointToOld.entries()]
    .filter(([cp, gid]) => gid !== 0 && cp <= 0xfffe)
    .sort((a, b) => a[0] - b[0]);
  const segCount = cmapEntries.length + 1; // + 0xFFFF sentinel
  const cmapSubLen = 16 + 8 * segCount + 2 * cmapEntries.length;
  const cmapTable = new Uint8Array(12 + cmapSubLen);
  { const cdv = new DataView(cmapTable.buffer);
    cdv.setUint16(0, 0); cdv.setUint16(2, 1);           // version, numTables
    cdv.setUint16(4, 3); cdv.setUint16(6, 1);           // platform 3, encoding 1
    cdv.setUint32(8, 12);                               // subtable offset
    const s = 12;
    const pow2 = Math.floor(Math.log2(segCount));
    cdv.setUint16(s, 4); cdv.setUint16(s + 2, cmapSubLen);
    cdv.setUint16(s + 6, segCount * 2);
    cdv.setUint16(s + 8, 2 * 2 ** pow2);                // searchRange
    cdv.setUint16(s + 10, pow2);                        // entrySelector
    cdv.setUint16(s + 12, segCount * 2 - 2 * 2 ** pow2); // rangeShift
    const endOff = s + 14, startOff = endOff + 2 * segCount + 2;
    const deltaOff = startOff + 2 * segCount, rangeOff = deltaOff + 2 * segCount;
    const glyphArrayOff = rangeOff + 2 * segCount;
    cmapEntries.forEach(([cp, oldGid], i) => {
      cdv.setUint16(endOff + i * 2, cp);
      cdv.setUint16(startOff + i * 2, cp);
      cdv.setInt16(deltaOff + i * 2, 0);
      cdv.setUint16(rangeOff + i * 2, glyphArrayOff + i * 2 - (rangeOff + i * 2));
      cdv.setUint16(glyphArrayOff + i * 2, gidMap.get(oldGid) ?? 0);
    });
    const last = segCount - 1;
    cdv.setUint16(endOff + last * 2, 0xffff);
    cdv.setUint16(startOff + last * 2, 0xffff);
    cdv.setInt16(deltaOff + last * 2, 1);               // maps to glyph 0
    cdv.setUint16(rangeOff + last * 2, 0);
  }

  // --- head / hhea / maxp: copies with subset fields patched ---
  const headTable = new Uint8Array(fontBytes.subarray(head.offset, head.offset + head.length));
  { const hdv = new DataView(headTable.buffer);
    hdv.setUint32(8, 0);        // checkSumAdjustment, filled in at the end
    hdv.setInt16(50, 1);        // indexToLocFormat = long
  }
  const hheaTable = new Uint8Array(fontBytes.subarray(hhea.offset, hhea.offset + hhea.length));
  new DataView(hheaTable.buffer).setUint16(34, newCount); // numberOfHMetrics
  const maxpTable = new Uint8Array(fontBytes.subarray(maxp.offset, maxp.offset + maxp.length));
  new DataView(maxpTable.buffer).setUint16(4, newCount);  // numGlyphs
  const postTable = new Uint8Array(32);
  new DataView(postTable.buffer).setUint32(0, 0x00030000); // format 3.0, no names

  // --- assemble sfnt with checksums ---
  const outTables: [string, Uint8Array][] = [
    ['cmap', cmapTable], ['glyf', glyfTable], ['head', headTable],
    ['hhea', hheaTable], ['hmtx', hmtxTable], ['loca', locaTable],
    ['maxp', maxpTable], ['post', postTable],
  ];
  const n = outTables.length;
  const pow2 = Math.floor(Math.log2(n));
  const headerLen = 12 + n * 16;
  let total = headerLen;
  const offsets = outTables.map(([, data]) => { const o = total; total += align4(data.length); return o; });
  const out = new Uint8Array(total);
  const odv = new DataView(out.buffer);
  odv.setUint32(0, 0x00010000);                          // sfntVersion TrueType
  odv.setUint16(4, n);
  odv.setUint16(6, 16 * 2 ** pow2);                      // searchRange
  odv.setUint16(8, pow2);                                // entrySelector
  odv.setUint16(10, n * 16 - 16 * 2 ** pow2);            // rangeShift
  outTables.forEach(([tag, data], i) => {
    const o = 12 + i * 16;
    for (let j = 0; j < 4; j++) out[o + j] = tag.charCodeAt(j);
    odv.setUint32(o + 4, checksum(data));
    odv.setUint32(o + 8, offsets[i]);
    odv.setUint32(o + 12, data.length);
    out.set(data, offsets[i]);
  });
  // Whole-font checksum magic: 0xB1B0AFBA - checksum(font with adjustment 0).
  const headAt = offsets[outTables.findIndex(([t]) => t === 'head')];
  odv.setUint32(headAt + 8, (0xb1b0afba - checksum(out)) >>> 0);

  return {
    bytes: out, gidMap, glyphCount: newCount, originalGlyphCount: numGlyphs,
    codepointToGid: new Map([...codepointToOld].map(([cp, gid]) =>
      [cp, gid ? gidMap.get(gid) ?? 0 : 0])),
  };
}
