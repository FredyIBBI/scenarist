// Writing starter (v1.8.0): insertable screenplay snippets, slugline
// builder, character-extension toggling. Pure + deterministic, zero deps.
//
// A snippet is a small block template: [{kind, text}] with {{placeholder}}
// markers. insertSnippet() splices fresh ScriptNodes into a node list and
// reports where the caret/selection should land (the snippet's
// caretPlaceholderIndex-th placeholder), so the editor shell only has to
// apply the result. Labels are EN + RO throughout.
import type { CharacterNode, ElementKind, ScriptNode } from './types.ts';
import { ELEMENT_KINDS } from './types.ts';
import { splitCharacterName } from './keymap.ts';

export type SnippetCategory = 'shots' | 'dialogue' | 'transitions' | 'structures';
export interface SnippetBlock { kind: ElementKind; text: string; }
export interface Snippet {
  id: string;
  category: SnippetCategory;
  labelEn: string;
  labelRo: string;
  blocks: SnippetBlock[];
  /** Index (among all {{placeholder}} occurrences, in order) the caret
   *  lands on after insertion. -1 when the snippet has no placeholders. */
  caretPlaceholderIndex: number;
  keywords?: string[];
}
export const SNIPPET_CATEGORIES: { id: SnippetCategory; labelEn: string; labelRo: string }[] = [
  { id: 'shots', labelEn: 'Camera shots', labelRo: 'Planuri de cameră' },
  { id: 'dialogue', labelEn: 'Dialogue', labelRo: 'Dialog' },
  { id: 'transitions', labelEn: 'Transitions', labelRo: 'Tranziții' },
  { id: 'structures', labelEn: 'Scene structures', labelRo: 'Structuri de scenă' },
];

const s = (id: string, category: SnippetCategory, labelEn: string, labelRo: string,
           blocks: [ElementKind, string][], caretPlaceholderIndex = 0,
           keywords?: string[]): Snippet => ({
  id, category, labelEn, labelRo,
  blocks: blocks.map(([kind, text]) => ({ kind, text })),
  caretPlaceholderIndex, keywords,
});

