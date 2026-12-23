# Final Draft fidelity — spec sources (P5 preparation, 22 Dec 2026)

Goal: evidence base to verify Scenarist pagination/FDX line-for-line against
Final Draft reality without owning Final Draft. Sources ranked by authority:
(1) Final Draft's own KB/guide, (2) actual FDX `ElementSettings`/`PageLayout`
values extracted from real files, (3) secondary format guides. Where they
disagree, that disagreement is the finding — the FDX values win for fidelity,
because they are what the program actually writes.

## 1. Final Draft official

- How to Format a Screenplay (Final Draft guide):
  https://www.finaldraft.com/learn/how-to-format-a-screenplay/
  Top margin 1", left ~1.5" (binding), right/bottom within 0.25" of 1";
  Courier 12pt; page number flush right ~0.5" from top, followed by a period;
  dialogue left indent 1–1.5" from left margin, right indent ~1.5";
  character cue ~1" more than dialogue; MORE at page bottom, dialogue broken
  only at sentence end, cue + CONT'D at top of next page.
- Page Layout defaults (Final Draft KB):
  https://kb.finaldraft.com/hc/en-us/articles/27724831712916-How-do-I-modify-the-margins-paper-type-page-color-and-other-aspects-of-my-document-s-page-layout
  US Screenplay template: text margins top/bottom 1" each; header/footer
  margins 0.50" each; line spacing Very Tight/Tight/Normal/Loose, default
  Normal; a 100-page script becomes 90 (Very Tight), 95 (Tight), 107 (Loose).
  NOTE: this implies Normal leading is *not* exactly 6 lines/inch in effect —
  the spacing options scale page count by roughly -10%/-5%/+7%.
- Element margins (Final Draft KB):
  https://kb.finaldraft.com/hc/en-us/articles/15575349146516-How-can-I-change-Final-Draft-s-margins
  Format > Elements: per-element left/right indents, alignment, line spacing,
  blank lines before.
- Revision Mode (Final Draft KB):
  https://kb.finaldraft.com/hc/en-us/articles/27813588722708-How-do-I-use-Revision-Mode
  Revision mark (asterisk) in right margin on changed/deleted lines; first
  set "Production White", then Blue; WGA/Cole & Haag cycle: White, Blue,
  Pink, Yellow, Green, Goldenrod, Buff, Salmon, Cherry, Tan, then 2nd White,
  2nd Blue…; date commonly appended to set name; page margins colored per set.

## 2. Ground truth from real FDX files (strongest evidence)

### 2a. FD13-style defaults (FDX Version="6", courier test fixture)
https://git.urverk.org/urverk/courier/src/commit/4f9a22251ac0300a35cb6daf614505b3edd53a89/test/gen/layout-margins.fdx
Generated fixture carrying Final Draft default ElementSettings (Courier Final
Draft 12, Leading="Regular", Spacing="1"). LeftIndent/RightIndent are
**absolute inches from the left paper edge**; SpaceBefore in points
(12pt = 1 blank line at 6 lines/inch).

| Element | Left | Right edge | Width | SpaceBefore |
|---|---|---|---|---|
| General | 1.50 | 7.50 | 6.00 (60 ch) | 0 |
| Scene Heading | 1.50 | 7.50 | 6.00 (60 ch) | 24 (2 lines) |
| Action | 1.50 | 7.50 | 6.00 (60 ch) | 12 (1 line) |
| Character | **3.50** | 7.25 | 3.75 (37 ch) | 12 |
| Parenthetical | **3.00** (FirstIndent −0.10 → first line 2.90) | **5.50** | 2.50 (25 ch; first line 26 ch) | 0 |
| Dialogue | 2.50 | 6.00 | 3.50 (35 ch) | 0 |
| Transition | 5.50 (right-aligned) | **7.10** | — | 12 |
| Shot | 1.50 | 7.50 | 6.00 | **24 (2 lines)** |
| Cast List | 1.50 | 7.50 | 6.00 | 0 |
| New Act | 1.00 center | 7.50 | — | 12, StartsNewPage=Yes, Bold+Underline+AllCaps |
| Sequence | 1.25 | 7.50 | — | 24, Bold+Underline+AllCaps |
| End of Act | 1.00 center | 7.50 | — | 24 |

