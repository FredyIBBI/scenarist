// Example project (v1.8.0): a complete, deterministic demo short film —
// "The Last Tram" — so a new user (and the desktop shell) can open one
// project and see script, beats, shots, storyboard, breakdown, schedule
// and budget already wired together. English script with Romanian names
// and diacritics (ȘTEFAN, STAȚIA…), 7 scenes, 2 shooting days.
//
// Coverage is deliberately near-complete but not perfect: scene 4 has no
// reaction shot, so the coverage planner shows exactly one honest gap to
// fix. validateExampleProject() checks every cross-reference.
import type {
  Beat, BreakdownTag, CharacterProfile, LocationProfile, Project,
  SceneMetadata, ScriptNode, Shot,
} from './types.ts';
import { scenesOf } from './breakdown.ts';
import { analyzeCoverage } from './coverage.ts';
import { applyShotTemplate } from './shot-templates.ts';
import { buildStrips, type Schedule } from './scheduling.ts';
import type { Budget, BudgetItem } from './budget.ts';
import type { BoardsState, StoryboardBoard } from './storyboard-board.ts';

export interface ExampleProject {
  project: Project;
  schedule: Schedule;
  budget: Budget;
  /** Flat view of every budget item (same objects as in budget.accounts). */
  budgetItems: BudgetItem[];
  board: StoryboardBoard;
  boards: BoardsState;
}

type Block = [ScriptNode['kind'], string];
interface SceneSpec {
  slugline: string; synopsis: string; color: string;
  blocks: Block[];
  tags: { category: BreakdownTag['category']; label: string; quantity?: number }[];
  /** Extra insert shots for tagged props (coverage insert check). */
  inserts: string[];
  /** Drop the template reaction shot (scene 4's deliberate gap). */
  omitReaction?: boolean;
}

