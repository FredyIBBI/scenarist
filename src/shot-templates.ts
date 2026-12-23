// Shot coverage templates (v1.8.0): preset packages a director applies to
// a scene in one click, plus user templates captured from existing shots.
// Pure + deterministic: applyShotTemplate() returns Shot records (status
// 'planned', estimated minutes, setup groups, prev/next chain), storyboard
// card specs (code left as the '{{code}}' placeholder for the board to
// assign via nextCardCode) and the arrow chain pairs between consecutive
// cards. Descriptions name their subjects, so coverage.ts can score the
// result (master / singles / reaction / inserts) without extra wiring.
import type { CameraMove, Shot, ShotSize } from './types.ts';

export type ShotTemplateId =
  | 'dialogue-coverage' | 'action-sequence' | 'establishing'
  | 'insert-set' | 'interview' | 'music-video';

export interface TemplateShotSpec {
  key: string;
  size: ShotSize;
  movement: CameraMove;
  lens: string;
  /** May contain {{character}}, {{character2}}, {{subject}}, {{location}},
   *  {{prop}} placeholders, substituted from the scene info. */
  description: string;
  estSetupMin: number;
  estShootMin: number;
  setupGroup?: string;
}
export interface ShotTemplate {
  id: string;
  labelEn: string;
  labelRo: string;
  descriptionEn?: string;
  descriptionRo?: string;
  /** Static specs (user templates + simple presets). Presets whose shot
   *  list depends on the cast (dialogue coverage, inserts) build theirs
   *  in applyShotTemplate; their `shots` here is the 2-character default. */
  shots: TemplateShotSpec[];
}

export interface TemplateSceneInfo {
  sceneId: string;
  sceneNumber?: string;          // default '1'
  slugline?: string;
  location?: string;
  characters?: string[];         // speaking cast, billing order
  props?: string[];
  subject?: string;              // action/music-video subject
}
export interface BoardCardSpec {
  /** Always the '{{code}}' placeholder: the board assigns C1, C2, … */
  code: string;
  shotId: string;
  sceneId: string;
  description: string;
  size: ShotSize;
  movement: CameraMove;
  lens: string;
  x: number; y: number;
}
export interface BoardArrowSpec {
  fromIndex: number; toIndex: number;
  fromShotId: string; toShotId: string;
  label: string; style: 'solid' | 'dashed';
}
export interface AppliedTemplate {
  templateId: string;
  shots: Shot[];
  cards: BoardCardSpec[];
  arrows: BoardArrowSpec[];
}

const spec = (key: string, size: ShotSize, movement: CameraMove, lens: string,
              description: string, estSetupMin: number, estShootMin: number,
              setupGroup?: string): TemplateShotSpec =>
  ({ key, size, movement, lens, description, estSetupMin, estShootMin, setupGroup });

const A = '{{character}}', B = '{{character2}}', LOC = '{{location}}',
      SUBJ = '{{subject}}', PROP = '{{prop}}';

// Dialogue coverage is cast-dependent; this builder is the single source
// for both the preset's default specs and applyShotTemplate().
function dialogueSpecs(characters: string[]): TemplateShotSpec[] {
  const names = characters.length ? characters : [A, B];
  const [a, b] = [names[0], names[1]];
  const out: TemplateShotSpec[] = [
    spec('master', 'WS', 'static', '24mm',
      `Master wide — ${names.join(' and ')} in ${LOC}: full geography, all blocking in frame`,
      15, 10, 'master'),
  ];
  if (b) out.push(
    spec('ots-a', 'OTS', 'static', '50mm',
      `OTS over ${a} onto ${b} — ${b} speaking, eyeline held`, 10, 8, 'ots'),
    spec('ots-b', 'OTS', 'static', '50mm',
      `OTS over ${b} onto ${a} — ${a} speaking, eyeline held`, 10, 8, 'ots'),
  );
  for (const name of names)
    out.push(spec(`single-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      'MCU', 'static', '50mm',
      `MCU single on ${name} — clean eyeline, hold through the lines for reaction cutaways`,
      8, 8, 'singles'));
  out.push(spec('reaction', 'CU', 'static', '85mm',
    `CU reaction — ${b ?? a} listening, silent, while the other speaks`,
    5, 5, 'singles'));
  return out;
}
function insertSpecs(props: string[]): TemplateShotSpec[] {
  const list = props.length ? props : ['hands', 'the key prop', 'a telling detail'];
  return [
    ...list.map((p, i) => spec(`insert-${i + 1}`, 'INSERT', 'static', '85mm',
      `Insert close-up of ${p} — the moment it matters, hands in frame`,
      5, 4, 'inserts')),
    spec('ecu-detail', 'ECU', 'static', '100mm macro',
      `ECU detail — texture of ${list[0]}, rack focus to ${A}`, 6, 4, 'inserts'),
    spec('hands-wide', 'MS', 'handheld', '35mm',
      `MS on ${A}'s hands at work in ${LOC} — action context for the inserts`,
      5, 5, 'inserts'),
  ];
}

