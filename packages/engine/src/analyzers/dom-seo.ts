/**
 * The analyzers of the dom agent's `dom.seo` scenario (docs/CHECKS.md, DOM;
 * seo, search-visibility, semantic-html-aria): the document's language and
 * title, its heading outline, its JSON-LD and what it tells search engines.
 * Each reads capture A's `document`, never a live page.
 */
import { requireCheck, type CheckDefinition } from '../checks/catalog.ts';
import type { CaptureData } from '../schemas/capture.ts';
import type { Evidence } from '../schemas/contract.ts';
import type { Analysis } from './confirm.ts';
import { conclude, inconclusive, note, notApplicable, obstructed, type Problem } from './conclude.ts';

const checks = {
  language: requireCheck('dom.page-language'),
  title: requireCheck('dom.page-title'),
  outline: requireCheck('dom.heading-outline'),
  structured: requireCheck('dom.structured-data'),
  search: requireCheck('dom.search-metadata'),
};

type DocumentFacts = NonNullable<CaptureData['document']>;

const head = (css: string, snippet?: string): Evidence => ({
  kind: 'selector',
  selector: css,
  ...(snippet ? { snippet } : {}),
});

/** The capture's document facts, or the result when the check cannot be judged without them. */
function documentOf(check: CheckDefinition, capture: CaptureData): DocumentFacts | Analysis {
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  return (
    capture.document ?? inconclusive(check, capture, `capture ${capture.id} could not read the document`)
  );
}

const isAnalysis = (value: DocumentFacts | Analysis): value is Analysis => 'report' in value;

/**
 * Whether a language tag is well formed (BCP 47), as the browser's Intl reads
 * it. Its shape only: a tag shaped like a language that the IANA registry
 * lacks, such as "english", passes.
 */
export function validLanguageTag(tag: string): boolean {
  try {
    return Intl.getCanonicalLocales(tag).length === 1;
  } catch {
    return false;
  }
}

export function analyzePageLanguage(capture: CaptureData): Analysis {
  const check = checks.language;
  const doc = documentOf(check, capture);
  if (isAnalysis(doc)) return doc;
  const lang = doc.lang?.trim() ?? '';
  const problems: Problem[] = [];
  if (lang === '') {
    problems.push({
      title: 'The document does not declare its language',
      description:
        "Without lang on the html element, screen readers read the page with the user's default voice and pronunciation, and browsers cannot offer the right translation or hyphenation.",
      recommendation: 'Add the language to the html element, such as <html lang="pt-BR">.',
      evidence: [head('html')],
    });
  } else if (!validLanguageTag(lang)) {
    problems.push({
      title: `The document's language "${lang}" is not a valid language tag`,
      description:
        'Assistive technology and browsers ignore a tag they cannot read, as if the page declared none.',
      recommendation:
        'Write it as BCP 47 asks: language, then region, joined by a hyphen, such as pt-BR or en-US.',
      evidence: [head('html', `<html lang="${lang}">`)],
    });
  }
  return conclude(check, capture, { problems });
}

export function analyzePageTitle(capture: CaptureData): Analysis {
  const check = checks.title;
  const doc = documentOf(check, capture);
  if (isAnalysis(doc)) return doc;
  const problems: Problem[] = doc.title
    ? []
    : [
        {
          title: 'The page has no title',
          description:
            'The title is what a tab, a bookmark, a search result and a screen reader announce first. Without one, users cannot tell this page from the others they have open.',
          recommendation:
            'Give the page a <title> that says what it is, then the site, such as "Blue mug | Example shop".',
          evidence: [head('head > title')],
        },
      ];
  return conclude(check, capture, { problems });
}

/** The headings that break the outline: a page with no level-1 heading, more than one, and each skip going down. */
export function outlineProblems(headings: DocumentFacts['headings']): Problem[] {
  const problems: Problem[] = [];
  const ones = headings.filter((h) => h.level === 1);
  if (ones.length === 0) {
    problems.push({
      title: 'The page has no level-1 heading',
      description: 'Screen reader users jump to the h1 to learn what the page is about; here they find none.',
      recommendation: "Mark the page's main title as an h1.",
      evidence: [head('h1')],
    });
  }
  if (ones.length > 1) {
    problems.push({
      title: 'The page has more than one level-1 heading',
      description: `Its level-1 headings are ${ones.map((h) => `"${h.text}"`).join(', ')}: users and search engines cannot tell which is the page's title.`,
      recommendation: 'Keep one h1 for what the page is about, and make the others h2.',
      evidence: [head('h1')],
    });
  }
  let previous = 0;
  for (const { level, text } of headings) {
    if (previous > 0 && level > previous + 1) {
      problems.push({
        title: `The heading "${text}" skips from level ${String(previous)} to ${String(level)}`,
        description:
          'A skipped level suggests a section is missing, and users who move by headings lose the structure.',
        recommendation: `Make it an h${String(previous + 1)}, and style it with CSS if it must look smaller.`,
        evidence: [head(`h${String(level)}`, text)],
      });
    }
    previous = level;
  }
  return problems;
}