PageLayout: `TopMargin="108" BottomMargin="54" HeaderMargin="72"
FooterMargin="18"` (points: 1.50" / 0.75" / 1.00" / 0.25"),
`DocumentLeading="Normal"`, `BreakDialogueAndActionAtSentences="Yes"`,
PageSize 8.50×11.00. Header: tab stops center 4.50, right 7.25; page number
dynamic label + "." — so the number ends at 7.25", not 7.50".
MoresAndContinueds: DialogueBottom="(MORE)", DialogueTop="(CONT'D)",
BottomOfPage/TopOfNext=Yes, AutomaticCharacterContinueds="No" in this
fixture (but "Yes" in the rsdoiel files — template-dependent, see §4).
SceneNumberOptions: LeftLocation=0.75, RightLocation=7.38, scheme "1A",
shown both sides. Revisions: Location=7.75 (asterisk column), sets named
"Blue Rev. (mm/dd/yyyy)" etc. with PageColor values.
Corroborated independently by a Scrivener forum post quoting correct FD
ElementSettings (Character LeftIndent 3.75 in that user's template,
Parenthetical LeftIndent 3.25/RightIndent 5.2, Shot SpaceBefore 12 vs 24
disputed):
https://forum.literatureandlatte.com/t/2-script-mode-bugs-shot-element-and-fountain-export/153909/4