export const SNIPPET_CATALOG: Snippet[] = [
  // --- Camera shots ---------------------------------------------------------
  s('close-up', 'shots', 'Close up', 'Plan apropiat (close up)', [
    ['shot', 'CLOSE UP - {{subject}}'],
    ['action', '{{action}}'],
  ], 0, ['cu', 'face']),
  s('extreme-close-up', 'shots', 'Extreme close up (ECU)', 'Plan detaliu extrem (ECU)', [
    ['shot', 'EXTREME CLOSE UP - {{detail}}'],
    ['action', '{{action}}'],
  ], 0, ['ecu', 'detail']),
  s('pov', 'shots', 'Point of view (POV)', 'Punct de vedere (POV)', [
    ['shot', "POV - {{character}}'S EYES"],
    ['action', '{{seen}}'],
  ], 0, ['pov', 'subjective']),
  s('over-the-shoulder', 'shots', 'Over the shoulder (OTS)', 'Peste umăr (OTS)', [
    ['shot', 'OVER THE SHOULDER - {{foreground}} ONTO {{subject}}'],
    ['action', '{{action}}'],
  ], 0, ['ots']),
  s('insert', 'shots', 'Insert', 'Insert / detaliu', [
    ['shot', 'INSERT - {{object}}'],
    ['action', '{{action}}'],
  ], 0, ['detail', 'prop']),
  s('tracking', 'shots', 'Tracking shot', 'Travelling de urmărire (tracking)', [
    ['shot', 'TRACKING SHOT - {{subject}}'],
    ['action', 'The camera tracks with {{subject}} as {{action}}.'],
  ], 0, ['follow', 'movement']),
  s('dolly-in', 'shots', 'Dolly in', 'Dolly in (apropiere)', [
    ['shot', 'DOLLY IN ON {{subject}}'],
    ['action', 'Slowly, we push in as {{action}}.'],
  ], 0, ['push in']),
  s('dolly-out', 'shots', 'Dolly out', 'Dolly out (depărtare)', [
    ['shot', 'DOLLY OUT FROM {{subject}}'],
    ['action', 'We pull back, revealing {{reveal}}.'],
  ], 0, ['pull back']),
  s('crane', 'shots', 'Crane shot', 'Plan cu macara (crane)', [
    ['shot', 'CRANE SHOT - {{subject}}'],
    ['action', 'The camera rises above {{place}}, {{action}}.'],
  ], 0, ['jib', 'rise']),
  s('aerial', 'shots', 'Aerial shot', 'Plan aerian', [
    ['shot', 'AERIAL SHOT - {{place}}'],
    ['action', '{{action}}'],
  ], 0, ['drone', 'establishing']),
  s('handheld', 'shots', 'Handheld', 'Cameră în mână (handheld)', [
    ['shot', 'HANDHELD - {{subject}}'],
    ['action', 'Unsteady, close: {{action}}.'],
  ], 0, ['shaky', 'documentary']),
  s('steadicam', 'shots', 'Steadicam', 'Steadicam', [
    ['shot', 'STEADICAM - {{subject}}'],
    ['action', 'Gliding through {{place}}, following {{subject}} as {{action}}.'],
  ], 0, ['gimbal', 'glide']),
  s('whip-pan', 'shots', 'Whip pan', 'Whip pan (panoramare rapidă)', [
    ['shot', 'WHIP PAN TO {{subject}}'],
    ['action', '{{action}}'],
  ], 0, ['pan', 'fast']),
  s('rack-focus', 'shots', 'Rack focus', 'Rack focus (schimbare de focus)', [
    ['shot', 'RACK FOCUS FROM {{foreground}} TO {{background}}'],
    ['action', '{{action}}'],
  ], 0, ['focus pull']),
  s('match-cut-to', 'shots', 'Match cut to', 'Match cut către', [
    ['action', '{{shape_or_action}}'],
    ['transition', 'MATCH CUT TO:'],
    ['action', '{{matching_image}}'],
  ], 0, ['match']),
  s('smash-cut-to', 'shots', 'Smash cut to', 'Smash cut către', [
    ['action', '{{action}}'],
    ['transition', 'SMASH CUT TO:'],
    ['sceneHeading', 'INT. {{location}} - DAY'],
  ], 0, ['smash', 'abrupt']),
  s('jump-cut', 'shots', 'Jump cut', 'Jump cut (tăietură în plan)', [
    ['action', '{{subject}} {{action}}.'],
    ['transition', 'JUMP CUT:'],
    ['action', 'Same frame. {{change}}.'],
  ], 0, ['jump', 'time']),
  s('establishing', 'shots', 'Establishing shot', 'Plan de stabilire (establishing)', [
    ['shot', 'ESTABLISHING SHOT - {{place}}'],
    ['action', '{{action}}'],
  ], 0, ['wide', 'geography']),
  s('two-shot', 'shots', 'Two shot', 'Plan cu două personaje (two shot)', [
    ['shot', 'TWO SHOT - {{character_a}} AND {{character_b}}'],
    ['action', '{{action}}'],
  ], 0, ['pair']),

  // --- Dialogue -------------------------------------------------------------
  s('dialogue-contd', 'dialogue', "Continued dialogue (CONT'D)", "Dialog continuat (CONT'D)", [
    ['character', "{{character}} (CONT'D)"],
    ['dialogue', '{{line}}'],
  ], 0, ['contd', 'continued']),
  s('dialogue-voice-over', 'dialogue', 'Voice over (V.O.)', 'Voce din off narativă (V.O.)', [
    ['character', '{{character}} (V.O.)'],
    ['dialogue', '{{line}}'],
  ], 0, ['vo', 'narration']),
  s('dialogue-off-screen', 'dialogue', 'Off screen (O.S.)', 'Din afara cadrului (O.S.)', [
    ['character', '{{character}} (O.S.)'],
    ['dialogue', '{{line}}'],
  ], 0, ['os', 'offscreen']),
  s('dialogue-pre-lap', 'dialogue', 'Pre-lap dialogue', 'Dialog pre-lap (sunet înainte de imagine)', [
    ['character', '{{character}} (PRE-LAP)'],
    ['dialogue', '{{line}}'],
    ['action', '{{reaction}}'],
  ], 0, ['prelap', 'j-cut', 'sound bridge']),
  s('dialogue-beat', 'dialogue', 'Beat in dialogue', 'Pauză scurtă în dialog (beat)', [
    ['character', '{{character}}'],
    ['dialogue', '{{line_before}}'],
    ['parenthetical', '(beat)'],
    ['dialogue', '{{line_after}}'],
  ], 0, ['pause', 'beat']),
  s('dialogue-pause', 'dialogue', 'Long pause', 'Pauză lungă', [
    ['character', '{{character}}'],
    ['dialogue', '{{line_before}}'],
    ['parenthetical', '(a long pause)'],
    ['dialogue', '{{line_after}}'],
  ], 0, ['silence', 'pause']),
  s('dialogue-whispering', 'dialogue', 'Whispering', 'Șoptit', [
    ['character', '{{character}}'],
    ['parenthetical', '(whispering)'],
    ['dialogue', '{{line}}'],
  ], 0, ['whisper']),
  s('dialogue-overlapping', 'dialogue', 'Overlapping dialogue', 'Dialog suprapus', [
    ['character', '{{character_a}}'],
    ['dialogue', '{{line_a}}'],
    ['character', '{{character_b}}'],
    ['parenthetical', '(overlapping)'],
    ['dialogue', '{{line_b}}'],
  ], 0, ['overlap', 'simultaneous']),
  s('dialogue-interrupted', 'dialogue', 'Interrupted line', 'Replică întreruptă', [
    ['character', '{{character_a}}'],
    ['dialogue', '{{line_a}} --'],
    ['character', '{{character_b}}'],
    ['dialogue', '{{line_b}}'],
  ], 0, ['interrupt', 'cut off']),

  // --- Transitions ----------------------------------------------------------
  s('cut-to', 'transitions', 'Cut to', 'Tăietură către (cut to)', [
    ['transition', 'CUT TO:'],
    ['sceneHeading', 'INT. {{location}} - DAY'],
  ], 0, ['cut']),
  s('dissolve-to', 'transitions', 'Dissolve to', 'Dizolvare către (dissolve)', [
    ['transition', 'DISSOLVE TO:'],
    ['sceneHeading', 'EXT. {{location}} - DAY'],
  ], 0, ['dissolve']),
  s('fade-in', 'transitions', 'Fade in (opening)', 'Fade in (deschidere)', [
    ['transition', 'FADE IN:'],
    ['sceneHeading', 'INT. {{location}} - DAY'],
    ['action', '{{action}}'],
  ], 0, ['opening', 'fade']),
  s('fade-out', 'transitions', 'Fade out', 'Fade out', [
    ['action', '{{final_action}}'],
    ['transition', 'FADE OUT.'],
  ], 0, ['fade', 'end']),
  s('fade-to-black', 'transitions', 'Fade to black', 'Fade to black (negru)', [
    ['action', '{{action}}'],
    ['transition', 'FADE TO BLACK.'],
  ], 0, ['black']),
  s('match-cut', 'transitions', 'Match cut (transition)', 'Match cut (tranziție)', [
    ['transition', 'MATCH CUT TO:'],
    ['action', '{{matching_image}}'],
  ], 0, ['match']),
  s('time-cut', 'transitions', 'Time cut', 'Tăietură de timp (time cut)', [
    ['transition', 'TIME CUT:'],
    ['sceneHeading', 'INT. {{location}} - LATER'],
    ['action', '{{what_changed}}'],
  ], 0, ['later', 'ellipsis']),

  // --- Scene structures -----------------------------------------------------
  s('montage', 'structures', 'Montage', 'Montaj', [
    ['action', 'MONTAGE - {{subject}}:'],
    ['action', '-- {{beat_a}}.'],
    ['action', '-- {{beat_b}}.'],
    ['action', '-- {{beat_c}}.'],
    ['action', 'END MONTAGE'],
  ], 0, ['sequence', 'time passing']),
  s('series-of-shots', 'structures', 'Series of shots', 'Serie de planuri', [
    ['action', 'SERIES OF SHOTS - {{place}}:'],
    ['shot', 'A) {{shot_a}}'],
    ['shot', 'B) {{shot_b}}'],
    ['shot', 'C) {{shot_c}}'],
    ['action', 'END SERIES OF SHOTS'],
  ], 0, ['series']),
  s('intercut', 'structures', 'Intercut', 'Montaj paralel (intercut)', [
    ['action', 'INTERCUT - {{place_a}} / {{place_b}}:'],
    ['action', '{{place_a}}: {{action_a}}.'],
    ['action', '{{place_b}}: {{action_b}}.'],
    ['action', 'END INTERCUT'],
  ], 0, ['parallel', 'phone']),
  s('flashback', 'structures', 'Flashback', 'Flashback (amintire)', [
    ['transition', 'FLASHBACK:'],
    ['sceneHeading', 'EXT. {{location}} - DAY'],
    ['action', '{{action}}'],
    ['transition', 'END FLASHBACK.'],
  ], 0, ['memory', 'past']),
  s('flashforward', 'structures', 'Flashforward', 'Flashforward (viitor)', [
    ['transition', 'FLASHFORWARD:'],
    ['sceneHeading', 'INT. {{location}} - NIGHT'],
    ['action', '{{action}}'],
    ['transition', 'END FLASHFORWARD.'],
  ], 0, ['future']),
  s('dream-sequence', 'structures', 'Dream sequence', 'Secvență de vis', [
    ['transition', 'DREAM SEQUENCE:'],
    ['action', '{{dream_image}}'],
    ['transition', 'END DREAM SEQUENCE.'],
  ], 0, ['dream']),
  s('title-sequence', 'structures', 'Title sequence', 'Generic / secvență de titlu', [
    ['action', 'TITLE SEQUENCE:'],
    ['action', '{{images}}'],
    ['centered', '{{title}}'],
  ], 0, ['credits', 'opening titles']),
  s('opening-image', 'structures', 'Opening image', 'Imagine de deschidere', [
    ['action', 'OPENING IMAGE: {{image}}.'],
    ['sceneHeading', 'EXT. {{location}} - DAWN'],
    ['action', '{{action}}'],
  ], 0, ['first image', 'hook']),
  s('cold-open', 'structures', 'Cold open', 'Cold open (deschidere directă)', [
    ['sceneHeading', 'INT. {{location}} - NIGHT'],
    ['action', '{{hook}}'],
    ['transition', 'SMASH TO TITLE:'],
    ['centered', '{{title}}'],
  ], 0, ['teaser', 'hook']),
  s('act-break', 'structures', 'Act break', 'Final de act', [
    ['action', '{{turning_point}}'],
    ['centered', 'END OF ACT {{act}}'],
    ['section', 'ACT {{next_act}}'],
    ['synopsis', '{{act_goal}}'],
  ], 0, ['act', 'structure']),
  s('coverage-scene', 'structures', 'Coverage scene skeleton', 'Schelet de scenă cu acoperire (coverage)', [
    ['sceneHeading', 'INT. {{location}} - DAY'],
    ['action', '{{setup}}'],
    ['character', '{{character_a}}'],
    ['dialogue', '{{line_a}}'],
    ['character', '{{character_b}}'],
    ['dialogue', '{{line_b}}'],
    ['shot', 'CLOSE UP - {{character_b}} REACTION'],
    ['action', '{{reaction}}'],
  ], 0, ['scene', 'skeleton', 'coverage']),
  s('dialogue-scene', 'structures', 'Dialogue scene skeleton', 'Schelet de scenă de dialog', [
    ['sceneHeading', 'INT. {{location}} - DAY'],
    ['action', '{{setup}}'],
    ['character', '{{character_a}}'],
    ['dialogue', '{{want}}'],
    ['character', '{{character_b}}'],
    ['parenthetical', '(beat)'],
    ['dialogue', '{{refusal}}'],
    ['action', '{{exit_beat}}'],
  ], 0, ['scene', 'skeleton', 'dialogue']),
  s('ending', 'structures', 'Ending (final image)', 'Final (imagine de încheiere)', [
    ['action', 'FINAL IMAGE: {{image}}.'],
    ['transition', 'FADE OUT.'],
    ['centered', 'THE END'],
  ], 0, ['end', 'final image']),
];

