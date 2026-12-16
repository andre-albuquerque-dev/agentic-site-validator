/**
 * Golden tests: the visual analyzers on captures, without a browser
 * (ADR-0018). Each case is a capture with its images or visual facts
 * replaced, so every rule is checked at its edges: what counts as broken,
 * each kind of rendering bug and where it is content, the strength of an
 * error message's context, and how prices are read.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { amountOf } from '../capture/visible-text.ts';
import { Capture, type CaptureData } from '../schemas/capture.ts';
import {
  analyzeClipped,
  analyzeCovered,
  analyzeErrorMessages,
  analyzeImages,
  analyzeLazyMedia,
  analyzePriceFormat,
  analyzePrices,
  analyzeTextRenders,
  decimalSeparator,
} from './visual.ts';

const stored = Capture.parse(
  JSON.parse(
    readFileSync(new URL('../../../../fixtures/captures/clean-desktop.json', import.meta.url), 'utf8'),
  ),
);

type Visual = NonNullable<CaptureData['visual']>;
type Image = CaptureData['layout']['images'][number];

const EMPTY: Visual = {
  media: [],
  mediaTotal: 0,
  texts: [],
  clipped: [],
  covered: [],
  coveredTested: 0,
  prices: [],
};

/** The stored capture with its images, requests and visual facts replaced. */
const capture = ({
  images = [],
  requests = [],
  visual = {},
}: { images?: Image[]; requests?: CaptureData['requests']; visual?: Partial<Visual> } = {}): CaptureData => ({
  ...stored,
  layout: { ...stored.layout, images },
  requests,
  visual: { ...EMPTY, ...visual },
  marks: { scroll: 3 },
});
const blocked: CaptureData = { ...capture(), blocked: { kind: 'bot-challenge', reason: 'a challenge page' } };

const img = (selector: string, flags: Partial<Image> = {}): Image => ({
  src: `https://shop.example/${selector.slice(1)}.jpg`,
  complete: true,
  naturalWidth: 0,
  naturalHeight: 0,
  x: 0,
  y: 0,
  width: 300,
  height: 150,
  selector,
  ...flags,
});
const get = (url: string, status: number) => ({ method: 'GET', url, resourceType: 'image', status });

const text = (selector: string, value: string, flags: Partial<Visual['texts'][number]> = {}) => ({
  text: value,
  selector,
  context: 'main' as const,
  blockChars: value.length,
  ...flags,
});
const price = (selector: string, value: string, flags: Partial<Visual['prices'][number]> = {}) => ({
  text: value,
  selector,
  ...flags,
});

describe('broken media', () => {
  it('reports a broken image with its request, and a decorative one as minor', () => {
    const { report, findings } = analyzeImages(
      capture({
        images: [img('#hero'), img('#deco', { decorative: true, width: 24, height: 24 })],
        requests: [get('https://shop.example/hero.jpg', 404)],
      }),
    );
    expect(report.status).toBe('failed');
    expect(findings.map((f) => [f.title, f.severity])).toEqual([
      ['The image #hero does not load', 'major'],
      ['The image #deco does not load', 'minor'],
    ]);
    expect(findings[0]?.description).toContain('answered HTTP 404');
    expect(findings[0]?.evidence).toContainEqual(expect.objectContaining({ kind: 'request', status: 404 }));
    expect(findings[1]?.description).toContain('could not decode');
  });

  it('leaves out tracking pixels, hidden and off-screen images, lazy placeholders and what the proxy refused', () => {
    const { report, findings } = analyzeImages(
      capture({
        images: [
          img('#pixel', { width: 1, height: 1 }),
          img('#hidden', { hidden: true }),
          img('#slide', { offscreen: true }),
          img('#lazy', { lazy: 'script', pending: true }),
          img('#loading', { complete: false }),
          img('#loaded', { naturalWidth: 600 }),
          img('#refused'),
        ],
        requests: [
          { ...get('https://shop.example/refused.jpg', 0), failure: 'net::ERR_TUNNEL', refusal: 'private' },
        ],
      }),
    );
    expect(findings).toEqual([]);
    expect(report.status).toBe('passed');
  });

  it('reports backgrounds and posters by size, and icons as minor', () => {
    const media = (kind: Visual['media'][number]['kind'], selector: string, size: number) => ({
      kind,
      url: kind === 'icon' ? '#icon-cart' : `https://shop.example${selector.slice(1)}.jpg`,
      failed: kind === 'icon' ? 'no element has this id' : 'HTTP 404',
      selector,
      x: 0,
      y: 0,
      width: size,
      height: size,
    });
    const { findings, report } = analyzeImages(
      capture({
        visual: {
          media: [
            media('background', '#banner', 300),
            media('background', '#dot', 20),
            media('poster', '#promo', 200),
            media('icon', '#cart', 24),
          ],
          mediaTotal: 6,
        },
      }),
    );
    expect(findings.map((f) => [f.title, f.severity])).toEqual([
      ['The background image of #banner does not load', 'major'],
      ['The background image of #dot does not load', 'minor'],
      ['The video poster of #promo does not load', 'major'],
      ['The icon of #cart does not load', 'minor'],
    ]);
    expect(findings[3]?.description).toContain('no element in the page defines');
    expect(report.measurements).toContainEqual(expect.objectContaining({ name: 'broken icons', value: 1 }));
    expect(report.measurements).toContainEqual(expect.objectContaining({ name: 'broken images', value: 3 }));
  });

  it('is inconclusive on a blocked capture', () => {
    expect(analyzeImages(blocked).report.status).toBe('inconclusive');
  });
});

