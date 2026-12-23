// Core domain types. Erasable-syntax only (no enums) so Node >=22 can run
// these files directly via type-stripping, and tsc/Vite consume them normally.

export type ID = string;
export type ISODate = string;

export type ElementKind =
  | 'sceneHeading' | 'action' | 'character' | 'parenthetical' | 'dialogue'
  | 'dualDialogue' | 'transition' | 'shot' | 'centered' | 'lyric'
  | 'section' | 'synopsis' | 'pageBreak' | 'note' | 'boneyard';

/** Runtime list of every ElementKind (validation of snippets/imports). */
export const ELEMENT_KINDS: readonly ElementKind[] = [
  'sceneHeading', 'action', 'character', 'parenthetical', 'dialogue',
  'dualDialogue', 'transition', 'shot', 'centered', 'lyric',
  'section', 'synopsis', 'pageBreak', 'note', 'boneyard',
];

/** FD/WGA revision cycle (FD KB): White, Blue, Pink, Yellow, Green,
 *  Goldenrod, Buff, Salmon, Cherry, Tan, then 2nd White, 2nd Blue, …
 *  Second-cycle colours carry a `2` suffix ('white2' = "2nd White"). */
export type RevisionColor =
  | 'white' | 'blue' | 'pink' | 'yellow' | 'green' | 'goldenrod'
  | 'buff' | 'salmon' | 'cherry' | 'tan'
  | 'white2' | 'blue2' | 'pink2' | 'yellow2' | 'green2' | 'goldenrod2'
  | 'buff2' | 'salmon2' | 'cherry2' | 'tan2';

export interface Mark { type: 'bold' | 'italic' | 'underline' | 'strike'; }
export interface InlineNote { id: ID; text: string; category?: NoteCategory; }
export type NoteCategory = 'rewrite' | 'directing' | 'camera' | 'production' | 'general';

interface BaseNode {
  id: ID;
  /** Plain text; emphasis kept as Fountain markup (**bold**, *italic*, _underline_)
   *  in this interchange model. The ProseMirror doc stores real marks and
   *  converts at the boundary (see ARCHITECTURE.md §4). */
  text: string;
  notes?: InlineNote[];
  /** Revision in which this block last changed; drives asterisk + page colour. */
  revisionId?: ID;
  tagIds?: ID[];
}

export interface SceneHeadingNode extends BaseNode {
  kind: 'sceneHeading';
  sceneNumber?: string;        // "12", "12A", "OMITTED" once locked
  omitted?: boolean;
}
export interface ActionNode extends BaseNode { kind: 'action'; }
export interface CharacterNode extends BaseNode {
  kind: 'character';
  extension?: string;          // "(V.O.)" | "(O.S.)" | "(CONT'D)" | ...
  characterId?: ID;
}
export interface ParentheticalNode extends BaseNode { kind: 'parenthetical'; }
export interface DialogueNode extends BaseNode { kind: 'dialogue'; }
export interface DialogueBlock {  // one side of a dual-dialogue pair
  character: string; extension?: string;
  parenthetical?: string; dialogue: string;
}
export interface DualDialogueNode extends BaseNode {
  kind: 'dualDialogue'; left: DialogueBlock; right: DialogueBlock;
}
export interface TransitionNode extends BaseNode { kind: 'transition'; }
export interface ShotNode extends BaseNode { kind: 'shot'; shotId?: ID; }
export interface CenteredNode extends BaseNode { kind: 'centered'; }
export interface LyricNode extends BaseNode { kind: 'lyric'; }
export interface SectionNode extends BaseNode { kind: 'section'; depth: number; } // # =1
export interface SynopsisNode extends BaseNode { kind: 'synopsis'; }
export interface PageBreakNode extends BaseNode { kind: 'pageBreak'; }
export interface NoteNode extends BaseNode { kind: 'note'; category?: NoteCategory; }
export interface BoneyardNode extends BaseNode { kind: 'boneyard'; }

export type ScriptNode =
  | SceneHeadingNode | ActionNode | CharacterNode | ParentheticalNode
  | DialogueNode | DualDialogueNode | TransitionNode | ShotNode
  | CenteredNode | LyricNode | SectionNode | SynopsisNode | PageBreakNode
  | NoteNode | BoneyardNode;

export interface TitlePage {
  title?: string; credit?: string; author?: string; source?: string;
  draftDate?: string; contact?: string; copyright?: string;
  [key: string]: string | undefined;
}

export interface HeaderFooter {
  header?: string; footer?: string;
  headerAlignment?: 'left' | 'center' | 'right';
  footerAlignment?: 'left' | 'center' | 'right';
  /** FD-style: header starts on page 2 when true (page numbers). */
  headerStartsOnSecondPage?: boolean;
}
/** Per-element formatting settings, FDX <ElementSettings> shape.
 *  Indents are absolute inches from the left paper edge (Final Draft
 *  convention: RightIndent is where text ends, not a margin width). */