export const SHOT_TEMPLATES: ShotTemplate[] = [
  { id: 'dialogue-coverage', labelEn: 'Dialogue coverage',
    labelRo: 'Acoperire de dialog',
    descriptionEn: 'Master + OTS pair + a single per speaker + reaction.',
    descriptionRo: 'Master + pereche OTS + câte un single pentru fiecare vorbitor + reacție.',
    shots: dialogueSpecs([]) },
  { id: 'action-sequence', labelEn: 'Action sequence',
    labelRo: 'Secvență de acțiune',
    descriptionEn: 'Establishing wide, tracking, handheld close work, insert, POV, reaction, resolution wide.',
    descriptionRo: 'Plan larg de stabilire, tracking, handheld de aproape, insert, POV, reacție, plan larg final.',
    shots: [
      spec('establishing', 'WS', 'static', '18mm',
        `Establishing wide of ${LOC} — geography before the action, ${SUBJ} enters frame`, 12, 6, 'wide'),
      spec('tracking', 'MS', 'tracking', '35mm',
        `Tracking MS with ${SUBJ} through ${LOC} — keep pace, obstacles in foreground`, 15, 10, 'move'),
      spec('handheld-cu', 'CU', 'handheld', '50mm',
        `Handheld CU on ${SUBJ} — effort and breath, no clean frame`, 5, 8, 'close'),
      spec('insert', 'INSERT', 'static', '85mm',
        `Insert close-up of ${PROP} — the action turns on it`, 5, 4, 'close'),
      spec('pov', 'POV', 'handheld', '24mm',
        `POV — what ${SUBJ} sees at the worst moment`, 8, 6, 'move'),
      spec('reaction', 'CU', 'static', '85mm',
        `CU reaction — ${B} watching, listening, decides`, 5, 5, 'close'),
      spec('resolution', 'WS', 'crane', '24mm',
        `Resolution wide of ${LOC} — crane up as ${SUBJ} leaves the space changed`, 20, 8, 'wide'),
    ] },
  { id: 'establishing', labelEn: 'Establishing package',
    labelRo: 'Pachet de stabilire a locului',
    descriptionEn: 'Aerial, wide, approach, detail insert, arrival POV.',
    descriptionRo: 'Aerian, plan larg, apropiere, insert de detaliu, POV la sosire.',
    shots: [
      spec('aerial', 'AERIAL', 'tracking', '24mm',
        `Aerial establishing of ${LOC} — approach line, time of day readable`, 20, 8, 'wide'),
      spec('wide', 'WS', 'static', '18mm',
        `Establishing wide of ${LOC} — full geography before anyone speaks`, 10, 5, 'wide'),
      spec('approach', 'MS', 'steadicam', '35mm',
        `Steadicam approach with ${A} into ${LOC} — threshold crossed in one move`, 12, 8, 'move'),
      spec('detail', 'INSERT', 'static', '85mm',
        `Insert close-up of ${PROP} — the place in one object`, 5, 4, 'close'),
      spec('arrival-pov', 'POV', 'static', '24mm',
        `POV arrival — ${LOC} as ${A} first sees it`, 6, 4, 'move'),
    ] },
  { id: 'insert-set', labelEn: 'Insert set', labelRo: 'Set de inserturi',
    descriptionEn: 'One insert per tagged prop, an ECU texture shot, hands context.',
    descriptionRo: 'Câte un insert pentru fiecare recuzită, un ECU de textură, context cu mâini.',
    shots: insertSpecs([]) },
  { id: 'interview', labelEn: 'Interview', labelRo: 'Interviu',
    descriptionEn: 'Two-shot master, OTS, subject single, interviewer reaction, hands insert, closing wide.',
    descriptionRo: 'Master cu două personaje, OTS, single pe subiect, reacția intervievatorului, insert cu mâini, plan larg final.',
    shots: [
      spec('master', 'MS', 'static', '35mm',
        `Master two shot — ${A} and ${B} in ${LOC}, both eyelines readable`, 15, 10, 'master'),
      spec('ots', 'OTS', 'static', '50mm',
        `OTS over ${B} onto ${A} — ${A} answering`, 10, 10, 'ots'),
      spec('single', 'MCU', 'static', '50mm',
        `MCU single on ${A} — clean background, hold through the answers`, 8, 10, 'singles'),
      spec('reaction', 'CU', 'static', '85mm',
        `CU reaction — ${B} listening, nods kept for the edit`, 5, 6, 'singles'),
      spec('insert', 'INSERT', 'static', '85mm',
        `Insert close-up of ${PROP} — hands, notes, the object under discussion`, 5, 4, 'inserts'),
      spec('closing', 'WS', 'dolly', '24mm',
        `Closing wide of ${LOC} — slow dolly out from ${A} and ${B}`, 12, 6, 'master'),
    ] },
  { id: 'music-video', labelEn: 'Music video', labelRo: 'Videoclip muzical',
    descriptionEn: 'Performance wide, steadicam orbit, ECU detail, whip pan, crane, insert, aerial finale.',
    descriptionRo: 'Plan larg de performance, orbită steadicam, detaliu ECU, whip pan, macara, insert, final aerian.',
    shots: [
      spec('performance', 'WS', 'static', '18mm',
        `Performance wide — ${SUBJ} full figure in ${LOC}, choreography readable`, 15, 10, 'wide'),
      spec('orbit', 'MS', 'steadicam', '35mm',
        `Steadicam orbit around ${SUBJ} — verse energy, background parallax`, 12, 10, 'move'),
      spec('ecu', 'ECU', 'handheld', '85mm',
        `ECU on ${SUBJ} — eyes/mouth on the hook line`, 5, 6, 'close'),
      spec('whip', 'MS', 'pan', '35mm',
        `Whip pan from ${SUBJ} to ${B} on the beat — match the cut to the snare`, 8, 6, 'move'),
      spec('crane', 'WS', 'crane', '24mm',
        `Crane rise over ${LOC} — chorus lift, ${SUBJ} centred below`, 20, 8, 'wide'),
      spec('insert', 'INSERT', 'static', '85mm',
        `Insert close-up of ${PROP} — instrument/hands detail for the bridge`, 5, 4, 'close'),
      spec('finale', 'AERIAL', 'tracking', '24mm',
        `Aerial finale over ${LOC} — pull away from ${SUBJ} on the last chorus`, 20, 8, 'wide'),
    ] },
];
export const SHOT_TEMPLATE_IDS = SHOT_TEMPLATES.map(t => t.id);
export const getShotTemplate = (id: string): ShotTemplate | undefined =>
  SHOT_TEMPLATES.find(t => t.id === id);

