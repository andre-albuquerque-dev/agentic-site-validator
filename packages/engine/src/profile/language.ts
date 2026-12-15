/**
 * The page's languages (docs/SCENARIOS.md, site profile): the `lang` attribute
 * it declares, the language its visible text is written in, and the languages
 * of the alternate versions it links to. WCAG 2.2 SC 3.1.1 asks for a declared
 * language that matches the content, so the profile keeps the declared and the
 * read language apart: a page that declares English and reads as Portuguese is
 * a finding for the dom agent, and either language can load a skill.
 */
import type { PageLanguage, ProfileEvidence } from '../schemas/contract.ts';

/**
 * Frequent function words per language. A word listed for two languages says
 * nothing, so only the words of exactly one list count: the lists repeat shared
 * words on purpose, such as `que` or `mais`, to take them out. `com` is left
 * out: it is common in Portuguese, but also in every domain name in the text.
 */
const COMMON_WORDS: Readonly<Record<string, string>> = {
  en: 'the and of to is that for with are this you your from have not be by we our will can it on at which they their has been more all about there what would when also into only other how these its than then i a as do was an in',
  pt: 'não que uma um para os as do da dos das em no na nos nas por mais como você seu sua são é está ao aos à também isso este esta pelo pela entre mas ou se já muito quando sem sobre até foi ser tem há nós eles ela ele onde e o a',
  es: 'el la los las del que con una un para por es en se no más como pero su sus al lo este esta también usted son está muy hay ya y sin sobre hasta fue ser tiene nosotros ellos ella él donde cuando o entre desde esto mas nos ha a',
  fr: 'le la les des et est une un pour dans que qui pas sur par plus avec du au aux ce cette sont vous nous votre mais ou être on il elle ils ne se en sa son ses été aussi comme très sans où quand entre à non',
  de: 'der die und das ist nicht mit den ein eine zu von für auf auch sich dem des im es wir sie werden oder bei sind aus ich du wie nach um über noch nur kann hat wird war einen einem dass aber als in also was will an da',
  it: 'il che non per una un sono con della del delle degli gli le più anche come nel nella alla questo questa ma si è al dei sul essere ha hanno tra fra molto quando dove se la lo i e o in di da a',
};

/** Each word that belongs to one language only, mapped to it. */
const MARKERS: ReadonlyMap<string, string> = (() => {
  const owners = new Map<string, Set<string>>();
  for (const [language, list] of Object.entries(COMMON_WORDS)) {
    for (const word of list.split(' ')) owners.set(word, (owners.get(word) ?? new Set()).add(language));
  }
  return new Map(
    [...owners].flatMap(([word, languages]) =>
      languages.size === 1 ? [[word, [...languages][0] ?? '']] : [],
    ),
  );
})();

/** Words read from the text: enough for a paragraph or two. */
const MAX_WORDS = 600;
/** The leading language needs this many common words, and twice the runner-up's. */
const MIN_HITS = 8;
const MIN_RATIO = 2;

export interface TextLanguage {
  /** The primary language subtag, such as `pt`. */
  language: string;
  hits: number;
  words: number;
}

/** The language most of the text is written in, or undefined when the text is too short or mixed to tell. */
export function textLanguage(text: string): TextLanguage | undefined {
  const words = (text.toLowerCase().match(/\p{L}+/gu) ?? []).slice(0, MAX_WORDS);
  const hits = new Map<string, number>();
  for (const word of words) {
    const language = MARKERS.get(word);
    if (language) hits.set(language, (hits.get(language) ?? 0) + 1);
  }
  const [best, second] = [...hits].sort((a, b) => b[1] - a[1]);
  if (!best || best[1] < MIN_HITS || (second && best[1] < second[1] * MIN_RATIO)) return undefined;
  return { language: best[0], hits: best[1], words: words.length };
}

/** A language tag in canonical BCP 47 form, such as `pt-BR` for `pt_br`; undefined when it is not a valid tag. */
export function canonicalTag(tag: string | undefined): string | undefined {
  const trimmed = tag?.trim().replaceAll('_', '-');
  if (!trimmed) return undefined;
  try {
    return Intl.getCanonicalLocales(trimmed)[0];
  } catch {
    return undefined;
  }
}

/** The primary language subtag of a tag, such as `pt` for `pt-BR`. */
export const primaryLanguage = (tag: string): string => (tag.split('-')[0] ?? tag).toLowerCase();

const NAMES = new Intl.DisplayNames(['en'], { type: 'language' });
const nameOf = (language: string): string => NAMES.of(language) ?? language;

/** What the page says about its languages. */
export interface LanguageSignals {
  /** The root element's `lang` attribute, as written. */
  lang: string | undefined;
  /** `hreflang` values of alternate links, as written. */
  hreflangs: readonly string[];
  /** The start of the visible text. */
  text: string;
}

/** The profile's languages, each with its evidence. */
export function languageOf({ lang, hreflangs, text }: LanguageSignals): {
  language: PageLanguage;
  evidence: ProfileEvidence[];
} {
  const declared = canonicalTag(lang);
  const read = textLanguage(text);
  const alternates = [
    ...new Set(
      hreflangs.filter((h) => h.trim().toLowerCase() !== 'x-default').flatMap((h) => canonicalTag(h) ?? []),
    ),
  ];
  const quoted = JSON.stringify((lang ?? '').slice(0, 40));
  const evidence: ProfileEvidence[] = [
    {
      subject: 'language:declared',
      signal:
        lang === undefined
          ? 'the html element has no lang attribute'
          : `lang=${quoted} on the html element${declared ? '' : ', which is not a valid language tag'}`,
    },
    {
      subject: 'language:text',
      signal: read
        ? `${read.hits} of ${read.words} words are common ${nameOf(read.language)} words`
        : 'the visible text is too short or too mixed to tell its language',
    },
    ...(alternates.length > 0
      ? [{ subject: 'language:alternates', signal: `hreflang links to ${alternates.join(', ')}` }]
      : []),
  ];
  return {
    language: {
      ...(declared ? { declared } : {}),
      ...(read ? { text: read.language } : {}),
      alternates,
    },
    evidence,
  };
}