export interface ElementSetting {
  leftIndentIn: number; rightIndentIn: number;
  firstIndentIn?: number;
  spaceBeforePt: number; spaceAfterPt: number;
  alignment: 'left' | 'center' | 'right';
  fontName: string; fontSizePt: number;
  bold?: boolean; italic?: boolean; underline?: boolean; allCaps?: boolean;
}
export interface ScriptDocument {
  id: ID; titlePage: TitlePage; nodes: ScriptNode[];
  pageSize: 'us-letter' | 'a4';
  headerFooter?: HeaderFooter;
  elementSettings?: Partial<Record<ElementKind, ElementSetting>>;
  /** Locked page numbers for production: page index -> label ("12A"). */
  lockedPageLabels?: Record<number, string>;
  currentRevisionId?: ID;
  /** Revision sets known to this document (FDX <Revisions> round-trip). */
  revisions?: Revision[];
  /** Non-fatal import problems (e.g. garbage input parsed to an empty doc). */
  warnings?: string[];
}

export type SceneStatus = 'draft' | 'revised' | 'locked' | 'omitted';
export interface SceneMetadata {
  sceneId: ID;            // id of the sceneHeading node
  number?: string; slugline: string;
  intExt?: 'INT' | 'EXT' | 'INT/EXT'; location?: string; timeOfDay?: string;
  synopsis?: string; color?: string; arcs?: string[];
  characterIds: ID[]; locationId?: ID;
  props?: string[]; directingNote?: string;
  status: SceneStatus; estimatedEighths?: number; // 8 = one page
  pageStart?: number; pageEnd?: number;
}

export type ShotSize = 'WS' | 'MS' | 'MCU' | 'CU' | 'ECU' | 'OTS' | 'POV' | 'INSERT' | 'AERIAL';
export type CameraMove = 'static' | 'dolly' | 'handheld' | 'steadicam' | 'pan' | 'tilt' | 'crane' | 'tracking';
/** Production state of a planned shot (v1.8.0). Absent = 'planned'. */
export type ShotStatus = 'planned' | 'shot' | 'approved' | 'omit';
export interface Shot {
  id: ID; sceneId: ID; nodeId?: ID; number: string; // "12-3"
  description: string; size: ShotSize; movement: CameraMove;
  lens?: string; lightingNote?: string; soundNote?: string;
  storyboardAssetId?: ID; durationSec?: number;
  // --- Advanced production fields (v1.8.0, all optional/backward compatible)
  status?: ShotStatus;
  /** Takes shot so far (0/absent = none yet). */
  takes?: number;
  /** The circled (preferred) take number, 1-based, <= takes when both set. */
  circledTake?: number;
  takeNotes?: string;
  continuityNote?: string;
  /** Edit-order neighbours (shot ids), for prev/next navigation + CSV. */
  prevShotId?: ID; nextShotId?: ID;
  /** Shots sharing a camera/lighting setup shoot together, e.g. "A-cam kitchen". */
  setupGroup?: string;
  /** Estimated minutes to set up / to shoot this shot (planning totals). */
  estSetupMin?: number; estShootMin?: number;
}

export type BreakdownCategory =
  | 'cast' | 'extras' | 'props' | 'wardrobe' | 'makeupHair' | 'vfx' | 'sfx'
  | 'soundMusic' | 'vehicles' | 'animals' | 'setDressing' | 'stunts';
export interface BreakdownTag {
  id: ID; sceneId: ID; nodeId: ID; category: BreakdownCategory;
  label: string;               // selected text, e.g. "pistol"
  range?: { from: number; to: number }; quantity?: number; note?: string;
}

export interface CharacterProfile {
  id: ID; name: string; aliases?: string[]; age?: string;
  biography?: string; objective?: string; fatalFlaw?: string; arc?: string;
  proposedActor?: string; referenceAssetIds?: ID[]; notes?: string;
}
export interface LocationProfile {
  id: ID; name: string; intExt?: 'INT' | 'EXT' | 'INT/EXT';
  description?: string; technicalConstraints?: string;
  referenceAssetIds?: ID[]; notes?: string;
}

export interface Revision {
  id: ID; color: RevisionColor; label: string; createdAt: ISODate;
  /** page index -> colour that page is printed on */
  pageColors?: Record<number, RevisionColor>;
}
export interface Snapshot {
  id: ID; label: string; createdAt: ISODate;
  document: ScriptDocument;    // full copy; diffs computed on demand
}
export interface Comment {
  id: ID; nodeId: ID; range?: { from: number; to: number };
  author: string; body: string; createdAt: ISODate;
  resolved: boolean; replies?: Comment[];
}
export interface Beat {
  id: ID; title: string; synopsis?: string; color?: string;
  act?: string; x: number; y: number; // beat-board canvas position
  linkedSceneId?: ID; order: number;
}

export interface ProjectSettings {
  dialogueEnterGoesTo: 'action' | 'character';
  autoContd: boolean; autoContdExtensions: boolean;
  sceneNumbersInExport: boolean; notesInExport: boolean;
  font: 'courier-prime' | 'courier-final-draft' | 'courier-screenplay' | 'liberation-mono';
  theme: 'warm-paper' | 'oled' | 'sepia';
}
export interface Project {
  id: ID; name: string; createdAt: ISODate; updatedAt: ISODate;
  document: ScriptDocument;
  scenes: SceneMetadata[]; characters: CharacterProfile[];
  locations: LocationProfile[]; shots: Shot[]; tags: BreakdownTag[];
  beats: Beat[]; revisions: Revision[]; snapshots: Snapshot[];
  comments: Comment[]; settings: ProjectSettings;
}