const letterSuffix = (i: number): string => {
  let s = '', n = (Number.isFinite(i) ? Math.max(0, Math.floor(i)) : 0) + 1;
  while (n > 0) { n--; s = String.fromCharCode(65 + n % 26) + s; n = Math.floor(n / 26); }
  return s;
};

/**
 * Apply a preset (by id) or a user template to a scene. Shot numbers run
 * sceneNumber + letter from opts.startIndex (pass the existing shot count
 * to append after a scene's current list). Ids are deterministic
 * (`tpl-<template>-<sceneId>-<n>`, overridable via opts.idPrefix).
 */
export function applyShotTemplate(
  template: ShotTemplateId | string | ShotTemplate,
  scene: TemplateSceneInfo,
  opts: { startIndex?: number; idPrefix?: string } = {},
): AppliedTemplate {
  const tpl = typeof template === 'string' ? getShotTemplate(template) : template;
  if (!tpl) throw new RangeError(`unknown shot template: ${String(template)}`);
  const check = validateShotTemplate(tpl);
  if (!check.ok)
    throw new TypeError(`invalid shot template "${tpl.id}": ${check.errors.join('; ')}`);
  const characters = (scene.characters ?? []).map(c => c.trim()).filter(Boolean);
  const specs = tpl.id === 'dialogue-coverage' && typeof template === 'string'
    ? dialogueSpecs(characters)
    : tpl.id === 'insert-set' && typeof template === 'string'
      ? insertSpecs(scene.props ?? [])
      : tpl.shots;
  const values: Record<string, string> = {
    character: characters[0] ?? 'CHARACTER',
    character2: characters[1] ?? characters[0] ?? 'CHARACTER 2',
    subject: scene.subject ?? characters[0] ?? 'SUBJECT',
    location: scene.location ?? scene.slugline ?? 'the location',
    prop: scene.props?.[0] ?? 'the key prop',
  };
  const fill = (text: string) => text.replace(
    /\{\{(character2|character|subject|location|prop)\}\}/g,
    (_, name: string) => values[name]);
  const sceneNumber = scene.sceneNumber ?? '1';
  const start = typeof opts.startIndex === 'number'
      && Number.isFinite(opts.startIndex)
    ? Math.min(100000, Math.max(0, Math.trunc(opts.startIndex))) : 0;
  const prefix = opts.idPrefix ?? `tpl-${tpl.id}-${scene.sceneId}`;

  const shots: Shot[] = specs.map((sp, i) => ({
    id: `${prefix}-${i + 1}`,
    sceneId: scene.sceneId,
    number: `${sceneNumber}${letterSuffix(start + i)}`,
    description: fill(sp.description),
    size: sp.size, movement: sp.movement, lens: sp.lens,
    status: 'planned',
    estSetupMin: sp.estSetupMin, estShootMin: sp.estShootMin,
    ...(sp.setupGroup ? { setupGroup: sp.setupGroup } : {}),
  }));
  shots.forEach((shot, i) => {
    if (i > 0) shot.prevShotId = shots[i - 1].id;
    if (i + 1 < shots.length) shot.nextShotId = shots[i + 1].id;
  });
  const cards: BoardCardSpec[] = shots.map((shot, i) => ({
    code: '{{code}}', shotId: shot.id, sceneId: scene.sceneId,
    description: shot.description, size: shot.size,
    movement: shot.movement, lens: shot.lens ?? '',
    x: 40 + (i % 4) * 312, y: 40 + Math.floor(i / 4) * 274,
  }));
  const arrows: BoardArrowSpec[] = shots.slice(1).map((shot, i) => ({
    fromIndex: i, toIndex: i + 1,
    fromShotId: shots[i].id, toShotId: shot.id,
    label: '', style: 'solid' as const,
  }));
  return { templateId: tpl.id, shots, cards, arrows };
}

