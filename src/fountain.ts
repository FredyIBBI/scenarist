// Bidirectional Fountain (fountain.io spec). Emphasis (**bold**, *italic*,
// _underline_), inline [[notes]] and /*boneyard*/ are preserved verbatim in
// node text; standalone notes/boneyard become their own non-printing nodes.
import type { ScriptDocument, ScriptNode, TitlePage } from './types.ts';
import { isSceneHeadingText, splitCharacterName } from './keymap.ts';

let counter = 0;
const id = () => `n${++counter}`;
export function resetIds() { counter = 0; }

// Unicode-aware caps check: Polish ŁUKASZ, Czech ŘEHOŘ, Romanian ȘTEFAN.
const isUpper = (s: string) => /\p{Lu}/u.test(s) && !/\p{Ll}/u.test(s);
const isTransition = (s: string) =>
  isUpper(s) && (s.endsWith('TO:') || s === 'FADE IN:' || s === 'FADE OUT.' || s === 'FADE TO BLACK.');

export function parseFountain(src: string): ScriptDocument {
  resetIds();
  const lines = src.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const titlePage: TitlePage = {};
  let i = 0;
  // Title page: Key: value block at very top, ended by a blank line.
  // Only recognised keys (or a block of >=2 key lines) start a title page,
  // so a script opening on "FADE IN:" is not eaten as metadata.
  const TITLE_KEY_MAP: Record<string, string> = Object.assign(Object.create(null), {
    title: 'title', credit: 'credit', author: 'author', authors: 'author',
    source: 'source', draftdate: 'draftDate', contact: 'contact',
    copyright: 'copyright', notes: 'notes',
  });
  // Transition lines ("CUT TO:", "FADE IN:") look like "Key:" lines; they
  // must never start or pad a title page (a script opening on CUT TO:
  // with another transition within 8 lines used to lose the first one
  // to title-page metadata).
  const keyOf = (l: string) =>
    isTransition(l.trim()) ? null : l.match(/^([A-Za-z][A-Za-z _-]*):\s*(.*)$/);
  const firstKey = keyOf(lines[0] ?? '')?.[1].trim().toLowerCase().replace(/ /g, '');
  const keyBlock = lines.slice(0, 8).filter(l => keyOf(l)).length;
  if (firstKey && (TITLE_KEY_MAP[firstKey] || keyBlock >= 2)) {
    let key = '';
    while (i < lines.length && (lines[i].trim() !== '' || /^(?: {3}|\t)/.test(lines[i]))) {
      const m = keyOf(lines[i]);
      if (m) {
        const raw = m[1].trim().toLowerCase().replace(/ /g, '');
        key = TITLE_KEY_MAP[raw] ?? raw;
        // Repeated key (e.g. two Author: lines): keep both, newline-joined,
        // instead of silently overwriting the first.
        titlePage[key] = titlePage[key]
          ? `${titlePage[key]}\n${m[2].trim()}` : m[2].trim();
      } else if (key) {
        // Continuation line (indented in the file): keep the line break so
        // multi-line contact blocks round-trip.
        titlePage[key] = `${titlePage[key]}\n${lines[i].trim()}`;
      }
      i++;
    }
    while (i < lines.length && lines[i].trim() === '') i++;
  }

  const nodes: ScriptNode[] = [];
  const push = (n: ScriptNode) => nodes.push(n);

  while (i < lines.length) {
    const raw = lines[i], line = raw.trim();
    if (line === '') { i++; continue; }

    if (line.startsWith('/*')) {                       // boneyard block
      let text = line; i++;
      while (!text.includes('*/') && i < lines.length) text += '\n' + lines[i++];
      const closeAt = text.indexOf('*/');
      if (closeAt >= 0) {
        push({ id: id(), kind: 'boneyard',
          text: text.slice(2, closeAt).trim() });
        // Content after the closer on the same line is script, not
        // boneyard — reprocess it instead of swallowing it.
        const rest = text.slice(closeAt + 2).trim();
        if (rest) lines.splice(i, 0, rest);
      } else push({ id: id(), kind: 'boneyard', text: text.slice(2).trim() });
      continue;
    }
    if (line.startsWith('[[')) {                          // standalone note
      let text = line; i++;
      while (!text.includes(']]') && i < lines.length) text += '\n' + lines[i++];
      if (text.trimEnd().endsWith(']]')) {
        push({ id: id(), kind: 'note',
          text: text.trim().slice(2, -2).trim() });
        continue;
      }
      // No closer: not a note; fall through as action below by rewinding.
      i -= text.split('\n').length - 1;
    }
    if (/^#{1,6}(\s|$)/.test(line)) {
      const depth = line.match(/^#+/)![0].length;
      push({ id: id(), kind: 'section', depth, text: line.slice(depth).trim() }); i++; continue;
    }
    if (line.startsWith('=') && !line.startsWith('===')) {
      const parts = [line.slice(1).trim()]; i++;
      while (i < lines.length && (/^=[^=]/.test(lines[i].trim())
          || lines[i].trim() === '='))
        parts.push(lines[i++].trim().slice(1).trim());
      push({ id: id(), kind: 'synopsis', text: parts.join('\n') }); continue;
    }
    if (/^={3,}$/.test(line)) { push({ id: id(), kind: 'pageBreak', text: '' }); i++; continue; }
    if (/^>.*<$/.test(line) && line.length > 1) {
      const parts = [line.slice(1, -1).trim()]; i++;
      while (i < lines.length && /^>.*<$/.test(lines[i].trim()))
        parts.push(lines[i++].trim().slice(1, -1).trim());
      push({ id: id(), kind: 'centered', text: parts.join('\n') }); continue;
    }
    if (line.startsWith('>')) { push({ id: id(), kind: 'transition', text: line.slice(1).trim().toUpperCase() }); i++; continue; }
    if (line.startsWith('~')) {
      const parts = [line.slice(1).trim()]; i++;
      while (i < lines.length && lines[i].trim().startsWith('~'))
        parts.push(lines[i++].trim().slice(1).trim());
      push({ id: id(), kind: 'lyric', text: parts.join('\n') }); continue;
    }
    if (line.startsWith('.') && !line.startsWith('..')) {
      // Forced heading carries an optional scene number exactly like a
      // slugline ('.JOHN #12#', and '. #12#' for an empty heading):
      // without this the number became the heading text.
      const rawText = line.slice(1).trim();
      const m = rawText.match(/^(.*?)\s*#([^#]+)#\s*$/);
      push({ id: id(), kind: 'sceneHeading',
        text: (m ? m[1] : rawText).trim().toUpperCase(),
        sceneNumber: m?.[2] });
      i++; continue;
    }
    if (line.startsWith('!')) {
      const buf = [line.slice(1).trim()]; i++;
      // A two-space line is an explicit blank line inside the forced
      // block (serializer encoding for empty/leading/internal/trailing
      // blank lines in action text); a truly blank line ends it.
      while (i < lines.length && (lines[i].trim() !== '' || /^ {2,}$/.test(lines[i]))) {
        buf.push(/^ {2,}$/.test(lines[i]) ? '' : lines[i].trim());
        i++;
      }
      push({ id: id(), kind: 'action', text: buf.join('\n') }); continue;
    }
    if (isSceneHeadingText(line)) {
      // Optional scene number: INT. HOUSE - DAY #12#
      const m = line.match(/^(.*?)\s*#([^#]+)#\s*$/);
      push({ id: id(), kind: 'sceneHeading', text: (m ? m[1] : line).toUpperCase(),
             sceneNumber: m?.[2] });
      i++; continue;
    }
    // '@CUT TO:' is an @-forced character cue, not a transition: the
    // transition shape must not defeat the forcing marker (the
    // serializer @-forces transition-shaped cues).
    if (!line.startsWith('@') && isTransition(line)) {
      push({ id: id(), kind: 'transition', text: line }); i++; continue;
    }

    if (line.startsWith('(')) {
      // Standalone parenthetical (no cue above it): preserve the kind
      // instead of degrading to action. Non-blank lines directly under
      // it are its orphan dialogue. A '(' line that never closes is
      // ordinary action.
      let par = line; i++;
      while (!par.endsWith(')') && i < lines.length && lines[i].trim() !== '')
        par += '\n' + lines[i++].trim();
      if (par.endsWith(')')) {
        push({ id: id(), kind: 'parenthetical', text: par });
        const dlg: string[] = [];
        while (i < lines.length && (lines[i].trim() !== '' || /^ {2,}$/.test(lines[i]))) {
          dlg.push(/^ {2,}$/.test(lines[i]) ? ''
            : lines[i].trim().replace(/^\\(?=\\*\()/, '')); i++;
        }
        if (dlg.length) push({ id: id(), kind: 'dialogue', text: dlg.join('\n') });
        continue;
      }
      const buf = par.split('\n');
      while (i < lines.length && lines[i].trim() !== '' && !isSceneHeadingText(lines[i].trim()))
        buf.push(lines[i++].trim());
      push({ id: id(), kind: 'action', text: buf.join('\n') });
      continue;
    }

    // Character cue: @forced, or ALL-CAPS line followed by non-blank line.
    const forced = line.startsWith('@');
    const cue = forced ? line.slice(1).trim() : line;
    // Trailing '^' = dual-dialogue flag; '\^' is the serializer's escape
    // for a cue whose name literally ends in '^' (never merges).
    const dual = cue.endsWith('^') && !cue.endsWith('\\^');
    let cueText = (dual ? cue.slice(0, -1).trim() : cue);
    if (cueText.endsWith('\\^')) cueText = cueText.slice(0, -2) + '^';
    const nextRaw = lines[i + 1] ?? '';
    // A two-space line is an explicit blank dialogue line, so a cue
    // followed by one (empty / leading-blank dialogue) is still a cue.
    const next = nextRaw.trim() !== '' || /^ {2,}$/.test(nextRaw) ? 'x' : '';
    if (forced || ((isUpper(cueText) && cueText.length <= 40 && !cueText.endsWith('.'))
        && next !== '')) {
      const { name, extension } = splitCharacterName(cueText);
      i++;
      let parenthetical: string | undefined; const dlg: string[] = [];
      while (i < lines.length && (lines[i].trim() !== '' || /^ {2,}$/.test(lines[i]))) {
        if (/^ {2,}$/.test(lines[i])) { dlg.push(''); i++; continue; } // blank dialogue line
        const l = lines[i].trim();
        if (l.startsWith('(') && dlg.length === 0 && !parenthetical) {
          // Parenthetical may span lines until the closing paren.
          let par = l; i++;
          while (!par.endsWith(')') && i < lines.length && lines[i].trim() !== '')
            par += '\n' + lines[i++].trim();
          parenthetical = par;
          continue;
        }
        // '\(beat)' is the serializer's escape for dialogue that starts
        // with a parenthetical-looking line (see dialogueLines).
        dlg.push(l.replace(/^\\(?=\\*\()/, ''));
        i++;
      }
      // Explicit blank dialogue lines (two-space markers) are kept,
      // including trailing and only-blank: dialogue '' / '\nHello' /
      // 'Hello\n' round-trip instead of vanishing.
      if (dual) {
        // Merge with the preceding character/dialogue block into dualDialogue.
        // Peek first: popping dialogue/parenthetical when no character cue
        // precedes them (orphan dual) used to delete those nodes.
        let j = nodes.length - 1;
        if (nodes[j]?.kind === 'dialogue') j--;
        if (nodes[j]?.kind === 'parenthetical') j--;
        const hasPrevChar = nodes[j]?.kind === 'character';
        const prevDlg = hasPrevChar && nodes[nodes.length - 1]?.kind === 'dialogue'
          ? nodes.pop() : undefined;
        const prevPar = hasPrevChar && nodes[nodes.length - 1]?.kind === 'parenthetical'
          ? nodes.pop() : undefined;
        const prevChar = hasPrevChar ? nodes.pop() : undefined;
        if (prevChar && prevChar.kind === 'character') {
          const p = splitCharacterName(prevChar.text);
          push({ id: id(), kind: 'dualDialogue', text: '',
            left: { character: p.name, extension: p.extension,
                    parenthetical: prevPar?.text, dialogue: prevDlg?.text ?? '' },
            right: { character: name, extension, parenthetical, dialogue: dlg.join('\n') } });
          continue;
        }
      }
      push({ id: id(), kind: 'character', text: cueText.toUpperCase(), extension });
      if (parenthetical) push({ id: id(), kind: 'parenthetical', text: parenthetical });
      if (dlg.length) push({ id: id(), kind: 'dialogue', text: dlg.join('\n') });
      continue;
    }

    // Action: gather until blank line (stopping before a slugline).
    const buf = [line]; i++;
    while (i < lines.length && lines[i].trim() !== '' && !isSceneHeadingText(lines[i].trim()))
      buf.push(lines[i++].trim());
    push({ id: id(), kind: 'action', text: buf.join('\n') });
  }
  return { id: 'doc', titlePage, nodes, pageSize: 'us-letter' };
}

const TITLE_KEYS: [string, string][] = [
  ['title', 'Title'], ['credit', 'Credit'], ['author', 'Author'], ['source', 'Source'],
  ['draftDate', 'Draft date'], ['contact', 'Contact'], ['copyright', 'Copyright'],
  ['notes', 'Notes'],
];
export function serializeFountain(doc: ScriptDocument): string {
  const out: string[] = [];
  const tp = TITLE_KEYS.filter(([k]) => doc.titlePage[k])
    .map(([k, label]) => `${label}: ${doc.titlePage[k]!.replace(/\n/g, '\n   ')}`);
  for (const [k, v] of Object.entries(doc.titlePage))
    // Only keys the title-page grammar can read back; a key like "x:y"
    // would corrupt neighbouring fields on re-parse.
    if (v && !TITLE_KEYS.some(([tk]) => tk === k)
        && /^[A-Za-z][A-Za-z _-]*$/.test(k))
      tp.push(`${k}: ${v.replace(/\n/g, '\n   ')}`);
  if (tp.length) out.push(tp.join('\n'), '');

  const oneLine = (t: string) => t.replace(/\s*\n\s*/g, ' ').trim();
  // Would this action text re-parse as something else (or lose its first
  // character to a forcing marker)? Then force it with '!'.
  // A first body line shaped like 'Key: value' would be eaten as the
  // title page on re-parse when the document has no title page of its
  // own (recognised key, or an unknown key padded by another key line
  // within the parser's 8-line scan). Force such a first action/cue.
  const titleKeyLike = (line: string): boolean =>
    !isTransition(line.trim())
    && /^([A-Za-z][A-Za-z ]*):/.test(line.trim());
  const actionNeedsForce = (text: string, firstBodyLine = false): boolean => {
    const lines = text.split('\n');
    // Empty action, or any blank line (leading/internal/trailing): force
    // with '!' and encode blank lines as two-space markers, or the block
    // vanishes / splits on re-parse.
    if (lines.some(l => l.trim() === '')) return true;
    const first = (lines[0] ?? '').trim();
    if (/^[#=~.!@>(]/.test(first) || first.startsWith('[[') || first.startsWith('/*'))
      return true;
    // '(beat)' action re-parses as parenthetical (+ orphan dialogue).
    if (firstBodyLine && titleKeyLike(first)) return true;
    if (isTransition(first)) return true;
    // A slugline on ANY line ends an unforced action block and re-parses
    // as a scene heading — check every line, not just the first.
    if (lines.some(l => isSceneHeadingText(l.trim()))) return true;
    // Caps first line + a following line reads as character + dialogue.
    if (text.includes('\n') && isUpper(first) && first.length <= 40
        && !first.endsWith('.')) return true;
    return false;
  };
  const forcedActionText = (text: string): string =>
    text.split('\n').map(l => (l.trim() === '' ? '  ' : l)).join('\n');
  const cueNeedsForce = (cue: string, hasDialogueAfter: boolean,
      firstBodyLine = false): boolean =>
    (firstBodyLine && titleKeyLike(cue))
    || !hasDialogueAfter || !isUpper(cue) || cue.length > 40 || cue.endsWith('.')
    || isSceneHeadingText(cue) || isTransition(cue)
    // Marker prefixes would re-parse as another element (or, for '@',
    // be eaten as the forcing marker itself): '@JOHN' needs '@@JOHN'.
    || /^[#=~.!@>(]/.test(cue) || cue.startsWith('[[') || cue.startsWith('/*');
  // A cue literally ending in '^' must not read as the dual flag.
  const escapeCueCaret = (cue: string): string =>
    cue.endsWith('^') ? cue.slice(0, -1) + '\\^' : cue;
  const dialogueLines = (text: string, escapeParen = false): string[] =>
    text.split('\n').map((l, li) => {
      if (l.trim() === '') return '  ';
      // Dialogue whose first line starts with '(' re-parses as a
      // parenthetical; escape it (and double-escape a literal '\(' so
      // the parser's single unescape restores it exactly).
      if (escapeParen && li === 0 && (l.startsWith('(') || l.startsWith('\\(')))
        return '\\' + l;
      return l;
    });

  doc.nodes.forEach((n, idx) => {
    const next = doc.nodes[idx + 1];
    const firstBodyLine = !tp.length && idx === 0;
    switch (n.kind) {
      case 'section': {
        const depth = Number.isFinite(n.depth)
          ? Math.min(6, Math.max(1, Math.floor(n.depth))) : 1;
        const secText = oneLine(n.text);
        out.push('#'.repeat(depth) + (secText ? ` ${secText}` : ''), ''); break;
      }
      case 'synopsis':
        out.push(...n.text.split('\n').map(l => `= ${l}`), ''); break;
      case 'note': out.push(`[[${n.text}]]`, ''); break;
      case 'boneyard': out.push(`/* ${n.text} */`, ''); break;
      case 'pageBreak': out.push('===', ''); break;
      case 'centered':
        out.push(...n.text.split('\n').map(l => `> ${l} <`), ''); break;
      case 'lyric':
        out.push(...n.text.split('\n').map(l => `~${l}`), ''); break;
      case 'sceneHeading': {
        const text = oneLine(n.text).toUpperCase();
        const num = n.sceneNumber ? ` #${n.sceneNumber}#` : '';
        // A heading starting with '.' ('.ANA', '...') cannot take the
        // bare forcing dot: '..ANA' re-parses as action (a second dot
        // cancels the forced heading). '. .ANA' — dot, space, text —
        // reads back as the same heading (desktop parity).
        out.push((isSceneHeadingText(text) ? text
          : `.${text.startsWith('.') ? ' ' : ''}${text}`) + num, ''); break;
      }
      case 'transition': {
        const text = oneLine(n.text).toUpperCase();
        // Bare only when it re-parses as a transition: a marker prefix
        // ('@CUT TO:' is now a forced cue) needs the '>' force instead.
        const bare = isTransition(text) && !/^[#=~.!@>(]/.test(text)
          && !text.startsWith('[[') && !text.startsWith('/*');
        out.push(bare ? text : `> ${text}`, ''); break;
      }
      case 'character': {
        let cue = oneLine(n.text).toUpperCase();
        if (n.extension && !cue.endsWith(n.extension.toUpperCase()))
          cue = `${cue} ${n.extension.toUpperCase()}`;
        const hasDlg = next?.kind === 'dialogue' || next?.kind === 'parenthetical';
        out.push((cueNeedsForce(cue, hasDlg, firstBodyLine) ? '@' : '')
          + escapeCueCaret(cue));
        if (!hasDlg) out.push(''); // lone cue: blank-separate from next block
        break;
      }
      case 'parenthetical': {
        const text = n.text.trim();
        out.push(text.startsWith('(') && text.endsWith(')') ? text : `(${text})`);
        if (next?.kind !== 'dialogue') out.push('');
        break;
      }
      case 'dialogue': {
        const prev = doc.nodes[idx - 1];
        out.push(...dialogueLines(n.text, prev?.kind === 'character'), '');
        break;
      }
      case 'dualDialogue': {
        const side = (b: typeof n.left, caret = '', first = false) => {
          let cue = oneLine(b.character).toUpperCase();
          if (b.extension && !cue.endsWith(b.extension.toUpperCase()))
            cue = `${cue} ${b.extension.toUpperCase()}`;
          const hasDlg = !!(b.dialogue.trim() || b.parenthetical);
          return [
            (cueNeedsForce(cue, hasDlg, first) ? '@' : '')
              + escapeCueCaret(cue) + caret,
            ...(b.parenthetical ? [b.parenthetical] : []),
            ...(b.dialogue
              ? dialogueLines(b.dialogue, !b.parenthetical) : [])];
        };
        out.push(...side(n.left, '', firstBodyLine), '',
          ...side(n.right, ' ^'), '');
        break;
      }
      case 'shot':
        // Fountain has no shot element; forced action at least preserves
        // the text instead of re-parsing as heading/cue/transition.
        out.push('!' + forcedActionText(n.text), ''); break;
      default: {
        const force = actionNeedsForce(n.text, firstBodyLine);
        out.push((force ? '!' : '')
          + (force ? forcedActionText(n.text) : n.text), '');
      }
    }
  });
  // Strip trailing blank separator lines only — trimEnd() would also eat
  // a trailing two-space blank-dialogue/action marker at EOF.
  const body = out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\n+$/, '\n');
  return body.endsWith('\n') ? body : body + '\n';
}
