/**
 * Golden tests: the `dom.seo` analyzers on captures, without a browser
 * (ADR-0018). The document facts are what the capture read on the fixture
 * pages, with each rule checked at its edges: tags the browser rejects,
 * outlines that skip or repeat levels, JSON-LD that does not parse, and the
 * head's hints to search engines.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Capture, type CaptureData } from '../schemas/capture.ts';
import {
  analyzeHeadingOutline,
  analyzePageLanguage,
  analyzePageTitle,
  analyzeSearchMetadata,
  analyzeServerRendered,
  analyzeSharePreview,
  analyzeStructuredData,
  outlineProblems,
  validLanguageTag,
} from './dom-seo.ts';

const stored = Capture.parse(
  JSON.parse(
    readFileSync(new URL('../../../../fixtures/captures/clean-desktop.json', import.meta.url), 'utf8'),
  ),
);

type DocumentFacts = NonNullable<CaptureData['document']>;

/** What the capture read on dom-clean.html. */
const CLEAN: DocumentFacts = {
  lang: 'en',
  title: 'Mugs | Example shop',
  description: 'Stoneware mugs in three colors, dishwasher safe.',
  canonical: ['https://shop.example/mugs'],
  hreflang: [
    { lang: 'pt-BR', href: 'https://shop.example/pt/mugs' },
    { lang: 'x-default', href: 'https://shop.example/mugs' },
  ],
  headings: [
    { level: 1, text: 'Mugs' },
    { level: 2, text: 'Best sellers' },
    { level: 3, text: 'Blue mug' },
    { level: 2, text: 'Specifications' },
  ],
  headingsTotal: 4,
  structuredData: [
    { valid: true, types: ['Product'] },
    { valid: true, types: ['Organization', 'WebSite'] },
  ],
  missingTargets: [],
  fragmentLinks: 3,
  ogImage: 'https://shop.example/img/mugs.jpg',
  serverTextChars: 408,
  renderedTextChars: 399,
};

/** What the capture read on dom-defects.html. */
const DEFECTS: DocumentFacts = {
  canonical: ['https://shop.example/mugs', 'https://shop.example/mugs?ref=home'],
  robots: 'noindex, nofollow',
  hreflang: [{ lang: 'pt_BR', href: 'https://shop.example/pt/mugs' }],
  headings: [
    { level: 1, text: 'Mugs' },
    { level: 1, text: 'Our mugs' },
    { level: 3, text: 'Best sellers' },
    { level: 4, text: 'Blue mug' },
    { level: 2, text: 'Specifications' },
  ],
  headingsTotal: 5,
  structuredData: [
    { valid: false, types: [], error: 'Unexpected token / in JSON at position 76' },
    { valid: true, types: ['Organization', 'WebSite'] },
  ],
  missingTargets: [{ to: '#reviews', name: 'reviews' }],
  fragmentLinks: 3,
};

const capture = (document: DocumentFacts | null, blocked?: CaptureData['blocked']): CaptureData => ({
  // The stored capture predates stage 7: it has no document facts of its own.
  ...stored,
  ...(document ? { document } : {}),
  ...(blocked ? { blocked } : {}),
});

const titles = (analysis: { findings: { title: string }[] }) => analysis.findings.map((f) => f.title);

describe('the clean page', () => {
  it('passes every check', () => {
    const analyses = [
      analyzePageLanguage,
      analyzePageTitle,
      analyzeHeadingOutline,
      analyzeStructuredData,
      analyzeSearchMetadata,
    ];
    for (const analyze of analyses) expect(analyze(capture(CLEAN)).report.status).toBe('passed');
  });

  it('is inconclusive without the document, or when the capture met an obstacle', () => {
    expect(analyzePageTitle(capture(null)).report.status).toBe('inconclusive');
    const blocked = { kind: 'challenge', reason: 'a bot check' };
    expect(analyzeSearchMetadata(capture(CLEAN, blocked)).report.status).toBe('inconclusive');
  });
});

describe('language and title', () => {
  it('fails without lang, and with a tag the browser rejects', () => {
    expect(titles(analyzePageLanguage(capture(DEFECTS)))).toEqual([
      'The document does not declare its language',
    ]);
    expect(titles(analyzePageLanguage(capture({ ...CLEAN, lang: 'pt_BR' })))).toEqual([
      'The document\'s language "pt_BR" is not a valid language tag',
    ]);
  });

  it('reads whether a tag is well formed, as BCP 47 writes it', () => {
    for (const tag of ['en', 'pt-BR', 'zh-Hant-TW', 'es-419']) expect(validLanguageTag(tag), tag).toBe(true);
    // Well-formed, not registered: "english" has the shape of a language subtag, so it passes.
    for (const tag of ['pt_BR', '', 'e', 'en-', '12']) expect(validLanguageTag(tag), tag).toBe(false);
  });

  it('fails without a title', () => {
    const { report, findings } = analyzePageTitle(capture(DEFECTS));
    expect(report.status).toBe('failed');
    expect(findings[0]?.title).toBe('The page has no title');
  });
});