// --- User templates --------------------------------------------------------------
const SIZES: ShotSize[] = ['WS', 'MS', 'MCU', 'CU', 'ECU', 'OTS', 'POV', 'INSERT', 'AERIAL'];
const MOVES: CameraMove[] =
  ['static', 'dolly', 'handheld', 'steadicam', 'pan', 'tilt', 'crane', 'tracking'];

/** Capture a reusable template from existing shots (ids/scene stripped;
 *  descriptions kept verbatim — edit in {{placeholders}} before saving). */
export function templateFromShots(
  shots: Shot[],
  meta: { id: string; labelEn: string; labelRo: string;
          descriptionEn?: string; descriptionRo?: string },
): ShotTemplate {
  if (!shots.length) throw new RangeError('templateFromShots needs at least one shot');
  const template: ShotTemplate = {
    ...meta,
    shots: shots.map((shot, i) => ({
      key: `shot-${i + 1}`, size: shot.size, movement: shot.movement,
      lens: shot.lens ?? '', description: shot.description,
      estSetupMin: shot.estSetupMin ?? 10, estShootMin: shot.estShootMin ?? 8,
      ...(shot.setupGroup ? { setupGroup: shot.setupGroup } : {}),
    })),
  };
  const check = validateShotTemplate(template);
  if (!check.ok) throw new TypeError(`invalid template: ${check.errors.join('; ')}`);
  return template;
}