const SCENES: SceneSpec[] = [
  { slugline: 'EXT. STAȚIA DE TRAMVAI - DUSK', color: '#f07818',
    synopsis: 'Ana waits; Ștefan arrives late and drops a brass key.',
    blocks: [
      ['action', 'Rain on the shelter roof. ANA (24), red scarf, watches the empty tracks. A tram bell, far away.'],
      ['action', 'ȘTEFAN (26) runs in, soaked. Something small and bright falls from his pocket: a brass key.'],
      ['character', 'ȘTEFAN'], ['dialogue', 'You waited.'],
      ['character', 'ANA'], ['dialogue', 'The tram didn\'t. Neither should I have.'],
      ['action', 'Ana picks up the brass key. Ștefan does not ask for it back.'],
    ],
    tags: [
      { category: 'props', label: 'brass key' },
      { category: 'wardrobe', label: 'red scarf' },
      { category: 'vehicles', label: 'tram' },
    ], inserts: ['brass key'] },
  { slugline: 'INT. TRAM - NIGHT', color: '#60a5fa',
    synopsis: 'On the last tram, Ștefan admits the letter was never sent.',
    blocks: [
      ['action', 'Empty seats, wet windows. The city slides past in streaks of light.'],
      ['character', 'ANA'], ['dialogue', 'Whose key is it?'],
      ['character', 'ȘTEFAN'], ['parenthetical', '(beat)'],
      ['dialogue', 'My father\'s locker at the depot. Everything he left is in it. Including a letter.'],
      ['action', 'From his coat, Ștefan takes a sealed letter, soft with age.'],
      ['character', 'ANA'], ['dialogue', 'You never sent it.'],
      ['character', 'ȘTEFAN'], ['dialogue', 'Nu am avut curaj. I still don\'t.'],
    ],
    tags: [
      { category: 'props', label: 'letter' },
      { category: 'vehicles', label: 'tram' },
      { category: 'setDressing', label: 'wet windows' },
    ], inserts: ['letter'] },
  { slugline: 'INT. ANA\'S APARTMENT - NIGHT', color: '#a855f7',
    synopsis: 'Ana reads the letter while her mother calls.',
    blocks: [
      ['action', 'A small kitchen, one lamp. The letter lies open beside a cooling cup of tea.'],
      ['character', 'MAMA (V.O.)'],
      ['dialogue', 'Ana? You sound like you\'ve been crying.'],
      ['character', 'ANA'], ['dialogue', 'I\'m reading someone else\'s goodbye, mamă.'],
      ['action', 'She folds the letter exactly along its old creases. A decision.'],
    ],
    tags: [
      { category: 'props', label: 'letter' },
      { category: 'props', label: 'cup of tea' },
      { category: 'setDressing', label: 'kitchen lamp' },
    ], inserts: ['letter', 'cup of tea'] },
  { slugline: 'EXT. OLD TOWN STREET - NIGHT', color: '#22c55e',
    synopsis: 'Walking home, they agree to open the locker at dawn.',
    blocks: [
      ['action', 'Cobblestones, closed cafés. Ana and Ștefan walk without touching.'],
      ['character', 'ȘTEFAN'], ['dialogue', 'The depot opens at five.'],
      ['character', 'ANA'],
      ['dialogue', 'Then we\'ll be there at five. Both of us.'],
      ['action', 'Ștefan stops. From his wallet he takes an old tram ticket and gives it to her, like a promise.'],
    ],
    tags: [
      { category: 'props', label: 'tram ticket' },
      { category: 'setDressing', label: 'closed cafés' },
    ], inserts: ['tram ticket'], omitReaction: true },
  { slugline: 'INT. CAFÉ - DAY', color: '#eab308',
    synopsis: 'Morning coffee; Ana returns the ticket, keeps the promise.',
    blocks: [
      ['action', 'First light through steamed glass. The tram ticket sits between two coffees.'],
      ['character', 'ANA'], ['dialogue', 'I almost didn\'t come.'],
      ['character', 'ȘTEFAN'], ['dialogue', 'But you did. That\'s the whole story, isn\'t it?'],
      ['action', 'Ana slides the tram ticket back to him. The brass key stays in her palm.'],
    ],
    tags: [
      { category: 'props', label: 'tram ticket' },
      { category: 'props', label: 'brass key' },
      { category: 'setDressing', label: 'steamed glass' },
    ], inserts: ['tram ticket', 'brass key'] },
  { slugline: 'EXT. TRAM DEPOT - DAY', color: '#f87171',
    synopsis: 'The locker opens: a uniform, a photograph, nothing to fear.',
    blocks: [
      ['action', 'Rows of sleeping trams. A wall of lockers, paint peeling.'],
      ['action', 'Ana turns the brass key. The locker door swings open on a folded uniform and a photograph.'],
      ['character', 'ȘTEFAN'], ['parenthetical', '(whispering)'],
      ['dialogue', 'That\'s it. That\'s all it ever was.'],
      ['character', 'ANA'], ['dialogue', 'Then carry it lighter.'],
    ],
    tags: [
      { category: 'props', label: 'brass key' },
      { category: 'wardrobe', label: 'folded uniform' },
      { category: 'vehicles', label: 'tram' },
    ], inserts: ['brass key'] },
  { slugline: 'EXT. STAȚIA DE TRAMVAI - DAWN', color: '#f07818',
    synopsis: 'Ana boards the first tram; Ștefan stays, finally still.',
    blocks: [
      ['action', 'The same shelter, washed clean. First tram of the day rounds the corner, bell ringing.'],
      ['character', 'ANA'], ['dialogue', 'Same time tomorrow?'],
      ['action', 'She boards. Through the window, Ștefan raises a hand — and, for once, does not run.'],
      ['transition', 'FADE OUT.'],
      ['centered', 'THE END'],
    ],
    tags: [
      { category: 'vehicles', label: 'tram' },
      { category: 'wardrobe', label: 'red scarf' },
    ], inserts: [] },
];

const BEATS: [string, string][] = [
  ['Opening image', 'Ana waits in the rain; a brass key falls.'],
  ['Inciting incident', 'The unsent letter is revealed on the last tram.'],
  ['Decision', 'Ana reads the letter and chooses to help.'],
  ['Promise', 'A tram ticket changes hands; dawn rendezvous set.'],
  ['Test', 'Morning doubt in the café — she came anyway.'],
  ['Climax', 'The locker opens; the past is smaller than feared.'],
  ['Final image', 'First tram, clean light; Ștefan does not run.'],
];

