// Storyboard whiteboard model (v1.7.0): frame cards (C1, C2, ...) freely
// placed on boards, connected by directed labelled arrows. Pure model —
// the desktop renderer is a shell over the mirrored logic.js functions
// (board*); semantics here and there must stay identical.
//
// A card may link to a shot-list entry (shotId). Linked cards sync
// description/size/movement/lens/scene/image with the shot both ways;
// the C-code lives only on the card (it is the board's own naming).
export type ArrowStyle = 'solid' | 'dashed';
export interface BoardCard {
  id: string; code: string; x: number; y: number;
  shotId?: string; sceneId?: string;
  description: string; size: string; movement: string; lens: string;
  image?: string; // data:image/(png|jpeg|webp);base64,... capped
}
export interface BoardArrow {
  id: string; from: string; to: string;
  label: string; style: ArrowStyle; color: string;
}
export interface StoryboardBoard {
  id: string; name: string; cards: BoardCard[]; arrows: BoardArrow[];
}
export interface BoardsState { activeId: string; boards: StoryboardBoard[]; }

export const BOARD_CARD_W = 240;
export const BOARD_CARD_H = 210;
export const BOARD_IMAGE_MAX_CHARS = 2_800_000; // ~2.1MB binary
export const ARROW_COLORS = ['#f07818', '#60a5fa', '#22c55e', '#eab308',
  '#a855f7', '#f87171', '#9c9ca6'];

let seq = 0;
const uid = () => 'bd' + Date.now().toString(36) + (++seq).toString(36) +
  Math.random().toString(36).slice(2, 6);
const txt = (v: unknown, d = ''): string =>
  typeof v === 'string' ? v
    : (typeof v === 'number' && Number.isFinite(v)) || typeof v === 'boolean'
      ? String(v) : d;
const clamp = (v: unknown, lo: number, hi: number, d: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
};
const safeId = (v: unknown): string => {
  if (typeof v !== 'string' && typeof v !== 'number') return uid();
  const c = String(v).replace(/[^A-Za-z0-9._:-]+/g, '-')
    .replace(/^[^A-Za-z0-9]+/, '').slice(0, 128).replace(/[^A-Za-z0-9]+$/, '');
  return c || uid();
};
export function isBoardImage(v: unknown): v is string {
  return typeof v === 'string' && v.length <= BOARD_IMAGE_MAX_CHARS &&
    /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(v);
}
const safeArrowColor = (v: unknown): string => {
  const c = txt(v).trim().toLowerCase();
  return ARROW_COLORS.includes(c) ? c : ARROW_COLORS[0];
};

/** Next free C-code on a board: C1, C2, ... (fills gaps, case-insensitive). */
export function nextCardCode(cards: BoardCard[]): string {
  const used = new Set(cards.map(c => txt(c.code).trim().toUpperCase()));
  let n = 1;
  while (used.has('C' + n)) n++;
  return 'C' + n;
}
/** Codes used more than once (for the uniqueness hint). */
export function duplicateCodes(cards: BoardCard[]): string[] {
  const seen = new Map<string, number>();
  for (const c of cards) {
    const k = txt(c.code).trim().toUpperCase();
    if (k) seen.set(k, (seen.get(k) || 0) + 1);
  }
  return [...seen.entries()].filter(([, n]) => n > 1).map(([k]) => k);
}

function normalizeCard(raw: unknown): BoardCard | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  return {
    id: safeId(c.id), code: txt(c.code).slice(0, 24),
    x: clamp(c.x, -1e6, 1e6, 0), y: clamp(c.y, -1e6, 1e6, 0),
    ...(txt(c.shotId) ? { shotId: txt(c.shotId) } : {}),
    ...(txt(c.sceneId) ? { sceneId: txt(c.sceneId) } : {}),
    description: txt(c.description), size: txt(c.size, 'CU') || 'CU',
    movement: txt(c.movement, 'Static') || 'Static', lens: txt(c.lens),
    ...(isBoardImage(c.image) ? { image: c.image } : {}),
  };
}
function normalizeArrow(raw: unknown, cardIds: Set<string>): BoardArrow | null {
  if (!raw || typeof raw !== 'object') return null;
  const a = raw as Record<string, unknown>;
  const from = txt(a.from), to = txt(a.to);
  if (!cardIds.has(from) || !cardIds.has(to) || from === to) return null;
  return { id: safeId(a.id), from, to, label: txt(a.label).slice(0, 80),
    style: a.style === 'dashed' ? 'dashed' : 'solid',
    color: safeArrowColor(a.color) };
}
const dedupe = <T extends { id: string }>(arr: T[]): T[] => {
  const seen = new Set<string>();
  for (const x of arr) { if (seen.has(x.id)) x.id = uid(); seen.add(x.id); }
  return arr;
};