export const getSnippet = (id: string): Snippet | undefined =>
  SNIPPET_CATALOG.find(sn => sn.id === id);
export const listSnippets = (category?: SnippetCategory): Snippet[] =>
  category ? SNIPPET_CATALOG.filter(sn => sn.category === category)
           : [...SNIPPET_CATALOG];

/** Diacritic/case-insensitive search over id, EN/RO labels and keywords. */
export function searchSnippets(query: string): Snippet[] {
  const fold = (t: string) => t.normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const q = fold(query.trim());
  if (!q) return [...SNIPPET_CATALOG];
  return SNIPPET_CATALOG.filter(sn => {
    const cat = SNIPPET_CATEGORIES.find(c => c.id === sn.category);
    return fold([sn.id, sn.labelEn, sn.labelRo, cat?.labelEn, cat?.labelRo,
      ...(sn.keywords ?? [])].join(' ')).includes(q);
  });
}

// --- Placeholders ------------------------------------------------------------
const PLACEHOLDER_RE = /\{\{([A-Za-z][A-Za-z0-9_-]*)\}\}/g;
/** Placeholder names in occurrence order (duplicates kept). */
export function snippetPlaceholders(snippet: Snippet): string[] {
  return snippet.blocks.flatMap(b =>
    [...b.text.matchAll(PLACEHOLDER_RE)].map(m => m[1]));
}

