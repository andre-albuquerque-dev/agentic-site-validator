/** Which language the app speaks, and its words, loaded one language at a time (ADR-0044). */
import { LANGUAGES, type Copy, type Language } from './types.ts';

const STORED = 'asv.language';

/** The value of the document's `lang`. */
export const LANG_TAG: Readonly<Record<Language, string>> = { pt: 'pt-BR', en: 'en' };

const known = (tag: string): Language | undefined =>
  LANGUAGES.find((language) => tag.toLowerCase().split('-')[0] === language);

/** What the visitor chose before, else the first of the browser's languages the app has, else English. */
export function preferredLanguage(stored: string | null, browser: readonly string[]): Language {
  return [stored ?? '', ...browser].map(known).find((language) => language !== undefined) ?? 'en';
}

/** Storage can be off, as in a private window: the browser's language still answers. */
export function storedLanguage(): string | null {
  try {
    return localStorage.getItem(STORED);
  } catch {
    return null;
  }
}

export function rememberLanguage(language: Language): void {
  try {
    localStorage.setItem(STORED, language);
  } catch {
    // The choice lasts for this page.
  }
}

export async function loadCopy(language: Language): Promise<Copy> {
  const { copy } = await (language === 'pt' ? import('./copy.pt.ts') : import('./copy.en.ts'));
  return copy;
}