/** Validate/repair any stored boards value. Never throws; always ≥1 board. */
export function normalizeBoards(raw: unknown): BoardsState {
  const s = (raw && typeof raw === 'object' && !Array.isArray(raw))
    ? raw as Record<string, unknown> : {};
  const boards: StoryboardBoard[] = [];
  if (Array.isArray(s.boards)) for (const b of s.boards.slice(0, 100)) {
    if (!b || typeof b !== 'object') continue;
    const bb = b as Record<string, unknown>;
    const cards = dedupe((Array.isArray(bb.cards) ? bb.cards.slice(0, 2000) : [])
      .map(normalizeCard).filter((c): c is BoardCard => !!c));
    for (const c of cards) if (!c.code.trim()) c.code = nextCardCode(cards);
    const ids = new Set(cards.map(c => c.id));
    const arrows = dedupe((Array.isArray(bb.arrows) ? bb.arrows.slice(0, 5000) : [])
      .map(a => normalizeArrow(a, ids)).filter((a): a is BoardArrow => !!a));
    boards.push({ id: safeId(bb.id),
      name: txt(bb.name, 'Storyboard') || 'Storyboard', cards, arrows });
  }
  dedupe(boards);
  if (!boards.length)
    boards.push({ id: uid(), name: 'Storyboard', cards: [], arrows: [] });
  const activeId = boards.some(b => b.id === txt(s.activeId))
    ? txt(s.activeId) : boards[0].id;
  return { activeId, boards };
}
export function activeBoard(state: BoardsState): StoryboardBoard {
  return state.boards.find(b => b.id === state.activeId) || state.boards[0];
}

export function addCard(board: StoryboardBoard,
    partial: Partial<BoardCard> = {}): BoardCard {
  const card: BoardCard = {
    id: uid(), code: txt(partial.code).trim() || nextCardCode(board.cards),
    x: clamp(partial.x, -1e6, 1e6, 40), y: clamp(partial.y, -1e6, 1e6, 40),
    ...(partial.shotId ? { shotId: partial.shotId } : {}),
    ...(partial.sceneId ? { sceneId: partial.sceneId } : {}),
    description: txt(partial.description), size: txt(partial.size, 'CU') || 'CU',
    movement: txt(partial.movement, 'Static') || 'Static',
    lens: txt(partial.lens),
    ...(isBoardImage(partial.image) ? { image: partial.image } : {}),
  };
  board.cards.push(card);
  return card;
}
export function duplicateCard(board: StoryboardBoard, cardId: string): BoardCard | null {
  const src = board.cards.find(c => c.id === cardId);
  if (!src) return null;
  // A duplicate is a free card (not linked to the same shot twice).
  return addCard(board, { ...src, id: undefined, code: '',
    shotId: undefined, x: src.x + 32, y: src.y + 32 });
}
/** Remove cards + every arrow touching them. Returns removed count. */
export function removeCards(board: StoryboardBoard, cardIds: string[]): number {
  const drop = new Set(cardIds);
  const before = board.cards.length;
  board.cards = board.cards.filter(c => !drop.has(c.id));
  board.arrows = board.arrows.filter(a => !drop.has(a.from) && !drop.has(a.to));
  return before - board.cards.length;
}
/** Add a directed arrow. Null on self-loop / missing card / exact duplicate. */
export function addArrow(board: StoryboardBoard, from: string, to: string,
    partial: Partial<BoardArrow> = {}): BoardArrow | null {
  if (from === to) return null;
  const ids = new Set(board.cards.map(c => c.id));
  if (!ids.has(from) || !ids.has(to)) return null;
  if (board.arrows.some(a => a.from === from && a.to === to &&
      a.label === txt(partial.label))) return null;
  const arrow: BoardArrow = { id: uid(), from, to,
    label: txt(partial.label).slice(0, 80),
    style: partial.style === 'dashed' ? 'dashed' : 'solid',
    color: safeArrowColor(partial.color) };
  board.arrows.push(arrow);
  return arrow;
}

/** Grid arrange in card order. */
export function layoutGrid(board: StoryboardBoard, cols = 4,
    gapX = 48, gapY = 48, originX = 40, originY = 40): void {
  const c = Math.max(1, Math.trunc(cols) || 4);
  board.cards.forEach((card, i) => {
    card.x = originX + (i % c) * (BOARD_CARD_W + gapX);
    card.y = originY + Math.floor(i / c) * (BOARD_CARD_H + gapY);
  });
}
/** Arrange in the given order (e.g. shot-list order) left→right, wrapping,
 *  and chain consecutive cards with arrows (existing arrows kept). */