export interface InsertedPlaceholder {
  name: string; index: number;
  nodeId: string; nodeIndex: number;
  /** Character offset of the placeholder (or substituted value) in its node. */
  offset: number; length: number;
  filled: boolean; value?: string;
}
export interface InsertSnippetResult {
  nodes: ScriptNode[];
  insertedIds: string[];
  /** Where the editor caret/selection should land. */
  selection: { nodeId: string; nodeIndex: number; offset: number;
               selectionLength: number; placeholder?: string };
  placeholders: InsertedPlaceholder[];
}

function blockToNode(id: string, block: SnippetBlock, text: string): ScriptNode {
  if (block.kind === 'section') return { id, kind: 'section', depth: 1, text };
  if (block.kind === 'character') {
    const { extension } = splitCharacterName(text);
    return { id, kind: 'character', text, ...(extension ? { extension } : {}) };
  }
  if (block.kind === 'dualDialogue') {
    // A {kind,text} block cannot carry both columns; the text becomes the
    // left line and the right column is left as placeholders to fill in.
    return { id, kind: 'dualDialogue', text,
      left: { character: '{{character_a}}', dialogue: text },
      right: { character: '{{character_b}}', dialogue: '{{line_b}}' } };
  }
  return { id, kind: block.kind, text } as ScriptNode;
}