describe('heading outline', () => {
  it('goes to review for two level-1 headings and a skip, never failing', () => {
    const analysis = analyzeHeadingOutline(capture(DEFECTS));
    expect(analysis.report.status).toBe('review');
    expect(titles(analysis)).toEqual([
      'The page has more than one level-1 heading',
      'The heading "Best sellers" skips from level 1 to 3',
    ]);
  });

  it('allows going back up any number of levels, and flags a page with no h1 or no headings', () => {
    expect(
      outlineProblems([
        { level: 1, text: 'A' },
        { level: 2, text: 'B' },
        { level: 3, text: 'C' },
        { level: 2, text: 'D' },
      ]),
    ).toEqual([]);
    expect(outlineProblems([{ level: 2, text: 'A' }]).map((p) => p.title)).toEqual([
      'The page has no level-1 heading',
    ]);
    const none = { ...CLEAN, headings: [], headingsTotal: 0 };
    expect(titles(analyzeHeadingOutline(capture(none)))).toEqual(['The page has no headings']);
  });
});

describe('structured data', () => {
  it('fails on each block that does not parse, quoting the parser', () => {
    const { report, findings } = analyzeStructuredData(capture(DEFECTS));
    expect(report.status).toBe('failed');
    expect(findings.map((f) => f.title)).toEqual(['JSON-LD block 1 does not parse']);
    expect(findings[0]?.description).toContain('Unexpected token / in JSON at position 76');
  });

  it('does not apply to a page without JSON-LD', () => {
    expect(analyzeStructuredData(capture({ ...CLEAN, structuredData: [] })).report.status).toBe(
      'not-applicable',
    );
  });
});

describe('search metadata', () => {
  it('flags noindex, a missing description, two canonicals and an invalid hreflang, for review', () => {
    const analysis = analyzeSearchMetadata(capture(DEFECTS));
    expect(analysis.report.status).toBe('review');
    expect(titles(analysis)).toEqual([
      'The page asks search engines not to index it',
      'The page has no meta description',
      'The page names more than one canonical URL',
      'The language alternate "pt_BR" has an invalid hreflang code',
    ]);
  });

  it('reads robots "none" as noindex, and accepts x-default', () => {
    const none = { ...CLEAN, robots: 'none' };
    expect(titles(analyzeSearchMetadata(capture(none)))).toEqual([
      'The page asks search engines not to index it',
    ]);
    expect(titles(analyzeSearchMetadata(capture({ ...CLEAN, robots: 'index, follow' })))).toEqual([]);
  });
});

describe('share preview', () => {
  it('goes to review without og:image, or with one a platform cannot fetch as written', () => {
    expect(titles(analyzeSharePreview(capture({ ...CLEAN, ogImage: '' })))).toEqual([
      'A shared link to the page shows no preview image',
    ]);
    const relative = analyzeSharePreview(capture({ ...CLEAN, ogImage: '/img/mugs.jpg' }));
    expect(relative.report.status).toBe('review');
    expect(titles(relative)).toEqual(['The preview image is given by a relative URL']);
    expect(titles(analyzeSharePreview(capture({ ...CLEAN, ogImage: 'HTTP://cdn.example/a.png' })))).toEqual(
      [],
    );
  });
});

describe('server-rendered content', () => {
  it('goes to review when the server sends less than a quarter of the text the page shows', () => {
    // What the capture read on app.html: an empty root that scripts fill.
    const analysis = analyzeServerRendered(capture({ ...CLEAN, serverTextChars: 0, renderedTextChars: 676 }));
    expect(analysis.report.status).toBe('review');
    expect(titles(analysis)).toEqual(['The main content appears only after scripts run']);
    expect(analysis.report.measurements?.[0]).toMatchObject({ value: 0, unit: '%' });
    const quarter = analyzeServerRendered(
      capture({ ...CLEAN, serverTextChars: 250, renderedTextChars: 1000 }),
    );
    expect(quarter.report.status).toBe('passed');
  });

  it('does not apply to a page with little text, and is inconclusive without the server HTML', () => {
    expect(
      analyzeServerRendered(capture({ ...CLEAN, serverTextChars: 0, renderedTextChars: 299 })).report.status,
    ).toBe('not-applicable');
    expect(analyzeServerRendered(capture({ ...DEFECTS })).report.status).toBe('inconclusive');
  });
});
