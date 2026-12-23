/** The words in use, for every component: `useCopy()` (ADR-0044). */
import { createContext, use, useEffect, useMemo, type ReactNode } from 'react';
import { formatOf, type Format } from '../lib/format.ts';
import { LANG_TAG } from './language.ts';
import type { CheckCopy, Copy, Language } from './types.ts';

export interface Words extends Copy {
  format: Format;
  /** A criterion's words; undefined for one this version of the catalog no longer has. */
  check: (checkId: string) => CheckCopy | undefined;
  /** Changes the app's language; absent in the exported report, which has one. */
  setLanguage?: (language: Language) => void;
}

const WordsContext = createContext<Words | undefined>(undefined);

export function useCopy(): Words {
  const words = use(WordsContext);
  if (!words) throw new Error('useCopy needs a CopyProvider above it');
  return words;
}

export function CopyProvider({
  copy,
  setLanguage,
  children,
}: {
  copy: Copy;
  setLanguage?: (language: Language) => void;
  children: ReactNode;
}) {
  const words = useMemo(
    (): Words => ({
      ...copy,
      format: formatOf(copy),
      check: (checkId) => copy.checks[checkId],
      ...(setLanguage ? { setLanguage } : {}),
    }),
    [copy, setLanguage],
  );
  return <WordsContext value={words}>{children}</WordsContext>;
}

/** Names the document after the screen, in the language of the screen. */
export function useDocument(title: string): void {
  const { language, ui } = useCopy();
  useEffect(() => {
    document.documentElement.lang = LANG_TAG[language];
    document.title = title;
    document.querySelector('meta[name="description"]')?.setAttribute('content', ui.meta.description);
  }, [language, title, ui]);
}