/**
 * Splice a snippet's blocks into `nodes` at `atIndex` (clamped to the list
 * bounds). `values` substitutes {{placeholders}} by name; unfilled
 * placeholders stay literal so the writer can type over them, and the
 * returned selection covers the caret placeholder (or sits after its
 * substituted value). Input nodes are never mutated; inserted ids are
 * deterministic (`snippet-<id>-<n>`, suffixed until unique in the list).
 */
export function insertSnippet(
  nodes: ScriptNode[], atIndex: number,
  snippet: Snippet | string,
  values: Record<string, string> = {},
  opts: { idPrefix?: string } = {},
): InsertSnippetResult {
  const sn = typeof snippet === 'string' ? getSnippet(snippet) : snippet;
  if (!sn) throw new RangeError(`unknown snippet: ${String(snippet)}`);
  const check = validateSnippet(sn);
  if (!check.ok)
    throw new TypeError(`invalid snippet "${sn.id}": ${check.errors.join('; ')}`);
  const at = Math.max(0, Math.min(Math.trunc(atIndex) || 0, nodes.length));
  const used = new Set(nodes.map(n => n.id));
  const prefix = opts.idPrefix ?? `snippet-${sn.id}`;
  const freshId = (i: number) => {
    let id = `${prefix}-${i + 1}`, n = 2;
    while (used.has(id)) id = `${prefix}-${i + 1}-${n++}`;
    used.add(id);
    return id;
  };

  const placeholders: InsertedPlaceholder[] = [];
  const inserted: ScriptNode[] = sn.blocks.map((block, bi) => {
    const id = freshId(bi);
    let text = '', last = 0;
    for (const m of block.text.matchAll(PLACEHOLDER_RE)) {
      text += block.text.slice(last, m.index);
      const value = Object.prototype.hasOwnProperty.call(values, m[1])
        && typeof values[m[1]] === 'string' ? values[m[1]] : undefined;
      const filled = value !== undefined;
      const rendered = filled ? value : m[0];
      placeholders.push({ name: m[1], index: placeholders.length,
        nodeId: id, nodeIndex: at + bi, offset: text.length,
        length: rendered.length, filled, ...(filled ? { value } : {}) });
      text += rendered;
      last = m.index + m[0].length;
    }
    text += block.text.slice(last);
    return blockToNode(id, block, text);
  });

  const caret = placeholders[sn.caretPlaceholderIndex];
  const selection = caret
    ? { nodeId: caret.nodeId, nodeIndex: caret.nodeIndex,
        offset: caret.filled ? caret.offset + caret.length : caret.offset,
        selectionLength: caret.filled ? 0 : caret.length,
        placeholder: caret.name }
    : { nodeId: inserted[inserted.length - 1].id,
        nodeIndex: at + inserted.length - 1,
        offset: inserted[inserted.length - 1].text.length,
        selectionLength: 0 };
  return {
    nodes: [...nodes.slice(0, at), ...inserted, ...nodes.slice(at)],
    insertedIds: inserted.map(n => n.id),
    selection, placeholders,
  };
}