### 2b. Genuine older FD output (FDX Version="3", rsdoiel samples, in samples/)
Same structure, but a **customized template** — proof that real files in the
wild do not all carry defaults, so our importer must honor per-file
ElementSettings, not assume defaults:
General/Scene/Action/Shot LeftIndent=1.25, RightIndent=7.25 (width 6.00 —
same 60 ch, shifted 0.25" left); Character 3.75–7.25; Parenthetical
3.25/−0.10–5.25 (width 2.00, 20 ch); Dialogue 2.56–6.25 (width 3.69,
36 ch); Transition right edge 6.75; Shot SpaceBefore=12 (not 24);
PageLayout TopMargin=90 (1.25"), BottomMargin=62, Header/FooterMargin=36
(0.50" — matches KB default); DialogueTop="(cont'd)" lowercase;
AutomaticCharacterContinueds="Yes"; SceneProperties carry Length (eighths)
and Page per scene; Revisions Location=7.75, sets with colors
(#00000000FFFF etc. — 16-bit-per-channel hex).

### 2c. FDX corpus survey (what public samples exist at all)
https://git.urverk.org/urverk/courier/src/branch/main/fdx-corpus/README.md
39 unique FDX files from open-source tooling; v1 = converter fixtures,
v3 = genuine FD with production furniture; **no FDX v4/v5 (FD12/13) public
samples found**; most files converter-emitted, not FD-emitted. Sources:
screenplain (MIT), rsdoiel scripttool/fdx (BSD-2-Clause copies pre-2024,
repo now AGPL-3.0), featherweight, afterwriting-labs, format_parser.
Courier design notes on matching FD13 PDF output:
https://git.urverk.org/urverk/courier/src/commit/2a05eb60574d64551cabcfee769d51b1ce5f1a6e/DESIGN.md

## 3. Secondary guides (consensus + disagreements)

- https://scenenook.com/screenplay-format/ — Letter 54 lines, A4 58;
  cue 3.7, parenthetical 3.1 (right margin 2.9), dialogue 2.5/2.5,
  transition to 1.0" right margin, scene heading 2 blank lines, page number
  0.5" from top ending 1.0" from right. Claims these "match Final Draft's
  published figures" — they match FD's *marketing guide*, not FD's actual
  ElementSettings (§2a).
- https://production-slate.com/blog/screenplay-format — cue ~3.7,
  parenthetical ~3.1–5.6, dialogue ~2.5–6.0 (35 ch), transition ends 7.5;
  ~54 lines Normal, other FD spacing settings 49/58/64 lines; (MORE) set
  where character name sits; sentence never split across page break.
- https://scriptopus.com/how-to-format-a-screenplay — cue 3.5, parenthetical
  3.0 width 2.5, dialogue 2.5 width 3.5, transition ends 7.1, blank lines:
  scene 1–2, action 1, character 1, parenthetical/dialogue 0. **Closest
  secondary source to the real FDX values.** A4: same text width, right
  margin shrinks to ~0.75".
- https://www.ideoscreen.com/format-guide — cue 3.7 "Final Draft default",
  parenthetical 3.1 width 2.8, 55 lines/page; notes produced scripts vary
  (Amazon MGM cues at 3.5).
- https://goethecloud.com/guides/screenplay-format/ — claims FD13 defaults:
  cue 3.5–7.25, parenthetical 3.0–5.5, dialogue 2.5–6.0. Matches §2a.
- https://www.storysense.com/spformat.pdf — older standard (2006): dialogue
  2.9–6.2 width 3.3 (33 ch), cue 4.2, parenthetical 3.6 width 2.0.
  Historical typewriter-era geometry; do not use for FD fidelity.
- Dual dialogue: https://www.scriptwritingsecrets.com/DualDialogue.htm
  (Scriptware-era): col1 cue 2.75, parenthetical 2.25, dialogue 2.0–4.5
  (width 2.5 = 25 ch); col2 cue 5.75, parenthetical 5.25, dialogue 5.0–7.5
  (25 ch); 1 blank line before. No authoritative FD dual-column inches
  found in public sources — needs a real FD dual-dialogue file/PDF.
- Revision colors: FD KB (§1) is authoritative; secondary lists agree
  White→Blue→Pink→Yellow→Green→Goldenrod→Buff→Salmon→Cherry, disagree on
  what follows (Tan then 2nd White per FD KB; some lists omit Tan).

## 4. Disagreements that matter (ranked)

1. **Character cue x**: guides say 3.7; FD FDX defaults say **3.50**;
   rsdoiel template 3.75. Visual + wrap width (37 vs 38 ch).
2. **Parenthetical box**: guides 3.1 wide ~2.5–2.8; FD defaults
   **3.00 (first line 2.90) to 5.50 = 25 ch**; rsdoiel 20 ch.
3. **Transition right edge**: guides 7.5; FD defaults **7.10**.
4. **Shot SpaceBefore**: FD fixture 24pt (2 lines); rsdoiel + Scrivener
   forum 12pt (1 line). Template-dependent.
5. **Lines per page**: 54 (most), 55 (some), 49/58/64 (FD spacing options
   per secondary source; FD KB gives page-count ratios instead). PageLayout
   TopMargin=108pt/BottomMargin=54pt does not naively yield 54 lines at
   12pt leading (792−108−54=630pt → 52.5 lines), so FD's Normal leading /
   margin semantics need a real FD PDF to pin down. **This is the single
   biggest unknown.**
6. **Automatic (CONT'D)**: rsdoiel files Yes, FD13 fixture No, secondary
   sources say "on by default". Template-dependent.
7. **DialogueTop casing**: "(CONT'D)" vs "(cont'd)" — per-file setting.
8. **A4**: same indents, narrower right margin (text width fixed 6.0")
   vs our model (width shrinks with page). Guides support fixed width.
9. **Page number position**: ends 7.25" (FD header tab) vs 7.50" (guides);
   header margin 0.50" (KB, rsdoiel) vs HeaderMargin=72pt=1.00" (fixture).
