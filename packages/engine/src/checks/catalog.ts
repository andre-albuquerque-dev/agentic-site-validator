/**
 * The check catalog (ADR-0019; docs/CHECKS.md): every verifiable rule as data,
 * with the oracle that judges it. A scenario says how an agent exercises the
 * page; a check says what is verified and how the result is judged. A check
 * applies where its scenario applies, and where its extra conditions hold.
 *
 * Each agent's stage (5 to 8) adds its checks here, with a fixture page that
 * passes each one and one that fails it.
 */
import type { Reference, Severity, SpecialistId } from '../schemas/contract.ts';
import { DESIGN_CHECKS, type DesignCriterion } from './design.ts';

/** What decides whether a result is correct: the ISTQB "test oracle". */
export type Oracle =
  /** A published rule, cited at its source. */
  | { kind: 'standard'; rule: string; reference: Reference & { url: string } }
  /** The page against itself, its own claims or what comparable sites do. */
  | { kind: 'consistency'; rule: string }
  /** A named rule of thumb: it can be wrong, so it never fails a check, only flags it for review. */
  | { kind: 'heuristic'; rule: string; reference?: Reference };

/** ISO/IEC 25010:2023 product quality characteristics. */
export const QUALITY_CHARACTERISTICS = [
  'functional suitability',
  'performance efficiency',
  'compatibility',
  'interaction capability',
  'reliability',
  'security',
  'maintainability',
  'flexibility',
  'safety',
] as const;
export type QualityCharacteristic = (typeof QUALITY_CHARACTERISTICS)[number];

/**
 * A measured check's limits. \`at-most\`: a value up to \`pass\` passes, up to
 * \`review\` goes to review, above it fails; \`at-least\` mirrors it.
 */
export interface Threshold {
  metric: string;
  unit: string;
  direction: 'at-most' | 'at-least';
  pass: number;
  review?: number;
}

/** `showcase`: the computer and the phone the design is judged on (browser/devices.ts). */
export type DeviceScope = 'all' | 'mobile' | 'desktop' | 'showcase';

export interface CheckDefinition {
  id: string;
  agentId: SpecialistId;
  /** The scenario that runs it (docs/SCENARIOS.md). */
  scenarioId: string;
  verifies: string;
  oracle: Oracle;
  quality: { characteristic: QualityCharacteristic; subcharacteristic: string };
  /** Conditions from the profile vocabulary, on top of the scenario's own, such as \`feature:forms\`. */
  appliesWhen?: readonly string[];
  threshold?: Threshold;
  /** The severity of a failure. */
  severity: Severity;
  devices: DeviceScope;
  /** What a design criterion measures: it builds the design grade, never the technical one (ADR-0043). */
  design?: DesignCriterion;
}

