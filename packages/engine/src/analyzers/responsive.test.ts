/**
 * Golden tests: the responsive analyzers on captures, without a browser
 * (ADR-0018). Each case is a phone's capture with its layout replaced, so the
 * rules are checked at their boundaries: the subpixel tolerance, every cause
 * of an overflow, each exemption of WCAG 2.2 SC 2.5.8 and the limits of the
 * heuristics.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Capture, OVERFLOW_CAUSES, type CaptureData } from '../schemas/capture.ts';
import {
  analyzeLandscape,
  analyzeLegibleText,
  analyzeNavigationParity,
  analyzeOverflow,
  analyzeStickyCoverage,
  analyzeTouchTargets,
  analyzeViewportMeta,
  analyzeZoom,
  smallTargets,
  viewportDirectives,
  zoomBlockers,
} from './responsive.ts';

const stored = Capture.parse(
  JSON.parse(
    readFileSync(new URL('../../../../fixtures/captures/clean-desktop.json', import.meta.url), 'utf8'),
  ),
);

type Layout = CaptureData['layout'];
type Target = Layout['interactive'][number];

/** A Galaxy S25's capture of a page that fits, with parts of its layout replaced. */
const phone = (layout: Partial<Layout> = {}): CaptureData => ({
  ...stored,
  id: 'device:galaxy-s25',
  device: 'galaxy-s25',
  layout: {
    viewportWidth: 360,
    documentWidth: 360,
    documentHeight: 2000,
    viewportMeta: 'width=device-width, initial-scale=1',
    images: [],
    interactive: [],
    overflow: [],
    textSizes: { chars: 400, smallChars: 0, samples: [] },
    sticky: { maxCoveragePct: 8, scrollY: 400, elements: [] },
    ...layout,
  },
});
const blocked: CaptureData = { ...phone(), blocked: { kind: 'bot-challenge', reason: 'a challenge page' } };

const target = (
  selector: string,
  x: number,
  y: number,
  size: number,
  flags: Partial<Target> = {},
): Target => ({
  tag: 'button',
  name: selector,
  selector,
  x,
  y,
  width: size,
  height: size,
  ...flags,
});

describe('horizontal overflow (WCAG 2.2 SC 1.4.10)', () => {
  it('passes a page that fits, and a 1 px difference from subpixel rounding', () => {
    expect(analyzeOverflow(phone()).report).toMatchObject({ status: 'passed', device: 'galaxy-s25' });
    expect(analyzeOverflow(phone({ viewportWidth: 980, documentWidth: 981 })).report.status).toBe('passed');
  });

  it('fails with one finding per element that starts the overflow, with its cause and fix', () => {
    const { report, findings } = analyzeOverflow(
      phone({
        documentWidth: 528,
        overflow: [{ selector: 'main > div.promo', tag: 'div', right: 528, width: 520, cause: 'width' }],
      }),
    );
    expect(report).toMatchObject({
      checkId: 'responsive.no-horizontal-scroll',
      status: 'failed',
      device: 'galaxy-s25',
      measurements: [{ name: 'horizontal overflow', value: 168, unit: 'px', device: 'galaxy-s25' }],
    });
    expect(findings).toEqual([
      expect.objectContaining({
        agentId: 'responsive',
        severity: 'major',
        confidence: 'possible',
        title: 'The page scrolls sideways: main > div.promo is wider than the screen',
        description:
          'Likely cause: main > div.promo has a width wider than its container. It ends 168 px past the 360 px screen.',
        recommendation:
          'Size main > div.promo with max-width: 100% or a relative width instead of a fixed one.',
        evidence: [{ kind: 'selector', selector: 'main > div.promo' }],
        references: [expect.objectContaining({ source: 'WCAG 2.2', clause: '1.4.10' })],
        devices: ['galaxy-s25'],
      }),
    ]);
  });

  it('names a different fix for every cause it can read', () => {
    const fixes = OVERFLOW_CAUSES.map((cause) => {
      const capture = phone({
        documentWidth: 500,
        overflow: [{ selector: '#wide', tag: 'div', right: 500, width: 400, cause }],
      });
      return analyzeOverflow(capture).findings[0]?.recommendation;
    });
    expect(new Set(fixes).size).toBe(OVERFLOW_CAUSES.length);
    expect(fixes).toContain('Add min-width: 0 to #wide, so it shrinks with its container.');
    expect(fixes).toContain('Let long words break in #wide with overflow-wrap: anywhere.');
  });

  it('still fails when no element in the flow explains the overflow', () => {
    const { report, findings } = analyzeOverflow(phone({ documentWidth: 400 }));
    expect(report.status).toBe('failed');
    expect(findings[0]).toMatchObject({ title: 'The page scrolls sideways', evidence: [{ kind: 'note' }] });
  });

  it('is inconclusive on a capture that met an obstacle', () => {
    expect(analyzeOverflow(blocked).report).toMatchObject({
      status: 'inconclusive',
      reason: 'capture device:galaxy-s25 met an obstacle (bot-challenge: a challenge page)',
    });
  });
});