export function layoutChain(board: StoryboardBoard, orderedIds: string[],
    perRow = 4): number {
  const byId = new Map(board.cards.map(c => [c.id, c]));
  const ordered = orderedIds.map(id => byId.get(id)).filter(Boolean) as BoardCard[];
  const rest = board.cards.filter(c => !ordered.includes(c));
  const all = [...ordered, ...rest];
  const cols = Math.max(1, Math.trunc(perRow) || 4);
  all.forEach((card, i) => {
    const row = Math.floor(i / cols), col = i % cols;
    // Snake rows so the chain flows without a long jump back.
    const xCol = row % 2 ? cols - 1 - col : col;
    card.x = 40 + xCol * (BOARD_CARD_W + 72);
    card.y = 40 + row * (BOARD_CARD_H + 64);
  });
  let added = 0;
  for (let i = 0; i + 1 < ordered.length; i++)
    if (addArrow(board, ordered[i].id, ordered[i + 1].id)) added++;
  return added;
}

/* --- shot link sync (desktop shot shape: desc/size/movement/lens/image) --- */
export interface ShotLike {
  id: string; sceneId: string; desc: string; size: string;
  movement: string; lens: string; notes?: string; image?: string;
}
export function cardFromShot(board: StoryboardBoard, shot: ShotLike,
    x = 40, y = 40): BoardCard {
  const existing = board.cards.find(c => c.shotId === shot.id);
  if (existing) { syncShotToCard(shot, existing); return existing; }
  return addCard(board, { shotId: shot.id, sceneId: shot.sceneId,
    description: shot.desc, size: shot.size, movement: shot.movement,
    lens: shot.lens, image: shot.image, x, y });
}
export function syncShotToCard(shot: ShotLike, card: BoardCard): void {
  card.sceneId = shot.sceneId; card.description = shot.desc;
  card.size = shot.size; card.movement = shot.movement; card.lens = shot.lens;
  if (isBoardImage(shot.image)) card.image = shot.image;
  else if (!shot.image) delete card.image;
}
export function syncCardToShot(card: BoardCard, shot: ShotLike): void {
  if (card.sceneId) shot.sceneId = card.sceneId;
  shot.desc = card.description; shot.size = card.size;
  shot.movement = card.movement; shot.lens = card.lens;
  if (isBoardImage(card.image)) shot.image = card.image;
  else delete shot.image;
}
export function shotFromCard(card: BoardCard, sceneId: string): ShotLike {
  return { id: uid(), sceneId: card.sceneId || sceneId, desc: card.description,
    size: card.size, movement: card.movement, lens: card.lens, notes: '',
    ...(isBoardImage(card.image) ? { image: card.image } : {}) };
}

/** Board bounds (for fit/export), padded. Empty board -> 800x600 at origin. */
export function boardBounds(board: StoryboardBoard, pad = 40):
    { x: number; y: number; w: number; h: number } {
  if (!board.cards.length) return { x: 0, y: 0, w: 800, h: 600 };
  const p = Number.isFinite(pad) ? pad : 40;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const c of board.cards) {
    const x = clamp(c.x, -1e6, 1e6, 0), y = clamp(c.y, -1e6, 1e6, 0);
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x + BOARD_CARD_W > maxX) maxX = x + BOARD_CARD_W;
    if (y + BOARD_CARD_H > maxY) maxY = y + BOARD_CARD_H;
  }
  pad = p;
  return { x: minX - pad, y: minY - pad,
    w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
}
/** Cubic path between card edge centres (right edge -> left edge, or the
 *  facing edges when the target is left of the source). */
export function arrowPath(from: BoardCard, to: BoardCard): string {
  const forward = to.x + BOARD_CARD_W / 2 >= from.x + BOARD_CARD_W / 2;
  const x1 = forward ? from.x + BOARD_CARD_W : from.x;
  const x2 = forward ? to.x : to.x + BOARD_CARD_W;
  const y1 = from.y + BOARD_CARD_H / 2, y2 = to.y + BOARD_CARD_H / 2;
  const bend = Math.max(48, Math.abs(x2 - x1) / 2);
  const dir = forward ? 1 : -1;
  return `M ${r(x1)} ${r(y1)} C ${r(x1 + bend * dir)} ${r(y1)}, ` +
    `${r(x2 - bend * dir)} ${r(y2)}, ${r(x2)} ${r(y2)}`;
}
const r = (n: number) => Number.isFinite(n) ? Math.round(n * 10) / 10 : 0;
export function arrowMidpoint(from: BoardCard, to: BoardCard):
    { x: number; y: number } {
  const forward = to.x + BOARD_CARD_W / 2 >= from.x + BOARD_CARD_W / 2;
  const x1 = forward ? from.x + BOARD_CARD_W : from.x;
  const x2 = forward ? to.x : to.x + BOARD_CARD_W;
  return { x: (x1 + x2) / 2, y: (from.y + to.y) / 2 + BOARD_CARD_H / 2 };
}