export const CHECKS: readonly CheckDefinition[] = [
  {
    id: 'visual.images-load',
    agentId: 'visual',
    scenarioId: 'visual.core',
    verifies: 'Every image the page shows loads and decodes',
    oracle: { kind: 'consistency', rule: 'an image the page asks for renders with its natural size' },
    quality: { characteristic: 'reliability', subcharacteristic: 'faultlessness' },
    severity: 'major',
    devices: 'all',
  },
  {
    id: 'visual.text-renders',
    agentId: 'visual',
    scenarioId: 'visual.core',
    verifies: 'Visible text shows its values and characters, not code, keys or placeholders',
    oracle: {
      kind: 'consistency',
      rule: 'text the page shows is rendered from its data: no undefined, NaN, template syntax, message keys, mojibake or placeholder text',
    },
    quality: { characteristic: 'functional suitability', subcharacteristic: 'functional correctness' },
    severity: 'major',
    devices: 'all',
  },
  {
    id: 'visual.no-error-messages',
    agentId: 'visual',
    scenarioId: 'visual.core',
    verifies: 'The page shows no error message in place of its content',
    oracle: {
      kind: 'consistency',
      rule: 'an error message in an alert, a heading or a short block, or in place of the main content, is a failure the page shows',
    },
    quality: { characteristic: 'reliability', subcharacteristic: 'faultlessness' },
    severity: 'major',
    devices: 'all',
  },
  {
    id: 'visual.text-not-clipped',
    agentId: 'visual',
    scenarioId: 'visual.core',
    verifies: 'No container cuts its text without an ellipsis or a way to show the rest',
    oracle: {
      kind: 'heuristic',
      rule: 'text that overflow: hidden cuts with no ellipsis, line clamp or expand control loses what it says (css-rendering-failures)',
    },
    quality: { characteristic: 'interaction capability', subcharacteristic: 'self-descriptiveness' },
    severity: 'minor',
    devices: 'all',
  },
  {
    id: 'visual.controls-uncovered',
    agentId: 'visual',
    scenarioId: 'visual.core',
    verifies: 'No unrelated element covers the center of a control',
    oracle: {
      kind: 'consistency',
      rule: 'a click at the center of a control reaches it, unless an overlay by design, such as a dialog, a menu or a fixed header, is on top',
    },
    quality: { characteristic: 'interaction capability', subcharacteristic: 'operability' },
    severity: 'minor',
    devices: 'all',
  },
  {
    id: 'visual.lazy-media-loads',
    agentId: 'visual',
    scenarioId: 'visual.lazy-media',
    verifies: 'Images that load late have loaded once the page is scrolled through',
    oracle: {
      kind: 'consistency',
      rule: 'an image that waits for the scroll loads when the scroll reaches it',
    },
    quality: { characteristic: 'functional suitability', subcharacteristic: 'functional completeness' },
    severity: 'major',
    devices: 'all',
  },
  {
    id: 'visual.prices-render',
    agentId: 'visual',
    scenarioId: 'visual.price-rendering',
    verifies: "Every price shows an amount, and a sale's old price is higher than its new one",
    oracle: {
      kind: 'consistency',
      rule: 'a price shows a computed amount, and a struck-through price is the higher of the two beside it',
    },
    quality: { characteristic: 'functional suitability', subcharacteristic: 'functional correctness' },
    severity: 'major',
    devices: 'all',
  },
  {
    id: 'visual.price-format',
    agentId: 'visual',
    scenarioId: 'visual.price-rendering',
    verifies: "Prices are written the way the page's language writes money",
    oracle: {
      kind: 'heuristic',
      rule: "a price shows its currency and two decimals, with the decimal separator of the page's language",
      reference: {
        source: 'Unicode UTS #35',
        clause: 'Part 3, Numbers',
        url: 'https://www.unicode.org/reports/tr35/tr35-numbers.html',
      },
    },
    quality: { characteristic: 'interaction capability', subcharacteristic: 'inclusivity' },
    severity: 'minor',
    devices: 'all',
  },
  {
    id: 'visual.carousel-slides',
    agentId: 'visual',
    scenarioId: 'visual.carousel',
    verifies: "Every slide a carousel's own controls reach shows its images and text without defects",
    oracle: {
      kind: 'consistency',
      rule: 'a slide renders as the rest of the page does: images load, text renders',
    },
    quality: { characteristic: 'reliability', subcharacteristic: 'faultlessness' },
    severity: 'major',
    devices: 'desktop',
  },
  {
    id: 'visual.panels-render',
    agentId: 'visual',
    scenarioId: 'visual.tabs-accordions',
    verifies: 'Every tab and accordion panel opens with content and without defects',
    oracle: {
      kind: 'consistency',
      rule: 'a panel its control opens shows content, rendered as the rest of the page',
    },
    quality: { characteristic: 'functional suitability', subcharacteristic: 'functional completeness' },
    severity: 'major',
    devices: 'desktop',
  },
  {
    id: 'visual.dialogs-fit',
    agentId: 'visual',
    scenarioId: 'visual.dialogs',
    verifies: 'Each dialog opens with content, within the viewport and without defects',
    oracle: {
      kind: 'consistency',
      rule: 'a fixed dialog fits the viewport it is shown in, since it cannot be scrolled into view',
    },
    quality: { characteristic: 'interaction capability', subcharacteristic: 'operability' },
    severity: 'major',
    devices: 'desktop',
  },
  {
    id: 'visual.dialogs-close',
    agentId: 'visual',
    scenarioId: 'visual.dialogs',
    verifies: 'Each dialog closes with Escape',
    oracle: {
      kind: 'standard',
      rule: 'Escape closes the dialog',
      reference: {
        source: 'WAI-ARIA APG',
        clause: 'Dialog (Modal) Pattern',
        url: 'https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/',
      },
    },
    quality: { characteristic: 'interaction capability', subcharacteristic: 'operability' },
    severity: 'minor',
    devices: 'desktop',
  },
  {
    id: 'visual.search-renders',
    agentId: 'visual',
    scenarioId: 'visual.search',
    verifies:
      'What typing a search term shows renders without defects, and the page does not scroll sideways',
    oracle: { kind: 'consistency', rule: 'what typing shows renders as the rest of the page does' },
    quality: { characteristic: 'reliability', subcharacteristic: 'faultlessness' },
    severity: 'major',
    devices: 'all',
  },
  ...DESIGN_CHECKS,
  {
    id: 'responsive.no-horizontal-scroll',
    agentId: 'responsive',
    scenarioId: 'responsive.core',
    verifies: 'The page does not scroll sideways at the device width',
    oracle: {
      kind: 'standard',
      rule: 'content reflows without scrolling in two dimensions',
      reference: { source: 'WCAG 2.2', clause: '1.4.10', url: 'https://www.w3.org/TR/WCAG22/#reflow' },
    },
    quality: { characteristic: 'flexibility', subcharacteristic: 'adaptability' },
    threshold: { metric: 'horizontal overflow', unit: 'px', direction: 'at-most', pass: 0 },
    severity: 'major',
    devices: 'all',
  },
  {
    id: 'responsive.sticky-coverage',
    agentId: 'responsive',
    scenarioId: 'responsive.sticky-coverage',
    verifies: "Fixed and sticky elements leave most of a phone's viewport to the content",
    oracle: {
      kind: 'heuristic',
      rule: "fixed and sticky elements together cover at most 30% of a phone's viewport while scrolling",
    },
    quality: { characteristic: 'interaction capability', subcharacteristic: 'operability' },
    threshold: { metric: 'viewport covered', unit: '%', direction: 'at-most', pass: 30 },
    severity: 'minor',
    devices: 'mobile',
  },
  {
    id: 'responsive.viewport-meta',
    agentId: 'responsive',
    scenarioId: 'responsive.core',
    verifies: 'The page tells phones to lay it out at the device width',
    oracle: {
      kind: 'heuristic',
      rule: 'a viewport meta tag sets width=device-width, so phones do not lay the page out at 980 px and shrink it',
      reference: {
        source: 'Chrome DevTools performance insights',
        clause: 'Optimize viewport for mobile',
        url: 'https://developer.chrome.com/docs/performance/insights/viewport',
      },
    },
    quality: { characteristic: 'flexibility', subcharacteristic: 'adaptability' },
    severity: 'major',
    devices: 'mobile',
  },
  {
    id: 'responsive.zoom-allowed',
    agentId: 'responsive',
    scenarioId: 'responsive.core',
    verifies: 'Visitors can zoom the page to 200%',
    oracle: {
      kind: 'standard',
      rule: 'text can be resized up to 200 percent: the viewport meta tag neither disables zoom nor caps it below 2',
      reference: { source: 'WCAG 2.2', clause: '1.4.4', url: 'https://www.w3.org/TR/WCAG22/#resize-text' },
    },
    quality: { characteristic: 'interaction capability', subcharacteristic: 'user assistance' },
    severity: 'major',
    devices: 'mobile',
  },
  {
    id: 'responsive.touch-targets',
    agentId: 'responsive',
    scenarioId: 'responsive.core',
    verifies: 'Touch targets are at least 24 × 24 CSS px, or far enough from others that a tap cannot miss',
    oracle: {
      kind: 'standard',
      rule: 'a pointer target is at least 24 by 24 CSS pixels, unless it is spaced from other targets, inside a sentence or drawn by the browser',
      reference: {
        source: 'WCAG 2.2',
        clause: '2.5.8',
        url: 'https://www.w3.org/TR/WCAG22/#target-size-minimum',
      },
    },
    quality: { characteristic: 'interaction capability', subcharacteristic: 'user assistance' },
    threshold: { metric: 'targets too small', unit: 'count', direction: 'at-most', pass: 0 },
    severity: 'minor',
    devices: 'mobile',
  },
  {
    id: 'responsive.legible-text',
    agentId: 'responsive',
    scenarioId: 'responsive.core',
    verifies: 'Most of the visible text is at least 12 px on phones',
    oracle: {
      kind: 'heuristic',
      rule: 'at most 40% of the visible text is set below 12 px, the rule Lighthouse applied until version 13',
      reference: {
        source: 'Lighthouse',
        clause: 'font-size',
        url: 'https://developer.chrome.com/docs/lighthouse/seo/font-size',
      },
    },
    quality: { characteristic: 'interaction capability', subcharacteristic: 'user assistance' },
    threshold: { metric: 'text below 12 px', unit: '%', direction: 'at-most', pass: 40 },
    severity: 'minor',
    devices: 'mobile',
  },
  {
    id: 'responsive.navigation-parity',
    agentId: 'responsive',
    scenarioId: 'responsive.mobile-navigation',
    verifies: 'On phones, the navigation reaches every destination the desktop navigation offers',
    oracle: {
      kind: 'consistency',
      rule: 'a phone reaches the destinations a desktop reaches: shown, behind the menu, or as a control of the same name in its own navigation; a phone without a menu that reaches some of them sends the rest to review',
    },
    quality: { characteristic: 'functional suitability', subcharacteristic: 'functional completeness' },
    threshold: { metric: 'desktop destinations reached', unit: '%', direction: 'at-least', pass: 100 },
    severity: 'major',
    devices: 'mobile',
  },
  {
    id: 'responsive.landscape-fits',
    agentId: 'responsive',
    scenarioId: 'responsive.orientation',
    verifies: 'Turned to landscape, the page does not scroll sideways',
    oracle: { kind: 'consistency', rule: 'the page fits the width landscape gives it, as it fits portrait' },
    quality: { characteristic: 'flexibility', subcharacteristic: 'adaptability' },
    threshold: { metric: 'horizontal overflow', unit: 'px', direction: 'at-most', pass: 0 },
    severity: 'major',
    devices: 'mobile',
  },
  {
    id: 'dom.page-language',
    agentId: 'dom',
    scenarioId: 'dom.seo',
    verifies: 'The document declares its language with a valid tag',
    oracle: {
      kind: 'standard',
      rule: 'the default human language of the page can be programmatically determined',
      reference: {
        source: 'WCAG 2.2',
        clause: '3.1.1',
        url: 'https://www.w3.org/TR/WCAG22/#language-of-page',
      },
    },
    quality: { characteristic: 'interaction capability', subcharacteristic: 'user assistance' },
    severity: 'major',
    devices: 'desktop',
  },
  {
    id: 'dom.page-title',
    agentId: 'dom',
    scenarioId: 'dom.seo',
    verifies: 'The document has a title that is not empty',
    oracle: {
      kind: 'standard',
      rule: 'web pages have titles that describe topic or purpose',
      reference: { source: 'WCAG 2.2', clause: '2.4.2', url: 'https://www.w3.org/TR/WCAG22/#page-titled' },
    },
    quality: { characteristic: 'interaction capability', subcharacteristic: 'self-descriptiveness' },
    severity: 'major',
    devices: 'desktop',
  },
  {
    id: 'dom.heading-outline',
    agentId: 'dom',
    scenarioId: 'dom.seo',
    verifies: 'The headings start at one level-1 heading and never skip a level going down',
    oracle: {
      kind: 'heuristic',
      rule: 'a heading outline without skipped levels conveys the structure of the page (semantic-html-aria)',
      reference: {
        source: 'WCAG 2.2 Techniques',
        clause: 'G141',
        url: 'https://www.w3.org/WAI/WCAG22/Techniques/general/G141',
      },
    },
    quality: { characteristic: 'interaction capability', subcharacteristic: 'operability' },
    severity: 'minor',
    devices: 'desktop',
  },
  {
    id: 'dom.structured-data',
    agentId: 'dom',
    scenarioId: 'dom.seo',
    verifies: 'Every JSON-LD block parses as JSON',
    oracle: {
      kind: 'standard',
      rule: 'a JSON-LD document is a valid JSON text',
      reference: {
        source: 'JSON-LD 1.1',
        clause: '9. JSON-LD Grammar',
        url: 'https://www.w3.org/TR/json-ld11/#json-ld-grammar',
      },
    },
    quality: { characteristic: 'compatibility', subcharacteristic: 'interoperability' },
    severity: 'minor',
    devices: 'desktop',
  },
  {
    id: 'dom.search-metadata',
    agentId: 'dom',
    scenarioId: 'dom.seo',
    verifies:
      'The page lets search engines index it, describes itself and names one canonical URL and valid language alternates',
    oracle: {
      kind: 'heuristic',
      rule: 'what Google Search Central asks of a page to be indexed and shown well (seo, search-visibility)',
      reference: {
        source: 'Google Search Central',
        clause: 'Canonical URLs',
        url: 'https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls',
      },
    },
    quality: { characteristic: 'compatibility', subcharacteristic: 'interoperability' },
    severity: 'minor',
    devices: 'desktop',
  },
  {
    id: 'dom.accessible-names',
    agentId: 'dom',
    scenarioId: 'dom.core',
    verifies: 'Every shown button, link and form field has an accessible name',
    oracle: {
      kind: 'standard',
      rule: 'for all user interface components, the name and role can be programmatically determined',
      reference: {
        source: 'WCAG 2.2',
        clause: '4.1.2',
        url: 'https://www.w3.org/TR/WCAG22/#name-role-value',
      },
    },
    quality: { characteristic: 'interaction capability', subcharacteristic: 'inclusivity' },
    severity: 'major',
    devices: 'desktop',
  },
  {
    id: 'dom.unique-ids',
    agentId: 'dom',
    scenarioId: 'dom.core',
    verifies: 'No two elements share an id',
    oracle: {
      kind: 'standard',
      rule: "the value of an element's id must be unique amongst all the IDs in its tree",
      reference: {
        source: 'HTML Living Standard',
        clause: 'The id attribute',
        url: 'https://html.spec.whatwg.org/multipage/dom.html#the-id-attribute',
      },
    },
    quality: { characteristic: 'maintainability', subcharacteristic: 'testability' },
    severity: 'major',
    devices: 'desktop',
  },
  {
    id: 'dom.testable-locators',
    agentId: 'dom',
    scenarioId: 'dom.core',
    verifies:
      'Every shown interactive element can be found by a locator that is unique and does not depend on position, generated values or changing content',
    oracle: {
      kind: 'heuristic',
      rule: 'tests find elements by role and name or by a test ID, not by structure (testability-selectors)',
      reference: {
        source: 'Playwright',
        clause: 'Best practices',
        url: 'https://playwright.dev/docs/best-practices',
      },
    },
    quality: { characteristic: 'maintainability', subcharacteristic: 'testability' },
    threshold: { metric: 'resilient locators', unit: '%', direction: 'at-least', pass: 100 },
    severity: 'info',
    devices: 'desktop',
  },
  {
    id: 'dom.repeated-items',
    agentId: 'dom',
    scenarioId: 'dom.repeated-items',
    verifies: 'The items of a repeated list share one test ID, so tests can pick an item by its content',
    oracle: {
      kind: 'heuristic',
      rule: 'one test ID for the whole list, filtered by content, never one per position (testability-selectors)',
      reference: {
        source: 'Playwright',
        clause: 'Filtering locators',
        url: 'https://playwright.dev/docs/locators#filtering-locators',
      },
    },
    quality: { characteristic: 'maintainability', subcharacteristic: 'testability' },
    severity: 'info',
    devices: 'desktop',
  },
  {
    id: 'dom.fragment-targets',
    agentId: 'dom',
    scenarioId: 'dom.in-page-links',
    verifies: 'Every link to a part of the page points to an element that exists',
    oracle: {
      kind: 'standard',
      rule: 'navigating to a fragment scrolls to the element it identifies; with none, nothing happens',
      reference: {
        source: 'HTML Living Standard',
        clause: 'Scrolling to a fragment',
        url: 'https://html.spec.whatwg.org/multipage/browsing-the-web.html#scrolling-to-a-fragment',
      },
    },
    quality: { characteristic: 'functional suitability', subcharacteristic: 'functional correctness' },
    severity: 'minor',
    devices: 'desktop',
  },
  {
    id: 'dom.automated-accessibility',
    agentId: 'dom',
    scenarioId: 'dom.core',
    verifies:
      "axe-core finds no failure of a WCAG 2.2 level A or AA success criterion that the dom agent's other checks do not judge",
    oracle: {
      kind: 'standard',
      rule: 'the success criteria of levels A and AA, as axe-core tests them automatically',
      reference: { source: 'WCAG 2.2', clause: 'Levels A and AA', url: 'https://www.w3.org/TR/WCAG22/' },
    },
    quality: { characteristic: 'interaction capability', subcharacteristic: 'inclusivity' },
    severity: 'major',
    devices: 'desktop',
  },
  {
    id: 'dom.share-preview',
    agentId: 'dom',
    scenarioId: 'dom.seo',
    verifies: 'A shared link to the page shows a preview image, given by an absolute URL',
    oracle: {
      kind: 'heuristic',
      rule: 'og:image gives the image a share preview shows, as a full URL (search-visibility)',
      reference: { source: 'The Open Graph protocol', clause: 'Basic Metadata', url: 'https://ogp.me/' },
    },
    quality: {
      characteristic: 'interaction capability',
      subcharacteristic: 'appropriateness recognizability',
    },
    severity: 'minor',
    devices: 'desktop',
  },
  {
    id: 'dom.server-rendered',
    agentId: 'dom',
    scenarioId: 'dom.seo',
    verifies: "The page's text is in the HTML the server sends, not only in what scripts build afterwards",
    oracle: {
      kind: 'heuristic',
      rule: 'crawlers that run no script, as most AI crawlers, read only the HTML the server sends (search-visibility)',
      reference: {
        source: 'Google Search Central',
        clause: 'JavaScript SEO basics',
        url: 'https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics',
      },
    },
    quality: { characteristic: 'compatibility', subcharacteristic: 'interoperability' },
    threshold: { metric: "text in the server's HTML", unit: '%', direction: 'at-least', pass: 25 },
    severity: 'minor',
    devices: 'desktop',
  },
  {
    id: 'dom.visible-labels',
    agentId: 'dom',
    scenarioId: 'dom.forms',
    verifies: 'Every shown form field has a label, not only a placeholder or a tooltip',
    oracle: {
      kind: 'heuristic',
      rule: 'a placeholder disappears as the person types and a title shows only on hover, so neither replaces a label (forms-audit)',
      reference: {
        source: 'W3C WAI Forms Tutorial',
        clause: 'Labeling Controls',
        url: 'https://www.w3.org/WAI/tutorials/forms/labels/',
      },
    },
    quality: { characteristic: 'interaction capability', subcharacteristic: 'self-descriptiveness' },
    severity: 'minor',
    devices: 'desktop',
  },
  {
    id: 'dom.required-fields',
    agentId: 'dom',
    scenarioId: 'dom.forms',
    verifies: 'A field its label marks as required is required in its markup too',
    oracle: {
      kind: 'standard',
      rule: 'information conveyed through presentation can be programmatically determined',
      reference: {
        source: 'WCAG 2.2',
        clause: '1.3.1',
        url: 'https://www.w3.org/TR/WCAG22/#info-and-relationships',
      },
    },
    quality: { characteristic: 'interaction capability', subcharacteristic: 'inclusivity' },
    severity: 'minor',
    devices: 'desktop',
  },
  {
    id: 'dom.input-purpose',
    agentId: 'dom',
    scenarioId: 'dom.forms',
    verifies:
      'A field that asks for an email, a phone, a name or an address says so with its type and autocomplete',
    oracle: {
      kind: 'heuristic',
      rule: 'fields about the user identify their purpose with autocomplete tokens, so browsers can fill them and phones show the right keyboard',
      reference: {
        source: 'WCAG 2.2',
        clause: '1.3.5',
        url: 'https://www.w3.org/TR/WCAG22/#identify-input-purpose',
      },
    },
    quality: { characteristic: 'interaction capability', subcharacteristic: 'operability' },
    severity: 'minor',
    devices: 'desktop',
  },
  {
    id: 'dom.dynamic-locators',
    agentId: 'dom',
    scenarioId: 'dom.dynamic-content',
    verifies:
      'The controls that show only after a menu, tab, accordion or search opens can be found by a resilient locator',
    oracle: {
      kind: 'heuristic',
      rule: 'tests find elements by role and name or by a test ID, not by structure (testability-selectors)',
      reference: {
        source: 'Playwright',
        clause: 'Best practices',
        url: 'https://playwright.dev/docs/best-practices',
      },
    },
    quality: { characteristic: 'maintainability', subcharacteristic: 'testability' },
    severity: 'info',
    devices: 'desktop',
  },
  {
    id: 'dom.search-suggestions',
    agentId: 'dom',
    scenarioId: 'dom.search',
    verifies:
      'A search field that shows suggestions as the person types tells assistive technology they are there',
    oracle: {
      kind: 'standard',
      rule: 'a field that controls a popup of suggestions has the combobox role, aria-expanded and aria-controls',
      reference: {
        source: 'WAI-ARIA APG',
        clause: 'Combobox Pattern',
        url: 'https://www.w3.org/WAI/ARIA/apg/patterns/combobox/',
      },
    },
    quality: { characteristic: 'interaction capability', subcharacteristic: 'inclusivity' },
    severity: 'major',
    devices: 'desktop',
  },
  {
    id: 'console.no-errors',
    agentId: 'console',
    scenarioId: 'console.core',
    verifies: 'The page loads without first-party uncaught exceptions or console errors',
    oracle: { kind: 'consistency', rule: 'a page that works logs no errors while it loads' },
    quality: { characteristic: 'reliability', subcharacteristic: 'faultlessness' },
    threshold: { metric: 'errors', unit: 'count', direction: 'at-most', pass: 0 },
    severity: 'major',
    devices: 'desktop',
  },
  {
    id: 'console.no-interaction-errors',
    agentId: 'console',
    scenarioId: 'console.interaction-smoke',
    verifies: 'Using the page controls raises no new uncaught exceptions or console errors',
    oracle: { kind: 'consistency', rule: 'a control that works logs no errors when it is used' },
    quality: { characteristic: 'reliability', subcharacteristic: 'faultlessness' },
    threshold: { metric: 'errors', unit: 'count', direction: 'at-most', pass: 0 },
    severity: 'major',
    devices: 'desktop',
  },
  {
    id: 'console.no-journey-errors',
    agentId: 'console',
    scenarioId: 'console.proposed-journeys',
    verifies: 'The journeys the lead composed for this page raise no uncaught exceptions or console errors',
    oracle: {
      kind: 'consistency',
      rule: 'controls that work log no errors, whatever order they are used in',
    },
    quality: { characteristic: 'reliability', subcharacteristic: 'faultlessness' },
    threshold: { metric: 'errors', unit: 'count', direction: 'at-most', pass: 0 },
    severity: 'major',
    devices: 'desktop',
  },
  {
    id: 'console.no-hydration-errors',
    agentId: 'console',
    scenarioId: 'console.hydration',
    verifies: 'The page hydrates without mismatches between the server HTML and the client render',
    oracle: { kind: 'consistency', rule: 'the HTML the server sends matches what the client renders' },
    quality: { characteristic: 'reliability', subcharacteristic: 'faultlessness' },
    threshold: { metric: 'hydration errors', unit: 'count', direction: 'at-most', pass: 0 },
    severity: 'major',
    devices: 'desktop',
  },
  {
    id: 'console.third-party-errors',
    agentId: 'console',
    scenarioId: 'console.third-party',
    verifies: 'Third-party scripts load without logging errors',
    oracle: {
      kind: 'heuristic',
      rule: 'a third-party script that logs errors may be a broken integration or an outdated embed',
    },
    quality: { characteristic: 'compatibility', subcharacteristic: 'interoperability' },
    threshold: { metric: 'third-party errors', unit: 'count', direction: 'at-most', pass: 0 },
    severity: 'minor',
    devices: 'desktop',
  },
  {
    id: 'network.no-failed-requests',
    agentId: 'network',
    scenarioId: 'network.core',
    verifies: "The page's own requests do not end in a client or server error",
    oracle: {
      kind: 'standard',
      rule: 'a 4xx or 5xx status means the request failed',
      reference: {
        source: 'RFC 9110',
        clause: '15',
        url: 'https://www.rfc-editor.org/rfc/rfc9110#section-15',
      },
    },
    quality: { characteristic: 'reliability', subcharacteristic: 'faultlessness' },
    threshold: { metric: 'failed first-party requests', unit: 'count', direction: 'at-most', pass: 0 },
    severity: 'major',
    devices: 'desktop',
  },
  {
    id: 'network.requests-complete',
    agentId: 'network',
    scenarioId: 'network.core',
    verifies: 'Every request the page makes reaches a server and gets an answer',
    oracle: {
      kind: 'consistency',
      rule: 'a resource the page asks for is reachable: no DNS, connection or TLS failure, and no port browsers refuse',
    },
    quality: { characteristic: 'reliability', subcharacteristic: 'availability' },
    threshold: { metric: 'failed connections', unit: 'count', direction: 'at-most', pass: 0 },
    severity: 'major',
    devices: 'desktop',
  },
  {
    id: 'network.no-mixed-content',
    agentId: 'network',
    scenarioId: 'network.core',
    verifies: 'An HTTPS page loads nothing over plain HTTP',
    oracle: {
      kind: 'standard',
      rule: 'a secure page blocks or upgrades the subresources it requests over plain HTTP',
      reference: {
        source: 'W3C Mixed Content',
        clause: '3',
        url: 'https://www.w3.org/TR/mixed-content/#categories',
      },
    },
    quality: { characteristic: 'security', subcharacteristic: 'integrity' },
    threshold: { metric: 'insecure subresources', unit: 'count', direction: 'at-most', pass: 0 },
    severity: 'major',
    devices: 'desktop',
  },
  {
    id: 'network.text-compression',
    agentId: 'network',
    scenarioId: 'network.core',
    verifies: 'Text responses over 1 KB travel compressed',
    oracle: {
      kind: 'heuristic',
      rule: "HTML, CSS, JavaScript, JSON and SVG over the tool's 1 KB limit are sent with gzip, Brotli or Zstandard",
      reference: {
        source: 'MDN',
        clause: 'Compression in HTTP',
        url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Compression',
      },
    },
    quality: { characteristic: 'performance efficiency', subcharacteristic: 'resource utilization' },
    threshold: { metric: 'uncompressed text responses', unit: 'count', direction: 'at-most', pass: 0 },
    severity: 'minor',
    devices: 'desktop',
  },
  {
    id: 'network.cache-policy',
    agentId: 'network',
    scenarioId: 'network.core',
    verifies: 'Content-hashed files are cached for at least a day, and the HTML document is revalidated',
    oracle: {
      kind: 'heuristic',
      rule: 'a file whose name carries its content hash can be cached for a year; HTML kept an hour or more outlives a deploy',
      reference: { source: 'RFC 9111', url: 'https://www.rfc-editor.org/rfc/rfc9111' },
    },
    quality: { characteristic: 'performance efficiency', subcharacteristic: 'resource utilization' },
    threshold: { metric: 'weak cache policies', unit: 'count', direction: 'at-most', pass: 0 },
    severity: 'minor',
    devices: 'desktop',
  },
  {
    id: 'network.ttfb',
    agentId: 'network',
    scenarioId: 'network.core',
    verifies: 'The server starts answering the page quickly',
    oracle: {
      kind: 'heuristic',
      rule: 'time to first byte: good up to 0.8 s, poor above 1.8 s, as a rough guide',
      reference: { source: 'web.dev', clause: 'TTFB', url: 'https://web.dev/articles/ttfb' },
    },
    quality: { characteristic: 'performance efficiency', subcharacteristic: 'time behaviour' },
    // No review band: a heuristic never fails, so everything above 800 ms is for review.
    threshold: { metric: 'TTFB', unit: 'ms', direction: 'at-most', pass: 800 },
    severity: 'minor',
    devices: 'desktop',
  },
  {
    id: 'network.https',
    agentId: 'network',
    scenarioId: 'network.security-headers',
    verifies: 'The page is served over HTTPS',
    oracle: {
      kind: 'standard',
      rule: 'TLS protects every connection between the client and an external HTTP service',
      reference: {
        source: 'OWASP ASVS 5.0',
        clause: '12.2.1',
        url: 'https://github.com/OWASP/ASVS/blob/v5.0.0_release/5.0/en/0x21-V12-Secure-Communication.md',
      },
    },
    quality: { characteristic: 'security', subcharacteristic: 'confidentiality' },
    severity: 'major',
    devices: 'desktop',
  },
  {
    id: 'network.security-headers',
    agentId: 'network',
    scenarioId: 'network.security-headers',
    verifies: 'The page sends the recommended security headers with sound values',
    oracle: {
      kind: 'standard',
      rule: 'HSTS on HTTPS, a CSP that restricts scripts, nosniff, framing protection and a Referrer-Policy',
      reference: {
        source: 'OWASP Secure Headers Project',
        clause: 'headers to add',
        url: 'https://github.com/OWASP/secure-headers-project/blob/3d1eecd0658159f73716afdbf346c86f4214cbcc/ci/headers_add.json',
      },
    },
    quality: { characteristic: 'security', subcharacteristic: 'integrity' },
    threshold: { metric: 'missing or weak headers', unit: 'count', direction: 'at-most', pass: 0 },
    severity: 'minor',
    devices: 'desktop',
  },
  {
    id: 'network.no-version-disclosure',
    agentId: 'network',
    scenarioId: 'network.security-headers',
    verifies: 'No response header reveals a software version',
    oracle: {
      kind: 'standard',
      rule: 'headers that disclose the technology and its version are removed',
      reference: {
        source: 'OWASP Secure Headers Project',
        clause: 'headers to remove',
        url: 'https://github.com/OWASP/secure-headers-project/blob/3d1eecd0658159f73716afdbf346c86f4214cbcc/ci/headers_remove.json',
      },
    },
    quality: { characteristic: 'security', subcharacteristic: 'confidentiality' },
    threshold: { metric: 'headers revealing a version', unit: 'count', direction: 'at-most', pass: 0 },
    severity: 'minor',
    devices: 'desktop',
  },
  {
    id: 'network.redirect-chain',
    agentId: 'network',
    scenarioId: 'network.redirects',
    verifies: 'The page is reached in at most two redirects, never through plain HTTP after HTTPS',
    oracle: {
      kind: 'heuristic',
      rule: 'each redirect costs a round trip, and a hop over plain HTTP can be intercepted',
    },
    quality: { characteristic: 'performance efficiency', subcharacteristic: 'time behaviour' },
    threshold: { metric: 'redirects', unit: 'count', direction: 'at-most', pass: 2 },
    severity: 'minor',
    devices: 'desktop',
  },
  {
    id: 'network.api-errors',
    agentId: 'network',
    scenarioId: 'network.api-health',
    verifies:
      "The page's API calls succeed: no error status, no GraphQL errors and no JSON that does not parse",
    oracle: {
      kind: 'standard',
      rule: 'a call answers with a success status and a body its client can use: JSON that parses (RFC 8259), and no errors list in a GraphQL response (GraphQL, section 7.1.2)',
      reference: {
        source: 'RFC 9110',
        clause: 'section 15',
        url: 'https://www.rfc-editor.org/rfc/rfc9110#section-15',
      },
    },
    quality: { characteristic: 'reliability', subcharacteristic: 'faultlessness' },
    threshold: { metric: 'failing endpoints', unit: 'count', direction: 'at-most', pass: 0 },
    severity: 'major',
    devices: 'desktop',
  },
  {
    id: 'network.api-latency',
    agentId: 'network',
    scenarioId: 'network.api-health',
    verifies: "The page's API calls answer within a second",
    oracle: {
      kind: 'heuristic',
      rule: "1 s is about the limit for the visitor's flow of thought to stay uninterrupted",
      reference: {
        source: 'Nielsen Norman Group, Response Times: The 3 Important Limits',
        url: 'https://www.nngroup.com/articles/response-times-3-important-limits/',
      },
    },
    quality: { characteristic: 'performance efficiency', subcharacteristic: 'time behaviour' },
    threshold: { metric: 'slowest call', unit: 'ms', direction: 'at-most', pass: 1_000 },
    severity: 'minor',
    devices: 'desktop',
  },
  {
    id: 'network.consent-reject-option',
    agentId: 'network',
    scenarioId: 'network.privacy-signals',
    verifies: 'The consent banner offers a way to reject non-necessary cookies on its first level',
    oracle: {
      kind: 'heuristic',
      rule: 'a button to reject all non-necessary cookies, as easy to see as the one to accept them; a signal for review, not a legal assessment',
      reference: {
        source: 'ANPD, Guia orientativo: Cookies e proteção de dados pessoais (2022)',
        clause: 'page 30',
        url: 'https://www.gov.br/anpd/pt-br/documentos-e-publicacoes/guia-orientativo-cookies-e-protecao-de-dados-pessoais.pdf',
      },
    },
    quality: { characteristic: 'security', subcharacteristic: 'confidentiality' },
    severity: 'minor',
    devices: 'desktop',
  },
  {
    id: 'network.no-tracking-before-consent',
    agentId: 'network',
    scenarioId: 'network.privacy-signals',
    verifies:
      'No third-party cookie is set, and no advertising, analytics or social media service is contacted, before any consent choice',
    oracle: {
      kind: 'heuristic',
      rule: 'cookies that need consent are off until the visitor chooses; services classified by the Third Party Web dataset; a signal for review, not a legal assessment',
      reference: {
        source: 'ANPD, Guia orientativo: Cookies e proteção de dados pessoais (2022)',
        clause: 'page 31',
        url: 'https://www.gov.br/anpd/pt-br/documentos-e-publicacoes/guia-orientativo-cookies-e-protecao-de-dados-pessoais.pdf',
      },
    },
    quality: { characteristic: 'security', subcharacteristic: 'confidentiality' },
    threshold: { metric: 'tracking signals before the choice', unit: 'count', direction: 'at-most', pass: 0 },
    severity: 'minor',
    devices: 'desktop',
  },
  {
    id: 'network.rejection-honored',
    agentId: 'network',
    scenarioId: 'network.privacy-signals',
    verifies:
      'After the visitor rejects cookies, no new third-party cookie is set and no advertising, analytics or social media service is contacted',
    oracle: {
      kind: 'heuristic',
      rule: 'a rejection is not undone by the page; a signal for review, not a legal assessment',
      reference: {
        source: 'ANPD, Guia orientativo: Cookies e proteção de dados pessoais (2022)',
        clause: 'page 33',
        url: 'https://www.gov.br/anpd/pt-br/documentos-e-publicacoes/guia-orientativo-cookies-e-protecao-de-dados-pessoais.pdf',
      },
    },
    quality: { characteristic: 'security', subcharacteristic: 'confidentiality' },
    threshold: {
      metric: 'tracking signals after the rejection',
      unit: 'count',
      direction: 'at-most',
      pass: 0,
    },
    severity: 'major',
    devices: 'desktop',
  },
  {
    id: 'network.search-requests',
    agentId: 'network',
    scenarioId: 'network.search',
    verifies: 'The requests the search makes while the visitor types succeed',
    oracle: {
      kind: 'consistency',
      rule: 'a request the page makes while the visitor types gets a successful answer',
    },
    quality: { characteristic: 'reliability', subcharacteristic: 'faultlessness' },
    threshold: { metric: 'failed search requests', unit: 'count', direction: 'at-most', pass: 0 },
    severity: 'major',
    devices: 'desktop',
  },
  {
    id: 'network.search-debounce',
    agentId: 'network',
    scenarioId: 'network.search',
    verifies: 'The search waits for a pause in typing before asking the server',
    oracle: {
      kind: 'heuristic',
      rule: 'about one request per character typed means no debounce: superseded requests load the server and can answer out of order',
    },
    quality: { characteristic: 'performance efficiency', subcharacteristic: 'resource utilization' },
    threshold: { metric: 'requests per character typed', unit: 'ratio', direction: 'at-most', pass: 0.5 },
    severity: 'minor',
    devices: 'desktop',
  },
  {
    id: 'network.search-latency',
    agentId: 'network',
    scenarioId: 'network.search',
    verifies: 'Search suggestions answer within a second',
    oracle: {
      kind: 'heuristic',
      rule: "1 s is about the limit for the visitor's flow of thought to stay uninterrupted",
      reference: {
        source: 'Nielsen Norman Group, Response Times: The 3 Important Limits',
        url: 'https://www.nngroup.com/articles/response-times-3-important-limits/',
      },
    },
    quality: { characteristic: 'performance efficiency', subcharacteristic: 'time behaviour' },
    threshold: { metric: 'slowest search request', unit: 'ms', direction: 'at-most', pass: 1_000 },
    severity: 'minor',
    devices: 'desktop',
  },
  {
    id: 'network.lazy-requests',
    agentId: 'network',
    scenarioId: 'network.lazy-requests',
    verifies: 'What the page loads as the visitor scrolls arrives',
    oracle: {
      kind: 'consistency',
      rule: 'a request made while scrolling, for content further down the page, gets a successful answer',
    },
    quality: { characteristic: 'reliability', subcharacteristic: 'faultlessness' },
    threshold: { metric: 'failed requests while scrolling', unit: 'count', direction: 'at-most', pass: 0 },
    severity: 'major',
    devices: 'desktop',
  },
  {
    id: 'network.third-party-main-thread',
    agentId: 'network',
    scenarioId: 'network.third-party-budget',
    verifies: 'No third-party script holds the main thread for 50 ms or more at once',
    oracle: {
      kind: 'heuristic',
      rule: "a task over 50 ms delays the page's response to input; lab time on the test machine",
      reference: {
        source: 'W3C Long Animation Frames API',
        url: 'https://w3c.github.io/long-animation-frames/',
      },
    },
    quality: { characteristic: 'performance efficiency', subcharacteristic: 'time behaviour' },
    threshold: {
      metric: 'third-party scripts with a long run',
      unit: 'count',
      direction: 'at-most',
      pass: 0,
    },
    severity: 'minor',
    devices: 'desktop',
  },
  {
    id: 'performance.lcp',
    agentId: 'performance',
    scenarioId: 'performance.core',
    verifies: 'The largest content element renders quickly',
    oracle: {
      kind: 'standard',
      rule: 'Largest Contentful Paint: good up to 2.5 s, poor above 4 s',
      reference: { source: 'Core Web Vitals', clause: 'LCP', url: 'https://web.dev/articles/lcp' },
    },
    quality: { characteristic: 'performance efficiency', subcharacteristic: 'time behaviour' },
    threshold: { metric: 'LCP', unit: 'ms', direction: 'at-most', pass: 2_500, review: 4_000 },
    severity: 'major',
    devices: 'all',
  },
  {
    id: 'performance.cls',
    agentId: 'performance',
    scenarioId: 'performance.core',
    verifies: 'The page does not shift its content as it loads',
    oracle: {
      kind: 'standard',
      rule: 'Cumulative Layout Shift: good up to 0.1, poor above 0.25',
      reference: { source: 'Core Web Vitals', clause: 'CLS', url: 'https://web.dev/articles/cls' },
    },
    quality: { characteristic: 'performance efficiency', subcharacteristic: 'time behaviour' },
    threshold: { metric: 'CLS', unit: 'score', direction: 'at-most', pass: 0.1, review: 0.25 },
    severity: 'major',
    devices: 'all',
  },
  {
    id: 'performance.tbt',
    agentId: 'performance',
    scenarioId: 'performance.core',
    verifies: 'Long tasks do not keep the main thread from answering while the page loads',
    oracle: {
      kind: 'standard',
      rule: 'Total Blocking Time, the lab proxy for responsiveness: good up to 200 ms, poor above 600 ms',
      reference: {
        source: 'Lighthouse',
        clause: 'Total Blocking Time',
        url: 'https://developer.chrome.com/docs/lighthouse/performance/lighthouse-total-blocking-time',
      },
    },
    quality: { characteristic: 'performance efficiency', subcharacteristic: 'time behaviour' },
    threshold: { metric: 'TBT', unit: 'ms', direction: 'at-most', pass: 200, review: 600 },
    severity: 'minor',
    devices: 'all',
  },
  {
    id: 'performance.fcp',
    agentId: 'performance',
    scenarioId: 'performance.core',
    verifies: 'The page shows its first content quickly',
    oracle: {
      kind: 'standard',
      rule: 'First Contentful Paint: good up to 1.8 s, poor above 3 s',
      reference: { source: 'web.dev', clause: 'FCP', url: 'https://web.dev/articles/fcp' },
    },
    quality: { characteristic: 'performance efficiency', subcharacteristic: 'time behaviour' },
    threshold: { metric: 'FCP', unit: 'ms', direction: 'at-most', pass: 1_800, review: 3_000 },
    severity: 'minor',
    devices: 'all',
  },
  {
    id: 'performance.lcp-request',
    agentId: 'performance',
    scenarioId: 'performance.core',
    verifies:
      'The image that is the largest content is requested early: not lazy-loaded, and found in the HTML the server sends',
    oracle: {
      kind: 'heuristic',
      rule: 'the LCP image should start loading as soon as the HTML arrives (performance-diagnosis)',
      reference: { source: 'web.dev', clause: 'Optimize LCP', url: 'https://web.dev/articles/optimize-lcp' },
    },
    quality: { characteristic: 'performance efficiency', subcharacteristic: 'time behaviour' },
    severity: 'minor',
    devices: 'all',
  },
  {
    id: 'performance.savings',
    agentId: 'performance',
    scenarioId: 'performance.core',
    verifies:
      'No fix Lighthouse estimates would save 100 ms or more, or 0.05 of layout shift, is left undone',
    oracle: {
      kind: 'heuristic',
      rule: "Lighthouse's insights estimate the saving of each fix from the run's trace",
      reference: {
        source: 'Chrome DevTools',
        clause: 'Performance insights',
        url: 'https://developer.chrome.com/docs/performance/insights',
      },
    },
    quality: { characteristic: 'performance efficiency', subcharacteristic: 'time behaviour' },
    severity: 'info',
    devices: 'all',
  },
  {
    id: 'performance.inp',
    agentId: 'performance',
    scenarioId: 'performance.interaction',
    verifies: "The page answers each of the safe interactions quickly, on a phone's slower CPU",
    oracle: {
      kind: 'standard',
      rule: 'Interaction to Next Paint: good up to 200 ms, poor above 500 ms; measured in the lab, never a field verdict',
      reference: { source: 'Core Web Vitals', clause: 'INP', url: 'https://web.dev/articles/inp' },
    },
    quality: { characteristic: 'performance efficiency', subcharacteristic: 'time behaviour' },
    threshold: { metric: 'INP', unit: 'ms', direction: 'at-most', pass: 200, review: 500 },
    severity: 'major',
    devices: 'mobile',
  },
  {
    id: 'performance.image-size',
    agentId: 'performance',
    scenarioId: 'performance.media-weight',
    verifies: 'No image sends 20 KB or more of pixels the screen cannot show at its pixel density',
    oracle: {
      kind: 'heuristic',
      rule: 'an image should be sent at about the size it shows, times the device pixel ratio',
      reference: {
        source: 'Lighthouse',
        clause: 'Properly size images',
        url: 'https://developer.chrome.com/docs/lighthouse/performance/uses-responsive-images',
      },
    },
    quality: { characteristic: 'performance efficiency', subcharacteristic: 'resource utilization' },
    severity: 'minor',
    devices: 'all',
  },
  {
    id: 'performance.image-format',
    agentId: 'performance',
    scenarioId: 'performance.media-weight',
    verifies: 'Images of 20 KB or more are sent as WebP or AVIF, not JPEG, PNG or GIF',
    oracle: {
      kind: 'heuristic',
      rule: 'WebP and AVIF carry the same image in fewer bytes than JPEG, PNG and GIF',
      reference: {
        source: 'Lighthouse',
        clause: 'Serve images in modern formats',
        url: 'https://developer.chrome.com/docs/lighthouse/performance/uses-webp-images',
      },
    },
    quality: { characteristic: 'performance efficiency', subcharacteristic: 'resource utilization' },
    severity: 'minor',
    devices: 'all',
  },
  {
    id: 'performance.offscreen-images',
    agentId: 'performance',
    scenarioId: 'performance.media-weight',
    verifies:
      'Images of 20 KB or more two screens or more below the top wait until the visitor scrolls near them',
    oracle: {
      kind: 'heuristic',
      rule: 'images far below the fold should be lazy-loaded, so the first screen loads first',
      reference: {
        source: 'web.dev',
        clause: 'Browser-level image lazy loading',
        url: 'https://web.dev/articles/browser-level-image-lazy-loading',
      },
    },
    quality: { characteristic: 'performance efficiency', subcharacteristic: 'resource utilization' },
    severity: 'minor',
    devices: 'all',
  },
  {
    id: 'performance.scroll-growth',
    agentId: 'performance',
    scenarioId: 'performance.infinite-scroll',
    verifies: 'A feed that grows as it scrolls keeps its DOM and its memory bounded',
    oracle: {
      kind: 'heuristic',
      rule: 'a long feed should keep a window of its items, not every item it ever showed',
      reference: {
        source: 'Lighthouse',
        clause: 'Avoid an excessive DOM size',
        url: 'https://developer.chrome.com/docs/lighthouse/performance/dom-size',
      },
    },
    quality: { characteristic: 'performance efficiency', subcharacteristic: 'resource utilization' },
    severity: 'minor',
    devices: 'desktop',
  },
  {
    id: 'performance.load-capacity',
    agentId: 'performance',
    scenarioId: 'performance.load-test',
    verifies:
      'On a local or verified target, the page keeps its errors under 5% and its p95 latency within five times the single-connection p95 as concurrent connections grow',
    oracle: {
      kind: 'heuristic',
      rule: 'a server should serve more concurrent visitors without failing or slowing down sharply; the knee depends on one client machine and one URL, so it is a lead, not a capacity figure',
      reference: { source: 'ISO/IEC 25010:2023', clause: 'Capacity' },
    },
    quality: { characteristic: 'performance efficiency', subcharacteristic: 'capacity' },
    severity: 'major',
    devices: 'desktop',
  },
];

const BY_ID = new Map(CHECKS.map((c) => [c.id, c]));

export function checkById(id: string): CheckDefinition | undefined {
  return BY_ID.get(id);
}

/** A check the code depends on; a missing one is a bug in the catalog, so it throws. */
export function requireCheck(id: string): CheckDefinition {
  const check = BY_ID.get(id);
  if (!check) throw new Error(`check ${id} is not in the catalog`);
  return check;
}