describe('the viewport meta tag', () => {
  it('reads its directives, whatever the separators and case', () => {
    expect([...viewportDirectives('Width=Device-Width;  initial-scale = 1,')]).toEqual([
      ['width', 'device-width'],
      ['initial-scale', '1'],
    ]);
  });

  it('flags a page without one, or with a fixed layout width, for review', () => {
    const missing = analyzeViewportMeta(
      phone({ viewportMeta: undefined, viewportWidth: 980, documentWidth: 980 }),
    );
    expect(missing.report.status).toBe('review');
    expect(missing.findings[0]).toMatchObject({
      title: 'The page has no viewport meta tag',
      description:
        'Phones lay it out at 980 px and shrink it to the screen, so its text and controls look tiny.',
      severity: 'major',
    });
    const fixed = analyzeViewportMeta(phone({ viewportMeta: 'width=1024' }));
    expect(fixed.findings[0]).toMatchObject({
      title: 'The viewport meta tag does not set width=device-width',
      evidence: [{ kind: 'selector', selector: 'meta[name="viewport"]', snippet: 'width=1024' }],
    });
  });

  it('passes width=device-width, and an initial scale of 1 without a width', () => {
    expect(analyzeViewportMeta(phone()).report.status).toBe('passed');
    expect(analyzeViewportMeta(phone({ viewportMeta: 'initial-scale=1' })).report.status).toBe('passed');
  });
});

describe('zoom (WCAG 2.2 SC 1.4.4)', () => {
  it('finds what blocks zooming to 200%, as axe-core reads the tag', () => {
    expect(zoomBlockers('width=device-width, user-scalable=no, maximum-scale=1')).toEqual([
      'user-scalable=no',
      'maximum-scale=1',
    ]);
    expect(zoomBlockers('user-scalable=0')).toEqual(['user-scalable=0']);
    expect(zoomBlockers('maximum-scale=1.5')).toEqual(['maximum-scale=1.5']);
    expect(zoomBlockers('width=device-width, maximum-scale=2, user-scalable=yes')).toEqual([]);
  });

  it('fails a page that blocks zoom, and passes one without a tag', () => {
    const { report, findings } = analyzeZoom(phone({ viewportMeta: 'width=device-width, user-scalable=no' }));
    expect(report.status).toBe('failed');
    expect(findings[0]).toMatchObject({
      title: 'The viewport meta tag stops visitors from zooming',
      severity: 'major',
      references: [expect.objectContaining({ source: 'WCAG 2.2', clause: '1.4.4' })],
    });
    expect(analyzeZoom(phone({ viewportMeta: undefined })).report.status).toBe('passed');
  });
});

describe('touch targets (WCAG 2.2 SC 2.5.8)', () => {
  it('fails targets under 24 × 24 px that sit too close to each other', () => {
    const toolbar = [
      target('#bold', 10, 100, 16),
      target('#italic', 30, 100, 16),
      target('#under', 50, 100, 16),
    ];
    const { report, findings } = analyzeTouchTargets(phone({ interactive: toolbar }));
    expect(report).toMatchObject({
      status: 'failed',
      measurements: [{ name: 'targets too small', value: 3, unit: 'count' }],
    });
    expect(findings.map((f) => f.title)).toEqual([
      'Touch target too small: #bold',
      'Touch target too small: #italic',
      'Touch target too small: #under',
    ]);
    expect(findings[0]?.description).toBe(
      'It measures 16 × 16 CSS px, under 24 × 24, and another target is close enough that a tap can hit the wrong one. WCAG exempts it if the page offers the same action through a larger control.',
    );
  });

  it('exempts links in a sentence, browser-drawn controls, hidden targets and well-spaced ones', () => {
    const layout = phone({
      interactive: [
        target('#link', 10, 100, 16, { tag: 'a', inline: true }),
        target('#check', 30, 100, 13, { tag: 'input', native: true }),
        target('#hidden', 50, 100, 10, { hidden: true }),
        // 20 px wide, with more than 12 px of space to any other target's box.
        target('#spaced', 200, 100, 20),
        target('#big', 200, 140, 44),
      ],
    }).layout;
    expect(smallTargets(layout)).toEqual([]);
  });

  it('counts two undersized targets whose 24 px circles overlap, though their boxes are apart', () => {
    // Centres 22 px apart: each box is beyond the other's 12 px radius, but the circles meet.
    const layout = phone({ interactive: [target('#a', 0, 100, 10), target('#b', 22, 100, 10)] }).layout;
    expect(smallTargets(layout).map((t) => t.selector)).toEqual(['#a', '#b']);
  });

  it('does not count a target nested in another as its neighbour', () => {
    const layout = phone({
      interactive: [target('#card', 0, 100, 200), target('#inner', 50, 150, 16)],
    }).layout;
    expect(smallTargets(layout)).toEqual([]);
  });
});

