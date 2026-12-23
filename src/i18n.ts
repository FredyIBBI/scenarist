// UI/report/export localisation: English + Romanian (proper diacritics
// ă â î ș ț). Flat dotted keys; both catalogs carry identical key sets
// (enforced by the Record<MessageKey,string> type and by tests).
// Interpolation: {name} placeholders filled from params; a missing param
// leaves the placeholder visible rather than printing "undefined".
// Fallback chain in t(): requested locale -> en -> the key itself.
import type { ElementKind } from './types.ts';

export type Locale = 'en' | 'ro';
export const LOCALES: readonly Locale[] = ['en', 'ro'];
export const DEFAULT_LOCALE: Locale = 'en';

export function isLocale(v: unknown): v is Locale {
  return v === 'en' || v === 'ro';
}

const en = {
  // Screenplay element names
  'element.sceneHeading': 'Scene Heading',
  'element.action': 'Action',
  'element.character': 'Character',
  'element.parenthetical': 'Parenthetical',
  'element.dialogue': 'Dialogue',
  'element.dualDialogue': 'Dual Dialogue',
  'element.transition': 'Transition',
  'element.shot': 'Shot',
  'element.centered': 'Centered',
  'element.lyric': 'Lyric',
  'element.section': 'Section',
  'element.synopsis': 'Synopsis',
  'element.pageBreak': 'Page Break',
  'element.note': 'Note',
  'element.boneyard': 'Boneyard',
  // Project / file
  'ui.untitled': 'Untitled',
  'ui.newProject': 'New Project',
  'ui.open': 'Open',
  'ui.save': 'Save',
  'ui.saveAs': 'Save As',
  'ui.import': 'Import',
  'ui.exportPdf': 'Export PDF',
  'ui.exportFountain': 'Export Fountain',
  'ui.exportFdx': 'Export Final Draft (.fdx)',
  'ui.undo': 'Undo',
  'ui.redo': 'Redo',
  'ui.find': 'Find',
  'ui.replace': 'Replace',
  'ui.settings': 'Settings',
  'ui.search': 'Search',
  'ui.noResults': 'No results',
  'ui.delete': 'Delete',
  'ui.duplicate': 'Duplicate',
  'ui.rename': 'Rename',
  'ui.close': 'Close',
  'ui.cancel': 'Cancel',
  'ui.confirm': 'Confirm',
  'ui.titlePage': 'Title Page',
  'ui.author': 'Author',
  'ui.draftDate': 'Draft date',
  'ui.draft': 'Draft',
  // Structure / production
  'ui.scene': 'Scene',
  'ui.scenes': 'Scenes',
  'ui.page': 'Page',
  'ui.pages': 'Pages',
  'ui.pageOf': 'Page {page} of {total}',
  'ui.character': 'Character',
  'ui.characters': 'Characters',
  'ui.location': 'Location',
  'ui.locations': 'Locations',
  'ui.shotList': 'Shot List',
  'ui.breakdown': 'Breakdown',
  'ui.schedule': 'Schedule',
  'ui.budget': 'Budget',
  'ui.callSheet': 'Call Sheet',
  'ui.revision': 'Revision',
  'ui.revisions': 'Revisions',
  'ui.snapshot': 'Snapshot',
  'ui.snapshots': 'Snapshots',
  'ui.comment': 'Comment',
  'ui.comments': 'Comments',
  'ui.outline': 'Outline',
  'ui.corkboard': 'Corkboard',
  'ui.beatBoard': 'Beat Board',
  'ui.cast': 'Cast',
  'ui.props': 'Props',
  'ui.wardrobe': 'Wardrobe',
  'ui.interior': 'Interior',
  'ui.exterior': 'Exterior',
  'ui.day': 'Day',
  'ui.night': 'Night',
  'ui.locked': 'Locked',
  'ui.omitted': 'Omitted',
  'ui.continued': '(continued)',
  'ui.more': '(MORE)',
  'ui.contd': "(CONT'D)",
  'ui.total': 'Total',
  'ui.subtotal': 'Subtotal',
  'ui.date': 'Date',
  // Reports / statistics
  'report.reports': 'Reports',
  'report.statistics': 'Statistics',
  'report.scenesCount': '{count} scenes',
  'report.wordsCount': '{count} words',
  'report.dialogueShare': 'Dialogue share',
  'report.actionShare': 'Action share',
  'report.estimatedRuntime': 'Estimated runtime',
  'report.averageSceneLength': 'Average scene length',
  'report.speakingCharacters': 'Speaking characters',
  'report.locationsCount': '{count} locations',
} as const;

export type MessageKey = keyof typeof en;

