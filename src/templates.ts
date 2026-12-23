// P4: script templates — feature / short / TV hour / TV half-hour /
// multicam sitcom / stage play / comic book.
//
// Pure and deterministic: no Date.now(), no randomness. Node ids in an
// instantiated template are caller-prefixed (`${idPrefix}-1`, `-2`, …) so
// the same call always produces the same document skeleton.
//
// Formatting geometry follows pagination.ts: `leftIn` / `rightIn` are
// MARGIN widths in inches measured from the left / right paper edge
// (the same convention as pagination's MARGINS, Courier 12pt = 10ch/in),
// so leftIn + rightIn < page width always, and the printable width of an
// element is (pageWidthIn - leftIn - rightIn) inches.
import type { ElementKind, ScriptNode, TitlePage } from './types.ts';
import { PAGE_SPECS } from './pagination.ts';

export type TemplateId =
  | 'feature' | 'short' | 'tv-hour' | 'tv-half-hour'
  | 'sitcom-multicam' | 'stage' | 'comic';

export type TemplateMedium = 'film' | 'television' | 'stage' | 'comics';

/** Per-element formatting for one template. Only kinds the medium actually
 *  uses are present; absent kinds fall back to the app defaults. */
export interface TemplateElementFormat {
  /** Left margin width, inches from the left paper edge. */
  leftIn: number;
  /** Right margin width, inches from the right paper edge. */
  rightIn: number;
  allCaps?: boolean;
  bold?: boolean;
  italic?: boolean;
  alignment?: 'left' | 'center' | 'right';
  /** 1 = single-spaced (default), 2 = double-spaced (multicam dialogue). */
  lineSpacing?: number;
  /** Human note on how this kind is repurposed in the medium, if at all. */
  note?: string;
}

export interface StructureBeat {
  id: string;
  title: string;
  /** Act / segment label: "Act 1", "Teaser", "Cold Open", "Tag", … */
  act: string;
  synopsis: string;
  /** Approximate script page the beat lands on, when the medium paginates
   *  predictably. Beats are listed in story order; pageTargets are
   *  non-decreasing within a template. */
  pageTarget?: number;
}

/** Factory spec for one starter node; instantiateTemplate turns these into
 *  real ScriptNodes with deterministic ids. */
export interface StarterNodeSpec {
  kind: ElementKind;
  text: string;
}

export interface Range { min: number; max: number; }

export interface ScriptTemplate {
  id: TemplateId;
  name: string;
  description: string;
  medium: TemplateMedium;
  pageSize: 'us-letter' | 'a4';
  targetPages: Range;
  /** Screen/stage runtime in minutes. For comics this is reading time. */
  targetRuntimeMin: Range;
  /** Effective printed lines per page in this format. Double-spaced
   *  multicam dialogue roughly halves the feature figure, which is why a
   *  22-minute sitcom runs ~45 pages. */
  linesPerPage: number;
  elements: Partial<Record<ElementKind, TemplateElementFormat>>;
  structureBeats: StructureBeat[];
  starterNodes: StarterNodeSpec[];
  titlePageDefaults: TitlePage;
}

// --- Shared screenplay geometry (pagination.ts MARGINS, Courier 12pt) ------
const screenplayElements = (): Partial<Record<ElementKind, TemplateElementFormat>> => ({
  sceneHeading: { leftIn: 1.5, rightIn: 1.0, allCaps: true, bold: true },
  action: { leftIn: 1.5, rightIn: 1.0 },
  character: { leftIn: 3.5, rightIn: 1.25, allCaps: true }, // FD defaults (P5)
  parenthetical: { leftIn: 3.0, rightIn: 3.0 },
  dialogue: { leftIn: 2.5, rightIn: 2.5 },
  transition: { leftIn: 1.5, rightIn: 1.4, allCaps: true, alignment: 'right' }, // ends 7.10"
  shot: { leftIn: 1.5, rightIn: 1.0, allCaps: true },
  centered: { leftIn: 1.5, rightIn: 1.0, alignment: 'center' },
  lyric: { leftIn: 2.5, rightIn: 2.5, italic: true },
});

const beat = (
  id: string, title: string, act: string, synopsis: string, pageTarget?: number,
): StructureBeat => ({ id, title, act, synopsis, pageTarget });

const starter = (kind: ElementKind, text: string): StarterNodeSpec => ({ kind, text });

