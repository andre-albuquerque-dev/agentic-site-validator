/** What Claude is told to write in: each language a run can ask for, by its name in a prompt. */
import type { Language } from '../schemas/messages.ts';

export const LANGUAGE_NAMES: Readonly<Record<Language, string>> = {
  pt: 'Brazilian Portuguese',
  en: 'English',
};