describe('rendering bugs in visible text', () => {
  const texts = [
    text('#total', 'Total: NaN'),
    text('#greeting', 'Hello, undefined!'),
    text('#template', 'Welcome back, {{user.name}}'),
    text('#key', 'home.hero.subtitle'),
    text('#city', 'Ships from SÃ£o Paulo'),
    text('#promo', 'Promo��o'),
    text('#todo', 'TODO', { context: 'heading' }),
  ];

  it('names each kind of bug', () => {
    const { report, findings } = analyzeTextRenders(capture({ visual: { texts } }), 'store');
    expect(report.status).toBe('failed');
    expect(findings.map((f) => f.title)).toEqual([
      '#total shows a value the code never rendered',
      '#greeting shows a value the code never rendered',
      '#template shows template syntax',
      '#key shows a message key',
      '#city shows garbled characters',
    ]);
    // Five findings at most per check; the measurement counts them all.
    expect(report.measurements).toContainEqual(expect.objectContaining({ name: 'rendering bugs', value: 7 }));
  });

  it('reads code-like words in a long paragraph as content, but never an encoding error', () => {
    const prose = (selector: string, value: string) => text(selector, value, { blockChars: 600 });
    const { findings } = analyzeTextRenders(
      capture({
        visual: { texts: [prose('#a', 'returns undefined, or NaN'), prose('#b', 'Ships from SÃ£o Paulo')] },
      }),
    );
    expect(findings.map((f) => f.title)).toEqual(['#b shows garbled characters']);
  });

  it('on a documentation page, counts only encoding errors and placeholders', () => {
    const { findings } = analyzeTextRenders(capture({ visual: { texts } }), 'docs');
    expect(findings.map((f) => f.title)).toEqual([
      '#city shows garbled characters',
      '#promo shows replacement characters',
      '#todo shows placeholder text',
    ]);
  });

  it('is inconclusive when the capture could not read the page', () => {
    const { report } = analyzeTextRenders({ ...capture(), visual: undefined });
    expect(report.status).toBe('inconclusive');
    expect(report.reason).toContain('could not read');
  });
});

describe('error messages', () => {
  it('reports one in an alert, a heading or a short block, and is critical as the main heading', () => {
    const { report, findings } = analyzeErrorMessages(
      capture({
        visual: {
          texts: [
            text('#alert', 'Something went wrong. Please try again.', { context: 'alert' }),
            text('h1', 'Page not found', { context: 'title' }),
            text('#widget', 'Erro ao carregar os produtos'),
            text('#story', 'Last year something went wrong with a disk', { blockChars: 450 }),
            text('#note', 'No results found'),
          ],
        },
      }),
    );
    expect(report.status).toBe('failed');
    expect(findings.map((f) => [f.title, f.severity])).toEqual([
      ['#alert shows an error message', 'major'],
      ['h1 shows an error message', 'critical'],
      ['#widget shows an error message', 'major'],
    ]);
  });

  it('is critical when the message is all the main content holds', () => {
    const message = 'Algo deu errado. Tente novamente.';
    const { findings } = analyzeErrorMessages(
      capture({ visual: { texts: [text('main p', message)], mainText: message } }),
    );
    expect(findings.map((f) => f.severity)).toEqual(['critical']);
    expect(findings[0]?.description).toContain('holds nothing else');
  });

  it('does not apply to an error page, whose message is its content', () => {
    const { report } = analyzeErrorMessages(capture(), 'error');
    expect(report.status).toBe('not-applicable');
  });
});

describe('cut text and covered controls', () => {
  it('sends cut text to review, since the rule is a heuristic', () => {
    const { report, findings } = analyzeClipped(
      capture({
        visual: { clipped: [{ selector: '#label', text: 'Free shipping over $50', axis: 'x', cutPx: 64 }] },
      }),
    );
    expect(report.status).toBe('review');
    expect(findings[0]).toMatchObject({ title: '#label cuts its text', severity: 'minor' });
    expect(findings[0]?.description).toContain('64 px at its side');
  });

  it('reports each covering element once, with the controls it covers', () => {
    const control = (selector: string, by: string) => ({
      selector,
      name: 'Buy',
      by,
      x: 0,
      y: 0,
      width: 80,
      height: 32,
    });
    const { report, findings } = analyzeCovered(
      capture({
        visual: { covered: [control('#buy', '#overlay'), control('#wish', '#overlay')], coveredTested: 12 },
      }),
    );
    expect(report.status).toBe('failed');
    expect(findings.map((f) => f.title)).toEqual(['#overlay covers #buy']);
    expect(findings[0]?.description).toContain('#wish');
    expect(report.measurements).toContainEqual(
      expect.objectContaining({ name: 'controls tested', value: 12 }),
    );
  });
});

