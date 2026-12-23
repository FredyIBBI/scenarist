# Fidelity comparison — our model vs Final Draft evidence (22 Dec 2026)

Method: `node fidelity/analyze.mjs` parses each sample in `samples/` with
our core (`src/fdx.ts`), paginates with `src/pagination.ts`, and extracts
the sample's own ElementSettings/PageLayout/SceneProperties as ground truth.
Provenance/licenses: `samples/README.md`. Spec evidence: `SPEC-SOURCES.md`.

## Headline findings

1. **Our constants follow the marketing-guide geometry (cue 3.7,
   parenthetical 3.1), not Final Draft's actual FDX defaults (cue 3.50,
   parenthetical 3.00–5.50, transition ends 7.10).** Dialogue (2.5–6.0,
   35 ch), action/scene (1.5–7.5, 60 ch) and spacing (scene 2, action 1,
   character 1, parenthetical/dialogue 0) match FD defaults exactly.
2. **Our FDX importer breaks on genuine foreign FD files** (see per-sample
   below): sample-02 imports as 0 nodes, sample-03 as 48 empty action
   blocks, v1 dual dialogue as 1 action block. Title page is misread from
   body text. This is a bigger fidelity risk than any margin.
3. **Lines-per-page 54 is plausible but unproven**: FD PageLayout margins
   (Top 108pt, Bottom 54pt in the FD13-style fixture; 90/62 in rsdoiel)
   don't arithmetically yield 54 at 12pt leading, and FD "Normal" leading
   is a named setting, not a number we have. Only a real FD-exported PDF
   with known content closes this.
4. **Real files carry customized templates** (rsdoiel: 1.25" left margin,
   dialogue 36 ch). Fidelity = honoring per-file ElementSettings on
   import and writing FD-shaped ElementSettings on export. Our exporter
   writes a non-FD shape (`<ElementSettings><Element><ParagraphSpec
   SpaceAfter AllCaps="Yes"/><FontSpec Name=…>`) vs FD's
   (`<ElementSettings Type="…"><FontSpec Font=… Style="AllCaps"/>
   <ParagraphSpec Leading="Regular" …/>` + `<Behavior>` + `<Outline>`);
   Scrivener's history shows FD can render blank pages when ElementSettings
   are malformed — our export has never been opened in real FD.

## Ours vs FD defaults (Letter)