export const TEMPLATES: Record<TemplateId, ScriptTemplate> = {
  feature: {
    id: 'feature',
    name: 'Feature Film',
    description: 'Three-act feature screenplay in standard US format; roughly one page per minute of screen time.',
    medium: 'film',
    pageSize: 'us-letter',
    targetPages: { min: 90, max: 120 },
    targetRuntimeMin: { min: 90, max: 120 },
    linesPerPage: PAGE_SPECS['us-letter'].linesPerPage, // 54
    elements: screenplayElements(),
    structureBeats: [
      beat('opening-image', 'Opening Image', 'Act 1', 'A visual statement of the world and tone before anything changes.', 1),
      beat('inciting-incident', 'Inciting Incident', 'Act 1', 'The event that disrupts the protagonist\u2019s ordinary world and poses the central question.', 12),
      beat('plot-point-1', 'Plot Point 1', 'Act 1', 'The protagonist commits to the journey; Act 2 begins and there is no easy way back.', 25),
      beat('midpoint', 'Midpoint', 'Act 2', 'A reversal or revelation that raises the stakes and turns reaction into action.', 55),
      beat('plot-point-2', 'Plot Point 2', 'Act 2', 'The lowest point: the plan fails, the cost comes due, and the final push becomes inevitable.', 85),
      beat('climax', 'Climax', 'Act 3', 'The protagonist confronts the central conflict with everything learned so far.', 105),
      beat('resolution', 'Resolution', 'Act 3', 'Consequences settle; the new ordinary world is shown, changed by the journey.', 112),
      beat('final-image', 'Final Image', 'Act 3', 'A closing visual that answers or inverts the Opening Image.', 115),
    ],
    starterNodes: [
      starter('transition', 'FADE IN:'),
      starter('sceneHeading', 'INT. LOCATION - DAY'),
      starter('action', 'Describe the place and who is here. Present tense, only what can be seen and heard.'),
      starter('character', 'CHARACTER'),
      starter('dialogue', 'First line of dialogue.'),
    ],
    titlePageDefaults: {
      title: 'UNTITLED FEATURE',
      credit: 'Written by',
      author: 'Author Name',
      contact: 'Contact information',
    },
  },

  short: {
    id: 'short',
    name: 'Short Film',
    description: 'Short screenplay built around a single turn; every scene must earn its place.',
    medium: 'film',
    pageSize: 'us-letter',
    targetPages: { min: 5, max: 15 },
    targetRuntimeMin: { min: 5, max: 15 },
    linesPerPage: PAGE_SPECS['us-letter'].linesPerPage,
    elements: screenplayElements(),
    structureBeats: [
      beat('hook', 'Hook', 'Act 1', 'Open on the image or question that makes the audience stay.', 1),
      beat('setup', 'Setup', 'Act 1', 'Establish character, want, and the rule of this small world — economically.', 2),
      beat('turn', 'The Turn', 'Act 2', 'The complication or revelation the whole short is built around.', 6),
      beat('climax', 'Climax', 'Act 3', 'The choice or confrontation the turn forces.', 10),
      beat('button', 'Button', 'Act 3', 'Final beat or image that reframes what came before; get out fast.', 12),
    ],
    starterNodes: [
      starter('transition', 'FADE IN:'),
      starter('sceneHeading', 'INT. LOCATION - DAY'),
      starter('action', 'One strong image to open on.'),
      starter('character', 'CHARACTER'),
      starter('dialogue', 'First line of dialogue.'),
    ],
    titlePageDefaults: {
      title: 'UNTITLED SHORT',
      credit: 'Written by',
      author: 'Author Name',
      contact: 'Contact information',
    },
  },

  'tv-hour': {
    id: 'tv-hour',
    name: 'TV Hour (Drama)',
    description: 'One-hour television drama: teaser plus four acts shaped around commercial/streaming act breaks.',
    medium: 'television',
    pageSize: 'us-letter',
    targetPages: { min: 50, max: 62 },
    targetRuntimeMin: { min: 42, max: 60 },
    linesPerPage: PAGE_SPECS['us-letter'].linesPerPage,
    elements: screenplayElements(),
    structureBeats: [
      beat('teaser', 'Teaser', 'Teaser', 'Cold open that hooks the episode\u2019s central problem before the titles.', 1),
      beat('act-1', 'Act One', 'Act 1', 'Set up the A/B/C stories and the episode\u2019s stakes; end on a turn.', 6),
      beat('act-2', 'Act Two', 'Act 2', 'Complications multiply; the plan meets resistance.', 18),
      beat('act-3', 'Act Three', 'Act 3', 'Midpoint reversal; relationships and case/story collide.', 30),
      beat('act-4', 'Act Four', 'Act 4', 'Climax and resolution of the episode story.', 42),
      beat('tag', 'Tag', 'Tag', 'Short closing beat: consequence, button, or hook into next week.', 54),
    ],
    starterNodes: [
      starter('section', 'TEASER'),
      starter('transition', 'FADE IN:'),
      starter('sceneHeading', 'INT. LOCATION - DAY'),
      starter('action', 'Open mid-problem. The teaser has to earn the act break.'),
      starter('character', 'CHARACTER'),
      starter('dialogue', 'First line of dialogue.'),
    ],
    titlePageDefaults: {
      title: 'UNTITLED PILOT',
      credit: 'Written by',
      author: 'Author Name',
      contact: 'Contact information',
    },
  },

  'tv-half-hour': {
    id: 'tv-half-hour',
    name: 'TV Half-Hour (Single-Camera)',
    description: 'Single-camera half-hour comedy/drama in feature format: cold open plus three acts.',
    medium: 'television',
    pageSize: 'us-letter',
    targetPages: { min: 28, max: 35 },
    targetRuntimeMin: { min: 22, max: 30 },
    linesPerPage: PAGE_SPECS['us-letter'].linesPerPage,
    elements: screenplayElements(),
    structureBeats: [
      beat('cold-open', 'Cold Open', 'Cold Open', 'A self-contained joke or hook that states the episode\u2019s theme.', 1),
      beat('act-1', 'Act One', 'Act 1', 'The want is stated and the plan is hatched.', 4),
      beat('act-2', 'Act Two', 'Act 2', 'The plan backfires in escalating ways.', 14),
      beat('act-3', 'Act Three', 'Act 3', 'Emotional climax; the want is won, lost, or redefined.', 24),
      beat('tag', 'Tag', 'Tag', 'Final joke or button after the resolution.', 30),
    ],
    starterNodes: [
      starter('section', 'COLD OPEN'),
      starter('transition', 'FADE IN:'),
      starter('sceneHeading', 'INT. LOCATION - DAY'),
      starter('action', 'Open on the joke or the problem — no throat-clearing.'),
      starter('character', 'CHARACTER'),
      starter('dialogue', 'First line of dialogue.'),
    ],
    titlePageDefaults: {
      title: 'UNTITLED HALF-HOUR',
      credit: 'Written by',
      author: 'Author Name',
      contact: 'Contact information',
    },
  },

  'sitcom-multicam': {
    id: 'sitcom-multicam',
    name: 'Sitcom (Multi-Camera)',
    description: 'Multi-camera sitcom format: wider, double-spaced dialogue for table reads and live-audience timing; about two pages per minute.',
    medium: 'television',
    pageSize: 'us-letter',
    targetPages: { min: 40, max: 55 },
    targetRuntimeMin: { min: 20, max: 24 },
    // Dialogue is double-spaced, so a page holds roughly half the lines of
    // a feature page — hence ~45 pages for a 22-minute episode.
    linesPerPage: 30,
    elements: {
      sceneHeading: { leftIn: 1.5, rightIn: 1.0, allCaps: true, bold: true },
      action: { leftIn: 1.5, rightIn: 1.0 },
      character: { leftIn: 3.5, rightIn: 1.25, allCaps: true },
      parenthetical: { leftIn: 3.0, rightIn: 3.0 },
      // Wider block than feature dialogue (2.5/2.5) and double-spaced so
      // actors and the director can annotate between lines at the table read.
      dialogue: {
        leftIn: 1.75, rightIn: 1.75, lineSpacing: 2,
        note: 'Multicam dialogue: wider block, double-spaced.',
      },
      transition: { leftIn: 1.5, rightIn: 1.4, allCaps: true, alignment: 'right' }, // ends 7.10"
      centered: { leftIn: 1.5, rightIn: 1.0, alignment: 'center' },
    },
    structureBeats: [
      beat('cold-open', 'Cold Open', 'Cold Open', 'Standalone joke scene before the titles; sets the episode\u2019s comic premise.', 1),
      beat('act-1', 'Act One', 'Act 1', 'A/B stories launch; the scheme or misunderstanding takes shape.', 6),
      beat('act-2', 'Act Two', 'Act 2', 'Escalation and reversal; stories collide at the act break.', 24),
      beat('tag', 'Tag', 'Tag', 'Short final scene that buttons the episode with one last joke.', 42),
    ],
    starterNodes: [
      starter('section', 'COLD OPEN'),
      starter('transition', 'FADE IN:'),
      starter('sceneHeading', 'INT. LIVING ROOM - DAY'),
      starter('action', 'The standing set. Someone enters with a problem worth 22 minutes.'),
      starter('character', 'CHARACTER'),
      starter('dialogue', 'First joke goes here.'),
    ],
    titlePageDefaults: {
      title: 'UNTITLED SITCOM',
      credit: 'Written by',
      author: 'Author Name',
      contact: 'Contact information',
    },
  },

  stage: {
    id: 'stage',
    name: 'Stage Play',
    description: 'Stage-play manuscript format: centered character cues, full-width dialogue, italic stage directions.',
    medium: 'stage',
    pageSize: 'us-letter',
    targetPages: { min: 80, max: 120 },
    targetRuntimeMin: { min: 90, max: 120 },
    linesPerPage: PAGE_SPECS['us-letter'].linesPerPage,
    elements: {
      // Act/scene headings are centered on the page, not sluglines.
      sceneHeading: {
        leftIn: 1.5, rightIn: 1.0, allCaps: true, bold: true, alignment: 'center',
        note: 'Act/scene heading, centered (e.g. "ACT I, SCENE 1").',
      },
      // Stage directions are set in italics and indented from the dialogue.
      action: {
        leftIn: 2.0, rightIn: 1.5, italic: true,
        note: 'Stage direction, italic.',
      },
      // Character cue centered above the speech.
      character: {
        leftIn: 2.5, rightIn: 2.5, allCaps: true, alignment: 'center',
        note: 'Character cue, centered above the speech.',
      },
      parenthetical: { leftIn: 2.5, rightIn: 2.5, italic: true, alignment: 'center' },
      // Dialogue runs the full text width, unlike the narrow screenplay block.
      dialogue: { leftIn: 1.5, rightIn: 1.0 },
      centered: { leftIn: 1.5, rightIn: 1.0, alignment: 'center', allCaps: true },
      transition: {
        leftIn: 1.5, rightIn: 1.0, allCaps: true, alignment: 'center',
        note: 'Curtain / blackout / lights cues, centered.',
      },
    },
    structureBeats: [
      beat('act-1-opening', 'Act I — Opening', 'Act I', 'Establish place, characters, and the pressure already in the room.', 1),
      beat('act-1-inciting', 'Act I — Inciting Incident', 'Act I', 'The arrival, news, or decision that makes the play happen.', 15),
      beat('act-1-curtain', 'Act I Curtain', 'Act I', 'A revelation or reversal strong enough to bring the audience back after intermission.', 45),
      beat('act-2-complications', 'Act II — Complications', 'Act II', 'Consequences compound; alliances shift and secrets surface.', 60),
      beat('climax', 'Climax', 'Act II', 'The confrontation the whole play has been building toward.', 95),
      beat('resolution', 'Resolution / Curtain', 'Act II', 'Final image or line; what has changed is left standing on stage.', 105),
    ],
    starterNodes: [
      starter('centered', 'ACT I'),
      starter('sceneHeading', 'SCENE 1'),
      starter('action', 'Lights up. Describe the set and who is discovered on stage.'),
      starter('character', 'CHARACTER'),
      starter('dialogue', 'First line of the play.'),
    ],
    titlePageDefaults: {
      title: 'UNTITLED PLAY',
      credit: 'by',
      author: 'Author Name',
      contact: 'Contact information',
    },
  },

  comic: {
    id: 'comic',
    name: 'Comic Book Script',
    description: 'Comic script mapped onto screenplay kinds: page headings, panel headings, panel descriptions, balloon dialogue, captions/SFX.',
    medium: 'comics',
    pageSize: 'us-letter',
    // One script page ≈ one printed comic page; a standard issue is 20–24.
    targetPages: { min: 20, max: 24 },
    // Reading time for one issue, not screen runtime.
    targetRuntimeMin: { min: 15, max: 25 },
    linesPerPage: PAGE_SPECS['us-letter'].linesPerPage,
    elements: {
      sceneHeading: {
        leftIn: 1.5, rightIn: 1.0, allCaps: true, bold: true,
        note: 'Comic PAGE heading (e.g. "PAGE ONE (5 PANELS)").',
      },
      shot: {
        leftIn: 1.5, rightIn: 1.0, allCaps: true, bold: true,
        note: 'PANEL heading (e.g. "PANEL 1 — WIDE SHOT").',
      },
      action: {
        leftIn: 1.5, rightIn: 1.0,
        note: 'Panel description for the artist: one frozen moment per panel.',
      },
      character: { leftIn: 2.5, rightIn: 1.0, allCaps: true, bold: true },
      parenthetical: { leftIn: 2.5, rightIn: 2.0, italic: true },
      dialogue: {
        leftIn: 2.0, rightIn: 2.0,
        note: 'Balloon text; keep balloons short enough to letter.',
      },
      centered: {
        leftIn: 1.5, rightIn: 1.0, alignment: 'center', allCaps: true, bold: true,
        note: 'Caption boxes and sound effects (SFX).',
      },
      transition: { leftIn: 1.5, rightIn: 1.4, allCaps: true, alignment: 'right' }, // ends 7.10"
    },
    structureBeats: [
      beat('cover-hook', 'Page One Hook', 'Issue', 'Open on the strongest image of the issue; promise the story in one page.', 1),
      beat('setup', 'Setup', 'Issue', 'Establish characters, place, and the problem of this issue.', 3),
      beat('inciting', 'Inciting Incident', 'Issue', 'The event that forces the protagonist to act.', 6),
      beat('midpoint-twist', 'Midpoint Twist', 'Issue', 'Revelation or reversal that reframes the conflict.', 12),
      beat('climax', 'Climax', 'Issue', 'The confrontation, drawn as the issue\u2019s biggest visual sequence.', 19),
      beat('cliffhanger', 'Resolution / Cliffhanger', 'Issue', 'Close this issue\u2019s question and open the next one.', 22),
    ],
    starterNodes: [
      starter('sceneHeading', 'PAGE ONE (5 PANELS)'),
      starter('shot', 'PANEL 1'),
      starter('action', 'Describe the single frozen moment the artist should draw.'),
      starter('centered', 'CAPTION: It started like any other day.'),
      starter('character', 'CHARACTER'),
      starter('dialogue', 'Balloon text goes here.'),
    ],
    titlePageDefaults: {
      title: 'UNTITLED COMIC',
      credit: 'Written by',
      author: 'Author Name',
      contact: 'Contact information',
    },
  },
};