describe('lazy media', () => {
  it('reports a lazy image that never loaded, and leaves one in a hidden slide out', () => {
    const { report, findings } = analyzeLazyMedia(
      capture({
        images: [
          img('#stuck', { lazy: 'script', pending: true, complete: true, naturalWidth: 1 }),
          img('#native', { lazy: 'native', complete: false }),
          img('#loaded', { lazy: 'native', naturalWidth: 600 }),
          img('#slide', { lazy: 'native', complete: false, offscreen: true }),
        ],
      }),
    );
    expect(report.status).toBe('failed');
    expect(findings.map((f) => f.title)).toEqual([
      'The lazy image #stuck never loads',
      'The lazy image #native never loads',
    ]);
  });

  it('does not apply without lazy images, and is inconclusive when the page was not scrolled', () => {
    expect(analyzeLazyMedia(capture({ images: [img('#a', { naturalWidth: 10 })] })).report.status).toBe(
      'not-applicable',
    );
    const unscrolled = { ...capture({ images: [img('#a', { lazy: 'native' })] }), marks: {} };
    expect(analyzeLazyMedia(unscrolled).report.status).toBe('inconclusive');
  });
});

describe('prices', () => {
  it('reports unrendered values, a missing amount, a floating-point tail and an inverted sale', () => {
    const { report, findings } = analyzePrices(
      capture({
        visual: {
          prices: [
            price('#nan', 'R$ NaN'),
            price('#empty', 'R$ --'),
            price('#float', 'R$ 19,990000000000002'),
            // Redaction took the tail's digits for a card number; the capture marked it first.
            price('#redacted', 'R$ 19,[REDACTED:card]', { tail: true }),
            price('#was', 'R$ 50,00', { old: true, group: 0 }),
            price('#now', 'R$ 80,00', { group: 0 }),
            price('#fine-was', 'R$ 1.299,00', { old: true, group: 1 }),
            price('#fine-now', 'R$ 999,00', { group: 1 }),
          ],
        },
      }),
    );
    expect(report.status).toBe('failed');
    expect(findings.map((f) => f.title)).toEqual([
      'The price #nan shows a value the code never rendered',
      'The price #empty shows a currency with no amount',
      'The price #float shows a floating-point tail',
      'The price #redacted shows a floating-point tail',
      'The old price #was is not higher than the price beside it',
    ]);
  });

  it('does not apply to a page without prices', () => {
    expect(analyzePrices(capture()).report.status).toBe('not-applicable');
    expect(analyzePriceFormat(capture()).report.status).toBe('not-applicable');
  });

  it("flags for review a price without a currency, with one decimal or the language's other separator", () => {
    const { report, findings } = analyzePriceFormat(
      capture({
        visual: {
          lang: 'pt-BR',
          prices: [
            price('#dot', 'R$ 10.99'),
            price('#bare', '49,90'),
            price('#one', 'R$ 10,5'),
            price('#thousands', 'R$ 1.299'),
            price('#fine', 'R$ 1.299,90'),
            price('#badge', '-17%'),
            price('#nan', 'R$ NaN'),
          ],
        },
      }),
    );
    expect(report.status).toBe('review');
    expect(findings.map((f) => f.title)).toEqual([
      'The price #dot uses a dot for decimals',
      'The price #bare has no currency',
      'The price #one shows one decimal',
    ]);
    expect(findings[0]?.recommendation).toContain('comma');
  });

  it('expects a dot on a page in English', () => {
    const { findings } = analyzePriceFormat(
      capture({ visual: { lang: 'en-US', prices: [price('#a', '$10,99'), price('#b', '$1,299.00')] } }),
    );
    expect(findings.map((f) => f.title)).toEqual(['The price #a uses a comma for decimals']);
  });

  it('reads amounts with thousands and decimals, and the separator of each language', () => {
    expect(amountOf('R$ 1.299,90')).toBe(1299.9);
    expect(amountOf('$1,299.90')).toBe(1299.9);
    expect(amountOf('R$ 1.299')).toBe(1299);
    expect(amountOf('1 299,50 €')).toBe(1299.5);
    expect(amountOf('R$ NaN')).toBeUndefined();
    expect(decimalSeparator('pt-BR')).toBe(',');
    expect(decimalSeparator('en')).toBe('.');
    expect(decimalSeparator('not a tag')).toBeUndefined();
  });
});