export interface ShotTemplateValidation {
  ok: boolean; errors: string[]; template?: ShotTemplate;
}
/** Validate (and normalize) an unknown value as a ShotTemplate. Never throws. */
export function validateShotTemplate(raw: unknown): ShotTemplateValidation {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return { ok: false, errors: ['template must be an object'] };
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' ? r.id.trim() : '';
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id))
    errors.push('id must be a lowercase slug (a-z, 0-9, -)');
  const labelEn = typeof r.labelEn === 'string' ? r.labelEn.trim() : '';
  const labelRo = typeof r.labelRo === 'string' ? r.labelRo.trim() : '';
  if (!labelEn) errors.push('labelEn must be a non-empty string');
  if (!labelRo) errors.push('labelRo must be a non-empty string');

  const shots: TemplateShotSpec[] = [];
  if (!Array.isArray(r.shots) || r.shots.length === 0)
    errors.push('shots must be a non-empty array');
  else if (r.shots.length > 60) errors.push('shots must have at most 60 entries');
  else r.shots.forEach((entry, i) => {
    if (!entry || typeof entry !== 'object') {
      errors.push(`shots[${i}] must be an object`); return;
    }
    const e = entry as Record<string, unknown>;
    if (!SIZES.includes(e.size as ShotSize))
      errors.push(`shots[${i}].size "${String(e.size)}" is not a ShotSize`);
    if (!MOVES.includes(e.movement as CameraMove))
      errors.push(`shots[${i}].movement "${String(e.movement)}" is not a CameraMove`);
    if (typeof e.description !== 'string' || !e.description.trim())
      errors.push(`shots[${i}].description must be a non-empty string`);
    for (const field of ['estSetupMin', 'estShootMin'] as const) {
      const v = e[field];
      if (v !== undefined && !(typeof v === 'number' && Number.isFinite(v) && v >= 0))
        errors.push(`shots[${i}].${field} must be a non-negative number`);
    }
    shots.push({
      key: typeof e.key === 'string' && e.key.trim() ? e.key.trim() : `shot-${i + 1}`,
      size: e.size as ShotSize, movement: e.movement as CameraMove,
      lens: typeof e.lens === 'string' ? e.lens : '',
      description: typeof e.description === 'string' ? e.description : '',
      estSetupMin: typeof e.estSetupMin === 'number' ? e.estSetupMin : 10,
      estShootMin: typeof e.estShootMin === 'number' ? e.estShootMin : 8,
      ...(typeof e.setupGroup === 'string' && e.setupGroup.trim()
        ? { setupGroup: e.setupGroup.trim() } : {}),
    });
  });
  if (errors.length) return { ok: false, errors };
  return { ok: true, errors, template: {
    id, labelEn, labelRo,
    ...(typeof r.descriptionEn === 'string' ? { descriptionEn: r.descriptionEn } : {}),
    ...(typeof r.descriptionRo === 'string' ? { descriptionRo: r.descriptionRo } : {}),
    shots,
  } };
}
export const serializeShotTemplate = (template: ShotTemplate): string =>
  JSON.stringify(template, null, 2);
/** Parse a serialized user template; throws TypeError on invalid input. */
export function parseShotTemplate(json: string | unknown): ShotTemplate {
  let raw: unknown = json;
  if (typeof json === 'string') {
    try { raw = JSON.parse(json); }
    catch { throw new TypeError('template is not valid JSON'); }
  }
  const check = validateShotTemplate(raw);
  if (!check.ok || !check.template)
    throw new TypeError(`invalid shot template: ${check.errors.join('; ')}`);
  return check.template;
}