const ro: Record<MessageKey, string> = {
  'element.sceneHeading': 'Titlu de scenă',
  'element.action': 'Acțiune',
  'element.character': 'Personaj',
  'element.parenthetical': 'Paranteză',
  'element.dialogue': 'Dialog',
  'element.dualDialogue': 'Dialog dublu',
  'element.transition': 'Tranziție',
  'element.shot': 'Cadru',
  'element.centered': 'Centrat',
  'element.lyric': 'Versuri',
  'element.section': 'Secțiune',
  'element.synopsis': 'Sinopsis',
  'element.pageBreak': 'Salt de pagină',
  'element.note': 'Notă',
  'element.boneyard': 'Scene șterse',
  'ui.untitled': 'Fără titlu',
  'ui.newProject': 'Proiect nou',
  'ui.open': 'Deschide',
  'ui.save': 'Salvează',
  'ui.saveAs': 'Salvează ca',
  'ui.import': 'Importă',
  'ui.exportPdf': 'Exportă PDF',
  'ui.exportFountain': 'Exportă Fountain',
  'ui.exportFdx': 'Exportă Final Draft (.fdx)',
  'ui.undo': 'Anulează',
  'ui.redo': 'Refă',
  'ui.find': 'Caută',
  'ui.replace': 'Înlocuiește',
  'ui.settings': 'Setări',
  'ui.search': 'Căutare',
  'ui.noResults': 'Niciun rezultat',
  'ui.delete': 'Șterge',
  'ui.duplicate': 'Duplică',
  'ui.rename': 'Redenumește',
  'ui.close': 'Închide',
  'ui.cancel': 'Renunță',
  'ui.confirm': 'Confirmă',
  'ui.titlePage': 'Pagină de titlu',
  'ui.author': 'Autor',
  'ui.draftDate': 'Data versiunii',
  'ui.draft': 'Versiune de lucru',
  'ui.scene': 'Scenă',
  'ui.scenes': 'Scene',
  'ui.page': 'Pagină',
  'ui.pages': 'Pagini',
  'ui.pageOf': 'Pagina {page} din {total}',
  'ui.character': 'Personaj',
  'ui.characters': 'Personaje',
  'ui.location': 'Locație',
  'ui.locations': 'Locații',
  'ui.shotList': 'Listă de cadre',
  'ui.breakdown': 'Descompunere',
  'ui.schedule': 'Program de filmare',
  'ui.budget': 'Buget',
  'ui.callSheet': 'Foaie de chemare',
  'ui.revision': 'Revizie',
  'ui.revisions': 'Revizii',
  'ui.snapshot': 'Instantaneu',
  'ui.snapshots': 'Instantanee',
  'ui.comment': 'Comentariu',
  'ui.comments': 'Comentarii',
  'ui.outline': 'Structură',
  'ui.corkboard': 'Panou de scene',
  'ui.beatBoard': 'Panou de momente',
  'ui.cast': 'Distribuție',
  'ui.props': 'Recuzită',
  'ui.wardrobe': 'Costume',
  'ui.interior': 'Interior',
  'ui.exterior': 'Exterior',
  'ui.day': 'Zi',
  'ui.night': 'Noapte',
  'ui.locked': 'Blocat',
  'ui.omitted': 'Omisă',
  'ui.continued': '(continuare)',
  'ui.more': '(CONTINUARE)',
  'ui.contd': '(CONT.)',
  'ui.total': 'Total',
  'ui.subtotal': 'Subtotal',
  'ui.date': 'Dată',
  'report.reports': 'Rapoarte',
  'report.statistics': 'Statistici',
  'report.scenesCount': '{count} scene',
  'report.wordsCount': '{count} cuvinte',
  'report.dialogueShare': 'Pondere dialog',
  'report.actionShare': 'Pondere acțiune',
  'report.estimatedRuntime': 'Durată estimată',
  'report.averageSceneLength': 'Lungime medie a scenei',
  'report.speakingCharacters': 'Personaje care vorbesc',
  'report.locationsCount': '{count} locații',
};

export const catalogs: Record<Locale, Record<MessageKey, string>> = { en, ro };

export type TranslateParams = Record<string, string | number>;

/** Translate `key` for `locale`, interpolating {name} placeholders.
 *  Fallback: locale catalog -> en catalog -> key itself. */
export function t(locale: Locale, key: MessageKey | string, params?: TranslateParams): string {
  const ownStr = (cat: Record<string, string> | undefined): string | undefined => {
    if (!cat || !Object.prototype.hasOwnProperty.call(cat, key)) return undefined;
    const v = cat[key];
    return typeof v === 'string' ? v : undefined;
  };
  const cat = Object.prototype.hasOwnProperty.call(catalogs, locale)
    ? catalogs[locale] as Record<string, string> : undefined;
  const template = ownStr(cat)
    ?? ownStr(catalogs[DEFAULT_LOCALE] as Record<string, string>)
    ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name)
      ? String(params[name]) : whole);
}

/** A t() bound to one locale. */
export function createTranslator(locale: Locale) {
  return (key: MessageKey | string, params?: TranslateParams): string =>
    t(locale, key, params);
}

/** Localised name of a screenplay element kind. */
export function elementName(locale: Locale, kind: ElementKind): string {
  return t(locale, `element.${kind}`);
}

/** Completeness check: for each catalog, the keys present in some other
 *  catalog but missing (or empty) in it. Empty arrays = complete. */
export function missingKeys(
  cats: Record<string, Record<string, string>> = catalogs,
): Record<string, string[]> {
  const union = new Set<string>();
  for (const cat of Object.values(cats)) for (const k of Object.keys(cat)) union.add(k);
  const out: Record<string, string[]> = {};
  for (const [locale, cat] of Object.entries(cats)) {
    Object.defineProperty(out, locale, {
      value: [...union].filter(k =>
        !Object.prototype.hasOwnProperty.call(cat, k) || !cat[k]).sort(),
      writable: true, enumerable: true, configurable: true });
  }
  return out;
}

const INTL_LOCALE: Record<Locale, string> = { en: 'en-US', ro: 'ro-RO' };

export function formatNumber(
  locale: Locale, value: number, options?: Intl.NumberFormatOptions,
): string {
  return new Intl.NumberFormat(
    Object.prototype.hasOwnProperty.call(INTL_LOCALE, locale)
      ? INTL_LOCALE[locale] : INTL_LOCALE[DEFAULT_LOCALE], options).format(value);
}

export function formatDate(
  locale: Locale, date: Date | number | string, options?: Intl.DateTimeFormatOptions,
): string {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return ''; // invalid date: render nothing, never crash UI
  return new Intl.DateTimeFormat(
    Object.prototype.hasOwnProperty.call(INTL_LOCALE, locale)
      ? INTL_LOCALE[locale] : INTL_LOCALE[DEFAULT_LOCALE], options).format(d);
}