/** Canonical template order for pickers/menus. */
export const TEMPLATE_IDS: TemplateId[] = [
  'feature', 'short', 'tv-hour', 'tv-half-hour', 'sitcom-multicam', 'stage', 'comic',
];

/** All templates in canonical order. Treat the returned objects as
 *  read-only — use instantiateTemplate() for an editable copy of the
 *  starter content. */
export function listTemplates(): ScriptTemplate[] {
  return TEMPLATE_IDS.map(id => TEMPLATES[id]);
}

/** Look up a template by id. Throws RangeError for an unknown id (runtime
 *  callers are not protected by the TemplateId type). */
export function getTemplate(id: TemplateId): ScriptTemplate {
  const template = Object.prototype.hasOwnProperty.call(TEMPLATES, id)
    ? (TEMPLATES as Record<string, ScriptTemplate>)[id] : undefined;
  if (!template)
    throw new RangeError(
      `unknown template id "${id}"; expected one of: ${TEMPLATE_IDS.join(', ')}`);
  return template;
}

export interface InstantiateTemplateOptions {
  title?: string;
  author?: string;
  /** Prefix for deterministic node ids: `${idPrefix}-1`, `-2`, …
   *  Default: the template id (e.g. "feature-1"). */
  idPrefix?: string;
}