// --- Custom snippet validation ------------------------------------------------
export interface SnippetValidation {
  ok: boolean; errors: string[]; snippet?: Snippet;
}
const CATEGORIES: SnippetCategory[] = ['shots', 'dialogue', 'transitions', 'structures'];
/** Validate (and normalize) an unknown value as a Snippet. Never throws. */
export function validateSnippet(raw: unknown): SnippetValidation {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return { ok: false, errors: ['snippet must be an object'] };
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' ? r.id.trim() : '';
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id))
    errors.push('id must be a lowercase slug (a-z, 0-9, -)');
  const category = r.category as SnippetCategory;
  if (!CATEGORIES.includes(category))
    errors.push(`category must be one of ${CATEGORIES.join(', ')}`);
  const labelEn = typeof r.labelEn === 'string' ? r.labelEn.trim() : '';
  const labelRo = typeof r.labelRo === 'string' ? r.labelRo.trim() : '';
  if (!labelEn) errors.push('labelEn must be a non-empty string');
  if (!labelRo) errors.push('labelRo must be a non-empty string');

  const blocks: SnippetBlock[] = [];
  if (!Array.isArray(r.blocks) || r.blocks.length === 0)
    errors.push('blocks must be a non-empty array');
  else if (r.blocks.length > 40) errors.push('blocks must have at most 40 entries');
  else r.blocks.forEach((b, i) => {
    if (!b || typeof b !== 'object') { errors.push(`blocks[${i}] must be an object`); return; }
    const bb = b as Record<string, unknown>;
    if (!ELEMENT_KINDS.includes(bb.kind as ElementKind))
      errors.push(`blocks[${i}].kind "${String(bb.kind)}" is not an ElementKind`);
    if (typeof bb.text !== 'string' || !bb.text.trim())
      errors.push(`blocks[${i}].text must be a non-empty string`);
    else {
      const stripped = bb.text.replace(PLACEHOLDER_RE, '');
      if (stripped.includes('{{') || stripped.includes('}}'))
        errors.push(`blocks[${i}].text has unbalanced {{placeholder}} markers`);
      blocks.push({ kind: bb.kind as ElementKind, text: bb.text });
    }
  });

  const placeholderCount = blocks.reduce(
    (n, b) => n + [...b.text.matchAll(PLACEHOLDER_RE)].length, 0);
  let caret = typeof r.caretPlaceholderIndex === 'number'
    ? Math.trunc(r.caretPlaceholderIndex) : (placeholderCount ? 0 : -1);
  if (placeholderCount === 0) caret = -1;
  else if (caret < 0 || caret >= placeholderCount)
    errors.push(`caretPlaceholderIndex must be 0..${placeholderCount - 1}`);
  const keywords = Array.isArray(r.keywords)
    ? r.keywords.filter((k): k is string => typeof k === 'string') : undefined;

  if (errors.length) return { ok: false, errors };
  return { ok: true, errors, snippet: {
    id, category, labelEn, labelRo, blocks,
    caretPlaceholderIndex: caret, ...(keywords?.length ? { keywords } : {}),
  } };
}
/** Like validateSnippet but throws TypeError listing every problem. */
export function createCustomSnippet(raw: unknown): Snippet {
  const v = validateSnippet(raw);
  if (!v.ok || !v.snippet)
    throw new TypeError(`invalid snippet: ${v.errors.join('; ')}`);
  return v.snippet;
}