function buildNodes(): ScriptNode[] {
  const nodes: ScriptNode[] = [];
  SCENES.forEach((scene, si) => {
    nodes.push({ id: `ex-scene-${si + 1}`, kind: 'sceneHeading',
      text: scene.slugline, sceneNumber: String(si + 1) });
    scene.blocks.forEach(([kind, text], bi) => {
      const id = `ex-n${si + 1}-${bi + 1}`;
      if (kind === 'character') {
        const m = text.match(/^(.*?)\s*(\([^)]*\))$/);
        nodes.push({ id, kind, text, ...(m ? { extension: m[2] } : {}) });
      } else nodes.push({ id, kind, text } as ScriptNode);
    });
  });
  return nodes;
}

function buildShots(nodes: ScriptNode[]): Shot[] {
  const shots: Shot[] = [];
  for (const slice of scenesOf(nodes)) {
    const spec = SCENES[Number(slice.number) - 1];
    const applied = applyShotTemplate('dialogue-coverage', {
      sceneId: slice.sceneId, sceneNumber: slice.number,
      slugline: slice.slugline, location: slice.location,
      characters: slice.characters, props: spec.inserts,
    }, { idPrefix: `ex-shot-${slice.number}` });
    let sceneShots = applied.shots;
    if (spec.omitReaction)
      sceneShots = sceneShots.filter(sh => !/reaction/i.test(sh.description));
    for (const prop of spec.inserts)
      sceneShots.push({
        id: `ex-shot-${slice.number}-insert-${prop.replace(/[^a-z]+/g, '-')}`,
        sceneId: slice.sceneId, number: '', size: 'INSERT', movement: 'static',
        lens: '85mm', status: 'planned', setupGroup: 'inserts',
        estSetupMin: 5, estShootMin: 4,
        description: `Insert close-up of ${prop} — hands in frame, the beat lands`,
      });
    // Renumber + relink prev/next after any filtering/appends.
    sceneShots.forEach((shot, i) => {
      shot.number = `${slice.number}${String.fromCharCode(65 + i)}`;
      if (i > 0) shot.prevShotId = sceneShots[i - 1].id; else delete shot.prevShotId;
      if (i + 1 < sceneShots.length) shot.nextShotId = sceneShots[i + 1].id;
      else delete shot.nextShotId;
    });
    shots.push(...sceneShots);
  }
  // A few advanced-field examples so every UI state is visible in the demo.
  const byNumber = new Map(shots.map(sh => [sh.number, sh]));
  Object.assign(byNumber.get('1A')!, { status: 'approved', takes: 3, circledTake: 2,
    takeNotes: 'Take 2: bell lands on the look.', durationSec: 18 });
  Object.assign(byNumber.get('1B')!, { status: 'shot', takes: 2, circledTake: 2 });
  Object.assign(byNumber.get('2A')!, { continuityNote: 'Windows wetter than scene 1; reset between takes.' });
  Object.assign(byNumber.get('6A')!, { status: 'omit',
    takeNotes: 'Covered by 6B crane move; keep for safety.' });
  Object.assign(byNumber.get('6B')!, { size: 'WS', movement: 'crane',
    description: 'Master wide crane move over TRAM DEPOT geography, ' +
      'settling into OTS over ȘTEFAN onto ANA — ANA speaking, eyeline held' });
  return shots;
}