describe('legible text (a heuristic)', () => {
  it('flags for review a page where more than 40% of the text is below 12 px', () => {
    const { report, findings } = analyzeLegibleText(
      phone({
        textSizes: {
          chars: 400,
          smallChars: 330,
          smallestPx: 10,
          samples: [{ selector: 'p.fine', fontSizePx: 10, chars: 330 }],
        },
      }),
    );
    expect(report).toMatchObject({
      status: 'review',
      measurements: [{ name: 'text below 12 px', value: 82.5, unit: '%' }],
    });
    expect(findings[0]).toMatchObject({
      title: 'Most of the text is smaller than 12 px',
      evidence: [{ kind: 'selector', selector: 'p.fine', snippet: '10 px' }],
      references: [expect.objectContaining({ source: 'Lighthouse', clause: 'font-size' })],
    });
  });

  it('judges the size the text shows at, and on a shrunk page asks for a viewport first', () => {
    const { findings } = analyzeLegibleText(
      phone({
        textSizes: {
          chars: 80,
          smallChars: 80,
          smallestPx: 5.9,
          scale: 0.37,
          samples: [{ selector: 'body > p', fontSizePx: 5.9, chars: 50 }],
        },
      }),
    );
    expect(findings[0]?.description).toBe(
      '100% of the visible text shows below 12 px, down to 5.9 px: on a phone it is hard to read without zooming. The page is shrunk to 37% to fit the screen.',
    );
    expect(findings[0]?.recommendation).toMatch(/^Add <meta name="viewport" content="width=device-width/);
  });

  it('passes up to 40%, and needs text and a measurement to judge', () => {
    const some = phone({ textSizes: { chars: 400, smallChars: 160, smallestPx: 11, samples: [] } });
    expect(analyzeLegibleText(some).report.status).toBe('passed');
    expect(
      analyzeLegibleText(phone({ textSizes: { chars: 0, smallChars: 0, samples: [] } })).report,
    ).toMatchObject({ status: 'not-applicable', reason: 'the page shows no text' });
    expect(analyzeLegibleText(phone({ textSizes: undefined })).report.status).toBe('inconclusive');
  });
});

describe('sticky coverage (a heuristic)', () => {
  const bar = { selector: 'body > div.bar', position: 'fixed', x: 0, y: 470, width: 360, height: 312 };

  it('flags for review elements that cover more than 30%, as major from a third', () => {
    const { report, findings } = analyzeStickyCoverage(
      phone({ sticky: { maxCoveragePct: 39.7, scrollY: 355, elements: [bar] } }),
    );
    expect(report).toMatchObject({
      status: 'review',
      measurements: [{ name: 'viewport covered', value: 39.7, unit: '%' }],
    });
    expect(findings[0]).toMatchObject({
      severity: 'major',
      description: 'body > div.bar covers 39.7% of the screen 355 px down the page.',
      evidence: [{ kind: 'selector', selector: 'body > div.bar', snippet: 'fixed' }],
    });
    const some = analyzeStickyCoverage(
      phone({ sticky: { maxCoveragePct: 31, scrollY: 300, elements: [bar] } }),
    );
    expect(some.findings[0]?.severity).toBe('minor');
  });

  it('passes a small sticky header, and is inconclusive where coverage was not measured', () => {
    expect(analyzeStickyCoverage(phone()).report.status).toBe('passed');
    expect(analyzeStickyCoverage(phone({ sticky: undefined })).report).toMatchObject({
      status: 'inconclusive',
      reason: 'capture device:galaxy-s25 measures sticky coverage on touch devices only',
    });
  });
});

describe('navigation parity on phones', () => {
  const desktop = [
    { name: 'Home', to: '/', shown: true },
    { name: 'Pricing', to: '/pricing', shown: true },
  ];

  it('passes when the phone reaches every destination, shown or behind the menu', () => {
    const analysis = analyzeNavigationParity(phone(), {
      desktop,
      reached: ['/', '/pricing'],
      toggle: '#menu',
    });
    expect(analysis.report.status).toBe('passed');
    expect(analysis.report.measurements?.[0]).toMatchObject({
      name: 'desktop destinations reached',
      value: 100,
    });
  });

  it('fails with one finding per destination the phone does not reach, and the share it reaches', () => {
    const analysis = analyzeNavigationParity(phone(), { desktop, reached: ['/'], toggle: '#menu' });
    expect(analysis.findings.map((f) => f.title)).toEqual([
      'The navigation on phones does not reach "Pricing"',
    ]);
    expect(analysis.findings[0]?.description).toContain('even with the menu #menu open');
    expect(analysis.report.measurements?.[0]?.value).toBe(50);
  });

  it('says when no menu toggle was found', () => {
    const analysis = analyzeNavigationParity(phone(), { desktop, reached: [] });
    expect(analysis.findings[0]?.description).toContain('no menu toggle was found');
  });

  it('is inconclusive when the menu could not be opened and destinations are missing, not otherwise', () => {
    const refused = { desktop, reached: ['/'], notOpened: 'not classified as a UI control' };
    expect(analyzeNavigationParity(phone(), refused).report).toMatchObject({
      status: 'inconclusive',
      reason: 'the menu was not opened: not classified as a UI control',
    });
    const allShown = { ...refused, reached: ['/', '/pricing'] };
    expect(analyzeNavigationParity(phone(), allShown).report.status).toBe('passed');
  });

  it('matches a destination by the name of a tab in the phone navigation, as a tab bar without links shows it', () => {
    const analysis = analyzeNavigationParity(phone(), { desktop, reached: [], controls: ['  pricing '] });
    expect(analysis.findings.map((f) => f.title)).toEqual(['The navigation on phones does not reach "Home"']);
    expect(analysis.report.measurements?.[0]?.value).toBe(50);
  });

  it('never matches a link without a name by name', () => {
    const unnamed = [{ name: '', to: '/', shown: true }, ...desktop.slice(1)];
    const analysis = analyzeNavigationParity(phone(), { desktop: unnamed, reached: [], controls: [''] });
    expect(analysis.report.measurements?.[0]?.value).toBe(0);
  });

  it('sends a gap to review when the phone, without a menu, reaches some destinations its own way', () => {
    const analysis = analyzeNavigationParity(phone(), { desktop, reached: ['/'], controls: ['Search'] });
    expect(analysis.report.status).toBe('review');
    expect(analysis.findings[0]?.description).toContain('a navigation of its own');
    // With its menu open, a missing destination is a failure.
    expect(analyzeNavigationParity(phone(), { desktop, reached: ['/'], toggle: '#menu' }).report.status).toBe(
      'failed',
    );
    // Reaching none, it fails even with a header full of other controls.
    expect(
      analyzeNavigationParity(phone(), { desktop, reached: [], controls: ['Search'] }).report.status,
    ).toBe('failed');
  });

  it('does not apply without desktop links, and not on a capture that met an obstacle', () => {
    expect(analyzeNavigationParity(phone(), { desktop: [], reached: [] }).report.status).toBe(
      'not-applicable',
    );
    expect(analyzeNavigationParity(blocked, { desktop, reached: [] }).report.status).toBe('inconclusive');
  });
});

describe('landscape', () => {
  it('names an overflow in landscape by the element, and passes a page that fits', () => {
    const turned = phone({
      viewportWidth: 780,
      documentWidth: 1108,
      overflow: [{ selector: 'div.strip', tag: 'div', right: 1108, width: 1100, cause: 'width' }],
    });
    const analysis = analyzeLandscape(turned);
    expect(analysis.findings.map((f) => f.title)).toEqual([
      'In landscape, the page scrolls sideways: div.strip is wider than the screen',
    ]);
    expect(analysis.report.measurements?.[0]).toMatchObject({ name: 'horizontal overflow', value: 328 });
    expect(analyzeLandscape(phone({ viewportWidth: 780, documentWidth: 780 })).report.status).toBe('passed');
  });
});