export interface InstantiatedTemplate {
  template: ScriptTemplate;
  titlePage: TitlePage;
  nodes: ScriptNode[];
  beats: StructureBeat[];
}

/** Build one starter node. Section nodes get depth 1; dualDialogue (not
 *  used by any shipped starter) degrades to two empty sides carrying the
 *  spec text on the left, so the result is always a valid ScriptNode. */
function starterToNode(spec: StarterNodeSpec, id: string): ScriptNode {
  if (spec.kind === 'section') return { id, kind: 'section', text: spec.text, depth: 1 };
  if (spec.kind === 'dualDialogue')
    return {
      id, kind: 'dualDialogue', text: spec.text,
      left: { character: '', dialogue: spec.text },
      right: { character: '', dialogue: '' },
    };
  return { id, kind: spec.kind, text: spec.text } as ScriptNode;
}

/**
 * Instantiate a template into editable starter content. Pure and
 * deterministic: identical inputs produce identical output, and the
 * returned titlePage / nodes / beats are fresh copies — mutating them
 * never mutates the shared TEMPLATES definitions.
 */
export function instantiateTemplate(
  id: TemplateId, opts: InstantiateTemplateOptions = {},
): InstantiatedTemplate {
  const template = getTemplate(id);
  const idPrefix = opts.idPrefix ?? template.id;
  const titlePage: TitlePage = { ...template.titlePageDefaults };
  if (opts.title !== undefined) titlePage.title = opts.title;
  if (opts.author !== undefined) titlePage.author = opts.author;
  return {
    template,
    titlePage,
    nodes: template.starterNodes.map(
      (spec, i) => starterToNode(spec, `${idPrefix}-${i + 1}`)),
    beats: template.structureBeats.map(b => ({ ...b })),
  };
}