export function buildExampleProject(): ExampleProject {
  const nodes = buildNodes();
  const slices = scenesOf(nodes);
  const strips = buildStrips(nodes);
  const stripByScene = new Map(strips.map(st => [st.sceneId, st]));

  const scenes: SceneMetadata[] = slices.map(slice => ({
    sceneId: slice.sceneId, number: slice.number, slugline: slice.slugline,
    intExt: slice.intExt as SceneMetadata['intExt'], location: slice.location,
    timeOfDay: slice.timeOfDay,
    synopsis: SCENES[Number(slice.number) - 1].synopsis,
    color: SCENES[Number(slice.number) - 1].color,
    characterIds: slice.characters.map(name =>
      `ex-char-${name.toLowerCase().replace(/[^a-z]+/g, '')}`),
    status: 'draft',
    estimatedEighths: stripByScene.get(slice.sceneId)?.eighths,
  }));
  const characters: CharacterProfile[] = [
    { id: 'ex-char-ana', name: 'ANA', age: '24',
      objective: 'Stop waiting for people who arrive late.',
      arc: 'From waiting in the rain to boarding on her own terms.' },
    { id: 'ex-char-tefan', name: 'ȘTEFAN', age: '26',
      objective: 'Open his father\'s locker without running away.',
      arc: 'From running late to standing still.' },
    { id: 'ex-char-mama', name: 'MAMA', age: '58',
      notes: 'Voice only (phone, scene 3).' },
  ];
  const locations: LocationProfile[] = [
    { id: 'ex-loc-statie', name: 'STAȚIA DE TRAMVAI', intExt: 'EXT',
      description: 'Tram shelter; scenes 1 and 7 rhyme (dusk/rain vs dawn/clean).' },
    { id: 'ex-loc-tram', name: 'TRAM', intExt: 'INT',
      description: 'Parked tram interior for night work.' },
    { id: 'ex-loc-apartment', name: "ANA'S APARTMENT", intExt: 'INT' },
    { id: 'ex-loc-street', name: 'OLD TOWN STREET', intExt: 'EXT' },
    { id: 'ex-loc-cafe', name: 'CAFÉ', intExt: 'INT' },
    { id: 'ex-loc-depot', name: 'TRAM DEPOT', intExt: 'EXT' },
  ];
  const shots = buildShots(nodes);
  const tags: BreakdownTag[] = SCENES.flatMap((spec, si) => {
    const slice = slices[si];
    return spec.tags.map((tag, ti) => {
      const node = slice.nodes.find(n => n.kind === 'action' &&
        n.text.toLowerCase().includes(tag.label.toLowerCase())) ?? slice.nodes[0];
      return { id: `ex-tag-${si + 1}-${ti + 1}`, sceneId: slice.sceneId,
        nodeId: node.id, category: tag.category, label: tag.label,
        ...(tag.quantity ? { quantity: tag.quantity } : {}) };
    });
  });
  const beats: Beat[] = BEATS.map(([title, synopsis], i) => ({
    id: `ex-beat-${i + 1}`, title, synopsis, order: i,
    act: i < 2 ? 'Act I' : i < 5 ? 'Act II' : 'Act III',
    x: 40 + i * 260, y: 40 + (i % 2) * 180,
    linkedSceneId: slices[i].sceneId,
    color: SCENES[i].color,
  }));

  const project: Project = {
    id: 'ex-project-last-tram', name: 'The Last Tram (example)',
    createdAt: '2027-01-15T09:00:00.000Z', updatedAt: '2027-01-15T09:00:00.000Z',
    document: {
      id: 'ex-doc-last-tram', pageSize: 'a4',
      titlePage: { title: 'THE LAST TRAM', credit: 'Written by',
        author: 'Scenarist Example', draftDate: '15 January 2027' },
      nodes,
    },
    scenes, characters, locations, shots, tags, beats,
    revisions: [], snapshots: [], comments: [],
    settings: { dialogueEnterGoesTo: 'action', autoContd: true,
      autoContdExtensions: true, sceneNumbersInExport: true,
      notesInExport: false, font: 'courier-prime', theme: 'warm-paper' },
  };

  // Two shooting days: interiors/day work first, then the dusk→dawn night.
  const dayScenes: [string, string, number[]][] = [
    ['ex-day-1', 'Day 1 — interiors & depot', [5, 6, 3]],
    ['ex-day-2', 'Day 2 — dusk to dawn', [1, 4, 2, 7]],
  ];
  const schedule: Schedule = {
    days: dayScenes.map(([id, label, sceneNumbers], i) => ({
      id, index: i, label,
      date: i === 0 ? '2027-03-06' : '2027-03-07',
      strips: sceneNumbers.map(n => ({ ...stripByScene.get(slices[n - 1].sceneId)! })),
      banners: i === 1
        ? [{ kind: 'banner' as const, id: 'ex-banner-move',
             label: 'Company move to tram interior', position: 2 }]
        : [],
    })),
    unscheduled: [],
  };

  const item = (id: string, accountId: string, description: string,
                quantity: number, unit: string, rate: number): BudgetItem =>
    ({ id, accountId, description, quantity, unit, rate, currency: 'RON' });
  const budget: Budget = {
    id: 'ex-budget-last-tram', title: 'The Last Tram — example budget',
    baseCurrency: 'RON', contingencyPct: 10,
    accounts: [
      { id: 'ex-acc-cast', code: '1100', name: 'Cast', category: 'above-line',
        items: [
          item('ex-bi-ana', 'ex-acc-cast', 'Cast — ANA', 2, 'day', 800),
          item('ex-bi-stefan', 'ex-acc-cast', 'Cast — ȘTEFAN', 2, 'day', 800),
          item('ex-bi-mama', 'ex-acc-cast', 'Cast — MAMA (voice)', 1, 'flat', 400),
        ] },
      { id: 'ex-acc-crew', code: '1200', name: 'Crew', category: 'below-line',
        items: [item('ex-bi-crew', 'ex-acc-crew', 'Crew (all departments)', 2, 'day', 4500)] },
      { id: 'ex-acc-locations', code: '1300', name: 'Locations', category: 'below-line',
        items: [
          item('ex-bi-tram', 'ex-acc-locations', 'Location fee — tram + depot', 2, 'day', 1200),
          item('ex-bi-cafe', 'ex-acc-locations', 'Location fee — café + apartment', 1, 'day', 900),
        ] },
      { id: 'ex-acc-equipment', code: '1400', name: 'Equipment', category: 'below-line',
        items: [item('ex-bi-kit', 'ex-acc-equipment', 'Camera, lighting & grip package', 2, 'day', 1800)] },
      { id: 'ex-acc-post', code: '2100', name: 'Post-production', category: 'post',
        items: [
          item('ex-bi-edit', 'ex-acc-post', 'Editing', 1, 'flat', 6000),
          item('ex-bi-sound', 'ex-acc-post', 'Sound design & mix', 1, 'flat', 3500),
          item('ex-bi-color', 'ex-acc-post', 'Color grade', 1, 'flat', 3000),
        ] },
    ],
  };

  const board: StoryboardBoard = {
    id: 'ex-board-main', name: 'The Last Tram — storyboard',
    cards: shots.map((shot, i) => ({
      id: `ex-card-${i + 1}`, code: `C${i + 1}`,
      x: 40 + (i % 6) * 312, y: 40 + Math.floor(i / 6) * 274,
      shotId: shot.id, sceneId: shot.sceneId,
      description: `${shot.number} — ${shot.description}`,
      size: shot.size, movement: shot.movement, lens: shot.lens ?? '',
    })),
    arrows: shots.slice(1).map((shot, i) => ({
      id: `ex-arrow-${i + 1}`, from: `ex-card-${i + 1}`, to: `ex-card-${i + 2}`,
      label: shot.sceneId !== shots[i].sceneId ? 'cut' : '',
      style: shot.sceneId !== shots[i].sceneId ? 'dashed' as const : 'solid' as const,
      color: '#f07818',
    })),
  };

  return { project, schedule, budget,
    budgetItems: budget.accounts.flatMap(a => a.items),
    board, boards: { activeId: board.id, boards: [board] } };
}