// --- Slugline builder ----------------------------------------------------------
export type SluglineTime =
  | 'day' | 'night' | 'dawn' | 'dusk' | 'continuous' | 'later' | 'momentsLater';
const TIME_LABELS: Record<SluglineTime, { en: string; ro: string }> = {
  day: { en: 'DAY', ro: 'ZI' },
  night: { en: 'NIGHT', ro: 'NOAPTE' },
  dawn: { en: 'DAWN', ro: 'ZORI' },
  dusk: { en: 'DUSK', ro: 'AMURG' },
  continuous: { en: 'CONTINUOUS', ro: 'CONTINUU' },
  later: { en: 'LATER', ro: 'MAI TÂRZIU' },
  momentsLater: { en: 'MOMENTS LATER', ro: 'PUȚIN MAI TÂRZIU' },
};
export interface SluglineInput {
  intExt: 'INT' | 'EXT' | 'INT/EXT' | 'I/E';
  location: string;
  /** Appended as "LOCATION - SUBLOCATION" (e.g. house / kitchen). */
  sublocation?: string;
  /** Canonical time key, or a raw token passed through uppercased. */
  time?: SluglineTime | string;
  lang?: 'en' | 'ro';
}
/**
 * Build a slugline: buildSlugline({intExt:'INT', location:'liceu - coridor',
 * time:'day', lang:'ro'}) -> "INT. LICEU - CORIDOR - ZI".
 * Round-trips through keymap.parseSlugline for every canonical time.
 */