const esc = (s: unknown): string => txt(s).replace(/&/g, '&amp;')
  .replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');
/** Standalone SVG of the board (print/PDF + PNG source). All text escaped;
 *  images only when they pass isBoardImage. */
export function boardSVG(board: StoryboardBoard,
    opts: { title?: string; dark?: boolean } = {}): string {
  const b = boardBounds(board);
  const bg = opts.dark ? '#111113' : '#f4f2ec';
  const panel = opts.dark ? '#1f1f23' : '#ffffff';
  const text = opts.dark ? '#e4e4e7' : '#1a1a1a';
  const muted = opts.dark ? '#9c9ca6' : '#5f5f59';
  const line = opts.dark ? '#2b2b31' : '#e2ded2';
  const byId = new Map(board.cards.map(c => [c.id, c]));
  const markers = ARROW_COLORS.map((c, i) =>
    `<marker id="ah${i}" markerWidth="9" markerHeight="9" refX="7" refY="3" ` +
    `orient="auto"><path d="M0,0 L8,3 L0,6 z" fill="${c}"/></marker>`).join('');
  const arrows = board.arrows.map(a => {
    const f = byId.get(a.from), t = byId.get(a.to);
    if (!f || !t) return '';
    const mid = arrowMidpoint(f, t);
    // Never interpolate a raw color into SVG: a stored board that skipped
    // normalization could inject attributes (stroke="red\" onload=...).
    const color = safeArrowColor(a.color);
    const mi = Math.max(0, ARROW_COLORS.indexOf(color));
    return `<path d="${arrowPath(f, t)}" fill="none" stroke="${esc(color)}" ` +
      `stroke-width="2.5"${a.style === 'dashed' ? ' stroke-dasharray="7 6"' : ''} ` +
      `marker-end="url(#ah${mi})"/>` +
      (a.label ? `<text x="${r(mid.x)}" y="${r(mid.y - 8)}" fill="${esc(color)}" ` +
        `font-size="13" font-weight="700" text-anchor="middle" ` +
        `font-family="Segoe UI,system-ui,sans-serif">${esc(a.label)}</text>` : '');
  }).join('');
  const cards = board.cards.map(c => {
    const img = isBoardImage(c.image)
      ? `<image href="${esc(c.image)}" x="${r(c.x + 10)}" y="${r(c.y + 34)}" ` +
        `width="${BOARD_CARD_W - 20}" height="118" preserveAspectRatio="xMidYMid slice"/>`
      : `<rect x="${r(c.x + 10)}" y="${r(c.y + 34)}" width="${BOARD_CARD_W - 20}" ` +
        `height="118" rx="6" fill="none" stroke="${line}" stroke-dasharray="5 5"/>`;
    const meta = [c.size, c.movement, c.lens].filter(Boolean).join(' · ');
    return `<g><rect x="${r(c.x)}" y="${r(c.y)}" width="${BOARD_CARD_W}" ` +
      `height="${BOARD_CARD_H}" rx="10" fill="${panel}" stroke="${line}"/>` +
      `<text x="${r(c.x + 12)}" y="${r(c.y + 24)}" fill="#f07818" font-size="16" ` +
      `font-weight="800" font-family="Segoe UI,system-ui,sans-serif">${esc(c.code)}</text>` +
      img +
      `<text x="${r(c.x + 12)}" y="${r(c.y + 170)}" fill="${text}" font-size="13" ` +
      `font-family="Segoe UI,system-ui,sans-serif">${esc(truncate(c.description, 34))}</text>` +
      `<text x="${r(c.x + 12)}" y="${r(c.y + 190)}" fill="${muted}" font-size="12" ` +
      `font-family="Segoe UI,system-ui,sans-serif">${esc(truncate(meta, 38))}</text></g>`;
  }).join('');
  const title = opts.title
    ? `<text x="${r(b.x + 4)}" y="${r(b.y + 26)}" fill="${text}" font-size="20" ` +
      `font-weight="700" font-family="Segoe UI,system-ui,sans-serif">${esc(opts.title)}</text>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${r(b.x)} ${r(b.y)} ` +
    `${r(b.w)} ${r(b.h)}" width="${Math.round(b.w)}" height="${Math.round(b.h)}">` +
    `<defs>${markers}</defs><rect x="${r(b.x)}" y="${r(b.y)}" width="${r(b.w)}" ` +
    `height="${r(b.h)}" fill="${bg}"/>${title}${arrows}${cards}</svg>`;
}
const truncate = (s: string, n: number): string => {
  const chars = Array.from(txt(s));
  return chars.length > n ? chars.slice(0, n - 1).join('') + '…' : txt(s);
};