// --- Integrity validation -------------------------------------------------------
export interface ExampleIntegrity {
  ok: boolean; errors: string[]; warnings: string[];
  stats: { scenes: number; nodes: number; shots: number; cards: number;
           arrows: number; tags: number; beats: number; scheduleDays: number;
           budgetItems: number; coverageScore: number; coverageGaps: number };
}
/** Cross-reference check over a built example project. Never throws. */
export function validateExampleProject(example: ExampleProject): ExampleIntegrity {
  const errors: string[] = [], warnings: string[] = [];
  const { project, schedule, budget, board } = example ?? ({} as ExampleProject);
  const nodes = project?.document?.nodes ?? [];
  const shots = project?.shots ?? [], tags = project?.tags ?? [];
  const beats = project?.beats ?? [], scenesMeta = project?.scenes ?? [];
  const cards = board?.cards ?? [], arrows = board?.arrows ?? [];
  const budgetItems = budget?.accounts?.flatMap(a => a.items) ?? [];

  const dupCheck = (label: string, ids: string[]) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (!id) errors.push(`${label} with empty id`);
      else if (seen.has(id)) errors.push(`duplicate ${label} id: ${id}`);
      seen.add(id);
    }
  };
  dupCheck('node', nodes.map(n => n.id));
  dupCheck('shot', shots.map(sh => sh.id));
  dupCheck('tag', tags.map(t => t.id));
  dupCheck('beat', beats.map(b => b.id));
  dupCheck('card', cards.map(c => c.id));
  dupCheck('budget item', budgetItems.map(i => i.id));

  const slices = scenesOf(nodes);
  const sceneIds = new Set(slices.map(sl => sl.sceneId));
  const nodeIds = new Set(nodes.map(n => n.id));
  const shotById = new Map(shots.map(sh => [sh.id, sh]));
  const cardIds = new Set(cards.map(c => c.id));
  if (slices.length < 6 || slices.length > 8)
    errors.push(`expected 6-8 scenes, found ${slices.length}`);
  for (const meta of scenesMeta)
    if (!sceneIds.has(meta.sceneId))
      errors.push(`scene metadata references missing scene: ${meta.sceneId}`);
  for (const slice of slices)
    if (!scenesMeta.some(m => m.sceneId === slice.sceneId))
      errors.push(`scene ${slice.number} has no metadata`);

  for (const shot of shots) {
    if (!sceneIds.has(shot.sceneId))
      errors.push(`shot ${shot.number} references missing scene ${shot.sceneId}`);
    if (shot.prevShotId && shotById.get(shot.prevShotId)?.nextShotId !== shot.id)
      errors.push(`shot ${shot.number} prev/next chain is inconsistent`);
    if (shot.nextShotId && shotById.get(shot.nextShotId)?.prevShotId !== shot.id)
      errors.push(`shot ${shot.number} next/prev chain is inconsistent`);
    if (shot.circledTake !== undefined && shot.takes !== undefined &&
        shot.circledTake > shot.takes)
      errors.push(`shot ${shot.number} circledTake exceeds takes`);
  }
  for (const tag of tags) {
    if (!sceneIds.has(tag.sceneId))
      errors.push(`tag ${tag.id} references missing scene ${tag.sceneId}`);
    if (!nodeIds.has(tag.nodeId))
      errors.push(`tag ${tag.id} references missing node ${tag.nodeId}`);
  }
  for (const beat of beats)
    if (beat.linkedSceneId && !sceneIds.has(beat.linkedSceneId))
      errors.push(`beat ${beat.id} references missing scene ${beat.linkedSceneId}`);
  const codes = cards.map(c => c.code);
  cards.forEach((card, i) => {
    if (card.code !== `C${i + 1}`)
      warnings.push(`card ${card.id} code is ${card.code}, expected C${i + 1}`);
    if (card.shotId && !shotById.has(card.shotId))
      errors.push(`card ${card.code} references missing shot ${card.shotId}`);
    if (card.sceneId && !sceneIds.has(card.sceneId))
      errors.push(`card ${card.code} references missing scene ${card.sceneId}`);
  });
  if (new Set(codes).size !== codes.length) errors.push('duplicate board card codes');
  for (const arrow of arrows) {
    if (!cardIds.has(arrow.from)) errors.push(`arrow ${arrow.id} from missing card ${arrow.from}`);
    if (!cardIds.has(arrow.to)) errors.push(`arrow ${arrow.id} to missing card ${arrow.to}`);
    if (arrow.from === arrow.to) errors.push(`arrow ${arrow.id} is a self-loop`);
  }
  const scheduled = schedule?.days?.flatMap(d => d.strips.map(st => st.sceneId)) ?? [];
  if ((schedule?.days?.length ?? 0) !== 2)
    errors.push(`expected a 2-day schedule, found ${schedule?.days?.length ?? 0} days`);
  for (const slice of slices) {
    const count = scheduled.filter(id => id === slice.sceneId).length;
    if (count !== 1)
      errors.push(`scene ${slice.number} scheduled ${count} times (expected 1)`);
  }
  if (schedule?.unscheduled?.length)
    warnings.push(`${schedule.unscheduled.length} scene(s) unscheduled`);
  for (const item of budgetItems)
    if (!(item.quantity > 0) || !(item.rate >= 0))
      errors.push(`budget item ${item.id} has non-positive quantity/rate`);
  const profileNames = new Set((project?.characters ?? []).map(c => c.name));
  for (const slice of slices)
    for (const name of slice.characters)
      if (!profileNames.has(name))
        errors.push(`speaking character ${name} has no character profile`);

  const coverage = analyzeCoverage(nodes, shots, tags);
  return {
    ok: errors.length === 0, errors, warnings,
    stats: { scenes: slices.length, nodes: nodes.length, shots: shots.length,
      cards: cards.length, arrows: arrows.length, tags: tags.length,
      beats: beats.length, scheduleDays: schedule?.days?.length ?? 0,
      budgetItems: budgetItems.length,
      coverageScore: coverage.filmScore, coverageGaps: coverage.totalGaps },
  };
}