export function buildSlugline(input: SluglineInput): string {
  const intExt = input.intExt === 'I/E' ? 'INT/EXT' : input.intExt;
  if (!['INT', 'EXT', 'INT/EXT'].includes(intExt))
    throw new RangeError(`intExt must be INT, EXT or INT/EXT, got "${input.intExt}"`);
  const clean = (t: string) => t.trim().replace(/\s+/g, ' ').toUpperCase();
  const location = clean(input.location ?? '');
  if (!location) throw new RangeError('location must be non-empty');
  const parts = [location];
  if (input.sublocation?.trim()) parts.push(clean(input.sublocation));
  if (input.time) {
    const canonical = Object.prototype.hasOwnProperty.call(TIME_LABELS, input.time)
      ? TIME_LABELS[input.time as SluglineTime] : undefined;
    parts.push(canonical
      ? canonical[input.lang === 'ro' ? 'ro' : 'en'] : clean(input.time));
  }
  return `${intExt}. ${parts.join(' - ')}`;
}

// --- Character extension toggle -------------------------------------------------
export type CharacterExtension = "CONT'D" | 'V.O.' | 'O.S.';
const EXTENSION_ALIASES: Record<string, CharacterExtension> = {
  "CONT'D": "CONT'D", 'CONTD': "CONT'D", 'CONTINUED': "CONT'D",
  'V.O.': 'V.O.', 'V.O': 'V.O.', 'VO': 'V.O.', 'VOICE OVER': 'V.O.',
  'O.S.': 'O.S.', 'O.S': 'O.S.', 'OS': 'O.S.', 'OFF SCREEN': 'O.S.',
};
/** Normalize "vo" / "(v.o.)" / "CONT'D" to a canonical extension, else null. */
export function normalizeExtension(raw: string): CharacterExtension | null {
  const key = raw.trim().replace(/^\(|\)$/g, '').trim().toUpperCase()
    .replace(/’/g, "'");
  return Object.prototype.hasOwnProperty.call(EXTENSION_ALIASES, key)
    ? EXTENSION_ALIASES[key] : null;
}
/** The CONT'D/V.O./O.S. extension on a cue, or null (other parentheticals
 *  like (PRE-LAP) are not one of the three and report null). */
export function getCharacterExtension(cueText: string): CharacterExtension | null {
  const { extension } = splitCharacterName(cueText);
  return extension ? normalizeExtension(extension) : null;
}
/**
 * Set/replace/remove the extension on a cue: setCharacterExtension(
 * 'ANA (V.O.)', 'O.S.') -> 'ANA (O.S.)'; passing null removes any trailing
 * parenthetical extension. The name's own casing is preserved.
 */
export function setCharacterExtension(
  cueText: string, extension: CharacterExtension | string | null,
): string {
  const name = cueText.trim().replace(/\s*\([^)]*\)\s*$/, '').trim();
  if (!name) throw new RangeError('cue text must contain a character name');
  if (extension === null) return name;
  const ext = normalizeExtension(extension);
  if (!ext) throw new RangeError(
    `extension must be CONT'D, V.O. or O.S., got "${extension}"`);
  return `${name} (${ext})`;
}
/**
 * Toggle: same extension present -> removed; a different one -> swapped;
 * none -> added. toggleCharacterExtension('ANA', 'V.O.') -> 'ANA (V.O.)',
 * toggling V.O. again -> 'ANA'.
 */
export function toggleCharacterExtension(
  cueText: string, extension: CharacterExtension | string,
): string {
  const ext = normalizeExtension(extension);
  if (!ext) throw new RangeError(
    `extension must be CONT'D, V.O. or O.S., got "${extension}"`);
  return getCharacterExtension(cueText) === ext
    ? setCharacterExtension(cueText, null)
    : setCharacterExtension(cueText, ext);
}
/** Node-level toggle: returns a new CharacterNode with text + extension
 *  field kept in sync (input node untouched). */
export function toggleExtensionOnNode(
  node: CharacterNode, extension: CharacterExtension | string,
): CharacterNode {
  const text = toggleCharacterExtension(node.text, extension);
  const ext = getCharacterExtension(text);
  const next: CharacterNode = { ...node, text };
  if (ext) next.extension = `(${ext})`; else delete next.extension;
  return next;
}