| Item | Ours (pagination.ts / fdx.ts) | FD FDX defaults | Verdict |
|---|---|---|---|
| Action/scene box | 1.5–7.5, 60 ch | 1.50–7.50, 60 ch | ✅ match |
| Dialogue box | 2.5–6.0, 35 ch | 2.50–6.00, 35 ch | ✅ match |
| Character cue x / width | 3.7 / 38 ch | **3.50 / 37 ch** (right 7.25) | ❌ shift −0.20", width −1 ch |
| Parenthetical box | 3.1–6.1, 30 ch | **2.90 first line, 3.00–5.50, 25–26 ch** | ❌ width −4/5 ch (wraps earlier in FD) |
| Transition right edge | 7.5 | **7.10** | ❌ visual |
| Shot space-before | 1 line | 2 lines (fixture) / 1 (rsdoiel) | ⚠️ template-dependent |
| Scene/action/char spacing | 2/1/1 | 24/12/12 pt | ✅ match |
| Parenthetical/dialogue spacing | 0/0 | 0/0 | ✅ match |
| Lines/page Letter | 54 | 54 claimed; margins imply ~52–55 | ⚠️ unproven |
| Lines/page A4 | 58, width shrinks (action 57 ch) | 58 claimed; guides: width fixed 60 ch, right margin shrinks | ❌ A4 action width |
| Dual dialogue column | 29 ch/col, bases 1.5/4.6 (pdf.ts) | Scriptware-era 25 ch/col; FD unknown | ⚠️ unverified |
| (MORE)/(CONT'D) | sentence split, (MORE) reserved, cue (CONT'D) | BreakDialogueAndActionAtSentences=Yes; casing per-file | ✅ behavior, ⚠️ casing option |
| Auto (CONT'D) | implemented (desktop) | per-template Yes/No | ✅ keep toggle |
| Scene numbers | both margins | left 0.75, right 7.38, scheme 1A | ⚠️ check our x positions |
| Revision asterisk x | right margin (check) | Location=7.75 | ⚠️ verify |
| Revision colors | White→…→Cherry | + Tan, then 2nd White… (FD KB) | ⚠️ add Tan + 2nd cycle |
| Page number | top-right + period | ends 7.25", header margin 0.5" | ⚠️ verify |
| FDX ElementSettings shape | custom `<Element>` wrapper | `<ElementSettings Type>` + FontSpec/ParagraphSpec/Behavior/Outline | ❌ rewrite to FD shape |
| FDX PageLayout | PageSize only | margins/leading/break-at-sentences/header-footer | ❌ emit full |
| FDX MoresAndContinueds / SceneNumberOptions / LockedPages | absent | present in FD files | ❌ emit |
| FDX version attr | Version="5" | v3 old FD, v6 FD13-style fixture | ⚠️ pick deliberately |

## Per-sample results

### rsdoiel-sample-01.fdx (FDX v3, genuine FD, customized template)
Parses: 8 nodes, correct kinds. Our pagination: 1 page, scene = 2/8
(11 lines). **FD SceneProperties: Length=2/8, Page=1 — exact match** on
the only quantitative pagination evidence in the corpus. Caveat: tiny
script, and FD template differs from defaults (action still 60 ch, so
wrap identical; dialogue 36 vs our 35 ch didn't bite here).

### rsdoiel-sample-02.fdx (FDX v3, genuine FD) — ❌ IMPORT BUG
17 typed paragraphs, 3 scenes each Length=2/8 Page=1. **Our parser returns
0 nodes** and misreads title page as {title:"FADE IN:", author:"EXT.
INDUSTRIAL PARK - DAY"}. Foreign-FD import is broken; likely Content/
TitlePage scoping (body `<Content>` precedes `<TitlePage>` in FD files;
our serializer writes TitlePage first and parser assumes our order).

### rsdoiel-sample-03.fdx (FDX v3, genuine FD) — ❌ IMPORT BUG
8 typed paragraphs; **our parser returns 48 empty action nodes** (title-page
/settings paragraphs counted as body) and same title-page misread.
Our "2 pages, 53+43 lines" is garbage-in — do not cite.

### Brick-and-Steel.fdx (FDX v1, screenplain converter, MIT)
Parses cleanly: 84 nodes, 8 scenes, dual dialogue present in source
(Fountain sample) but no dualDialogue nodes in our parse (converter wrote
sequential cues). Our pagination: **4 pages** (54/52/53/8 lines), scene
eighths 6/8,4/8,2/8,3/8,2/8,5/8,3/8,3/8. No FD pagination evidence in
file (v1, no ElementSettings/SceneProperties) — page count is our model
only, unverifiable against FD from this sample. Note lines/page 52–53 on
full pages: orphan/spacing rules leave 1–2 lines unused, expected.

### dual-dialogue.fdx (FDX v1 fixture) — ❌ IMPORT BUG
FD v1 form is `<Paragraph><DualDialogue>…` with **no Type attribute** on
the outer paragraph. Our parser returns 1 action node, losing both
speeches. Our exporter writes `Type="Dual Dialogue"` — FD's own form
needs checking against a v3+ dual sample (none in corpus).

### simple / dialogue / parenthetical / extended-characters (v1 fixtures)
Parse correctly, 1 page each. No settings/pagination evidence in files.

## Recommended model changes, ranked

1. **Fix foreign-FDX import scoping** (body vs TitlePage Content order,
   untyped DualDialogue wrapper, ignore settings/title paragraphs).
   Add these samples as regression fixtures. *Blocks everything else.*
2. **Adopt FD default geometry**: cue 3.50 (37 ch), parenthetical
   3.00/FirstIndent −0.10–5.50 (25/26 ch, first-line width differs),
   transition right edge 7.10. Keep guide geometry as a named preset if
   desired, but FD-default must be the fidelity preset.
3. **Write FD-shaped FDX**: ElementSettings Type blocks with
   FontSpec/ParagraphSpec(Leading)/Behavior/Outline, full PageLayout
   (margins, DocumentLeading, BreakDialogueAndActionAtSentences),
   MoresAndContinueds, SceneNumberOptions, LockedPages, HeaderAndFooter
   with dynamic page label. Validate by re-import + structural diff
   against rsdoiel files.
4. **Honor per-file ElementSettings on import** (rsdoiel template proof):
   pagination widths from the file, not constants.
5. **A4 fixed text width** (60 ch action; right margin absorbs narrowing).
6. **Revision cycle**: add Tan + 2nd-color cycle; asterisk at x=7.75;
   scene numbers at 0.75/7.38; page number ends 7.25.
7. **Shot SpaceBefore**: make template setting (FD fixture 2, rsdoiel 1);
   default 2 to match FD13-style fixture, flag uncertainty.
8. **Dual dialogue columns**: unverified; adopt 25 ch Scriptware geometry
   only as placeholder until a real FD dual sample/PDF is available.
9. **Lines-per-page**: keep 54/58 until FD PDF evidence; instrument
   analyze.mjs to diff break positions the day a golden PDF arrives.

## What closes the gate (ask Fredy / any FD owner)

Any ONE of these, ideally the first two together (matched pair):
1. A `.fdx` saved by real Final Draft 12/13 (any script, even 5 pages,
   default US Screenplay template) **plus the PDF exported from that same
   file** — gives ElementSettings defaults + true lines/page + break
   positions + MORE/CONT'D placement in one shot.
2. Same pair with dual dialogue, scene numbers on, revision mode on
   (one Blue revision), and a long dialogue speech crossing a page.
3. An A4-template FDX+PDF pair.
4. Opening our exported `examples/sample.fdx` in real FD and screenshotting
   / re-saving it (round-trip through FD reveals what FD rewrites).
Free FD trial on Fredy's PC would suffice for all four in ~15 minutes.
Until then: geometry items 2–7 above are evidence-based; lines-per-page
and dual columns remain explicitly unproven.