export function analyzeHeadingOutline(capture: CaptureData): Analysis {
  const check = checks.outline;
  const doc = documentOf(check, capture);
  if (isAnalysis(doc)) return doc;
  if (doc.headingsTotal === 0) {
    const problems: Problem[] = [
      {
        title: 'The page has no headings',
        description:
          'Users who move through a page by its headings, as most screen reader users do, find nothing to move by.',
        recommendation: 'Mark the page title as an h1 and each section title as an h2 or below.',
        evidence: [head('h1, h2, h3')],
      },
    ];
    return conclude(check, capture, { problems });
  }
  return conclude(check, capture, {
    problems: outlineProblems(doc.headings),
    measurements: [{ name: 'headings', value: doc.headingsTotal, unit: 'count' }],
  });
}

export function analyzeStructuredData(capture: CaptureData): Analysis {
  const check = checks.structured;
  const doc = documentOf(check, capture);
  if (isAnalysis(doc)) return doc;
  if (doc.structuredData.length === 0) return notApplicable(check, capture, 'the page has no JSON-LD');
  const problems = doc.structuredData.flatMap(({ valid, error }, i): Problem[] =>
    valid
      ? []
      : [
          {
            title: `JSON-LD block ${String(i + 1)} does not parse`,
            description: `Search engines skip a block they cannot parse, with every rich result it would give. The parser said: ${error ?? 'invalid JSON'}.`,
            recommendation:
              'Fix the JSON: no comments, no trailing commas, double quotes around names. Then test the page with the Schema Markup Validator.',
            evidence: [head(`script[type="application/ld+json"]:nth-of-type(${String(i + 1)})`)],
          },
        ],
  );
  return conclude(check, capture, {
    problems,
    measurements: [{ name: 'JSON-LD blocks', value: doc.structuredData.length, unit: 'count' }],
  });
}

const NOINDEX = /\b(noindex|none)\b/i;

/** What the head tells search engines that keeps the page out, or shows it badly (seo). */
export function searchProblems(doc: DocumentFacts): Problem[] {
  const problems: Problem[] = [];
  if (doc.robots && NOINDEX.test(doc.robots)) {
    problems.push({
      title: 'The page asks search engines not to index it',
      description: `Its robots meta tag says "${doc.robots}": the page will not show in search results. That is right for a private or duplicate page, and a costly mistake on any other.`,
      recommendation:
        'Remove noindex if the page should be found; keep it only where hiding the page is the intent.',
      evidence: [head('meta[name="robots"]', doc.robots)],
    });
  }
  if (!doc.description) {
    problems.push({
      title: 'The page has no meta description',
      description: 'Search engines then build the snippet under the result from text they pick on the page.',
      recommendation: 'Add a <meta name="description"> that sums up the page in one or two sentences.',
      evidence: [head('meta[name="description"]')],
    });
  }
  if (doc.canonical.length > 1) {
    problems.push({
      title: 'The page names more than one canonical URL',
      description: `It declares ${doc.canonical.join(' and ')}. Google ignores every canonical hint when a page gives several.`,
      recommendation: 'Keep one <link rel="canonical">, with the absolute URL of the version to index.',
      evidence: [head('link[rel="canonical"]'), note(doc.canonical.join('\n'))],
    });
  }
  const invalid = doc.hreflang.filter(
    (alt) => alt.lang.toLowerCase() !== 'x-default' && !validLanguageTag(alt.lang),
  );
  for (const alt of invalid) {
    problems.push({
      title: `The language alternate "${alt.lang}" has an invalid hreflang code`,
      description:
        'Search engines ignore an alternate whose code they cannot read, and may show the wrong language version.',
      recommendation:
        'Use a language code with an optional region, joined by a hyphen, such as pt-BR, or x-default.',
      evidence: [head(`link[hreflang="${alt.lang}"]`, alt.href)],
    });
  }
  return problems;
}

export function analyzeSearchMetadata(capture: CaptureData): Analysis {
  const check = checks.search;
  const doc = documentOf(check, capture);
  if (isAnalysis(doc)) return doc;
  return conclude(check, capture, { problems: searchProblems(doc) });
}
