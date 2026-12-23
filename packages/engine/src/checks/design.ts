/**
 * The design criteria (ADR-0043; docs/CHECKS.md, Design): what the visual
 * agent measures to say how a page looks, beyond whether it is broken. Each
 * belongs to one of the four facets people judge a website's looks by
 * (Moshagen and Thielsch, 2010), and turns one measured fact into 0 to 100
 * points: 100 up to `good`, 0 from `poor` on, in a straight line between them.
 *
 * Taste has no standard, so every criterion is a heuristic: it never fails a
 * check and never touches the technical grade. The scales were set on 273
 * sites, 200 of them among the most accessed in Brazil (ADR-0048).
 */
import type { DesignFacts } from '../schemas/capture.ts';
import type { Reference } from '../schemas/contract.ts';
import type { CheckDefinition } from './catalog.ts';

/**
 * The four facets of visual aesthetics people tell apart on a website: how
 * clear it is, how much it has to look at, how its colors work together, and
 * how carefully and currently it is made.
 */
export const FACETS = ['simplicity', 'variety', 'color', 'craft'] as const;
export type Facet = (typeof FACETS)[number];

/** The values worth 100 points and none; whichever is larger, the points fall from one to the other. */
export interface Scale {
  good: number;
  poor: number;
}

export interface DesignCriterion {
  facet: Facet;
  /** The fact it reads (capture/design.ts). */
  metric: Exclude<keyof DesignFacts, 'examples'>;
  label: string;
  unit: '%' | 'count' | 'px' | 'x';
  scale: Scale;
  /** On a phone, where its scale differs. */
  phone?: Scale;
}

/** The measurement a criterion reports its points in, next to the value it read. */
export const DESIGN_SCORE = 'design score';
/** Points at or above this pass the criterion; below it, a person should look. */
export const DESIGN_PASS = 80;

export type DesignCheck = CheckDefinition & {
  /** `major` weighs more in the design grade (judge/rubric.ts). */
  severity: 'major' | 'minor';
  design: DesignCriterion;
};

const SOURCES = {
  wcagText: {
    source: 'WCAG 2.2',
    clause: '1.4.8 Visual Presentation',
    url: 'https://www.w3.org/TR/WCAG22/#visual-presentation',
  },
  wcagContrast: {
    source: 'WCAG 2.2',
    clause: '1.4.3 Contrast (Minimum)',
    url: 'https://www.w3.org/TR/WCAG22/#contrast-minimum',
  },
  wcagTarget: {
    source: 'WCAG 2.2',
    clause: '2.5.8 Target Size (Minimum)',
    url: 'https://www.w3.org/TR/WCAG22/#target-size-minimum',
  },
  complexity: {
    source: 'Reinecke et al., CHI 2013',
    clause: 'visual complexity',
    url: 'https://kgajos.seas.harvard.edu/papers/reinecke13aesthetics.pdf',
  },
  clutter: {
    source: 'Aalto Interface Metrics',
    clause: 'contour density',
    url: 'https://interfacemetrics.aalto.fi/',
  },
  visawi: {
    source: 'Moshagen and Thielsch, 2010',
    clause: 'VisAWI',
    url: 'https://www.uni-muenster.de/OWMS/uploads/drafts_thielsch/pdf/moshagen_2010.pdf',
  },
  ads: {
    source: 'Better Ads Standards',
    clause: 'Ad density higher than 30%',
    url: 'https://www.betterads.org/mobile-ad-density-higher-than-30/',
  },
  proximity: {
    source: 'Laws of UX',
    clause: 'Law of Proximity',
    url: 'https://lawsofux.com/law-of-proximity/',
  },
  hierarchy: {
    source: 'Nielsen Norman Group',
    clause: 'Visual Hierarchy in UX',
    url: 'https://www.nngroup.com/articles/visual-hierarchy-ux-definition/',
  },
  palette: {
    source: 'Nielsen Norman Group',
    clause: 'Using Color to Enhance Your Design',
    url: 'https://www.nngroup.com/articles/color-enhance-design/',
  },
  button: {
    source: 'GOV.UK Design System',
    clause: 'Button',
    url: 'https://design-system.service.gov.uk/components/button/',
  },
  typography: {
    source: 'U.S. Web Design System',
    clause: 'Typography',
    url: 'https://designsystem.digital.gov/components/typography/',
  },
  fonts: {
    source: 'Practical Typography',
    clause: 'Mixing fonts',
    url: 'https://practicaltypography.com/mixing-fonts.html',
  },
  rendering: {
    source: 'HTML Living Standard',
    clause: '15 Rendering',
    url: 'https://html.spec.whatwg.org/multipage/rendering.html',
  },
  obsolete: {
    source: 'HTML Living Standard',
    clause: '16 Obsolete features',
    url: 'https://html.spec.whatwg.org/multipage/obsolete.html',
  },
  tables: {
    source: 'HTML Living Standard',
    clause: '4.9.1 The table element',
    url: 'https://html.spec.whatwg.org/multipage/tables.html#the-table-element',
  },
  proportions: {
    source: 'Lighthouse',
    clause: 'Displays images with incorrect aspect ratio',
    url: 'https://developer.chrome.com/docs/lighthouse/best-practices/image-aspect-ratio',
  },
} as const satisfies Record<string, Reference>;

interface Row {
  id: string;
  verifies: string;
  rule: string;
  reference?: Reference;
  severity: DesignCheck['severity'];
}

const criterion = (
  { id, verifies, rule, reference, severity }: Row,
  design: DesignCriterion,
): DesignCheck => ({
  id: `visual.${id}`,
  agentId: 'visual',
  scenarioId: 'visual.design',
  verifies,
  oracle: { kind: 'heuristic', rule, ...(reference ? { reference } : {}) },
  // The home of a pleasing interface in the 2023 model, which its 2011 edition called user interface aesthetics.
  quality: { characteristic: 'interaction capability', subcharacteristic: 'user engagement' },
  severity,
  devices: 'showcase',
  design,
});

export const DESIGN_CHECKS: readonly DesignCheck[] = [
  criterion(
    {
      id: 'density',
      verifies: 'The first two screens hold no more texts than a visitor can take in',
      rule: 'people judge a site by its first impression, and visual complexity lowers it',
      reference: SOURCES.complexity,
      severity: 'major',
    },
    {
      facet: 'simplicity',
      metric: 'textBlocks',
      label: 'texts in the first two screens',
      unit: 'count',
      scale: { good: 30, poor: 120 },
      phone: { good: 20, poor: 80 },
    },
  ),
  criterion(
    {
      id: 'clutter',
      verifies: 'The first screen leaves the eye room to rest',
      rule: 'the more of a screen its contours fill, the more cluttered it looks',
      reference: SOURCES.clutter,
      severity: 'major',
    },
    {
      facet: 'simplicity',
      metric: 'contours',
      label: 'contours in the first screen',
      unit: '%',
      scale: { good: 0.09, poor: 0.25 },
      phone: { good: 0.14, poor: 0.35 },
    },
  ),
  criterion(
    {
      id: 'ads',
      verifies: 'Ads leave the first two screens to the content',
      rule: 'people reject pages where ads take over 30% of the content; less of them already compete with it',
      reference: SOURCES.ads,
      severity: 'major',
    },
    {
      facet: 'simplicity',
      metric: 'adSpace',
      label: 'ads in the first two screens',
      unit: '%',
      scale: { good: 0.02, poor: 0.3 },
    },
  ),
  criterion(
    {
      id: 'spacing',
      verifies: 'Texts keep enough space between them to read as separate things',
      rule: 'things close together read as one group',
      reference: SOURCES.proximity,
      severity: 'minor',
    },
    {
      facet: 'simplicity',
      metric: 'crowdedText',
      label: 'texts too close to another',
      unit: '%',
      scale: { good: 0.15, poor: 0.7 },
      phone: { good: 0.35, poor: 0.8 },
    },
  ),
  criterion(
    {
      id: 'alignment',
      verifies: 'Most of the text starts at a common left edge instead of being centered or justified',
      rule: 'most text should be consistently left-aligned; centered text has its place in short titles',
      reference: SOURCES.typography,
      severity: 'minor',
    },
    {
      facet: 'simplicity',
      metric: 'centeredText',
      label: 'text centered or justified',
      unit: '%',
      scale: { good: 0.4, poor: 1 },
    },
  ),
  criterion(
    {
      id: 'line-length',
      verifies: 'Paragraphs keep their lines short enough to follow',
      rule: 'lines of text run up to about 80 characters',
      reference: SOURCES.wcagText,
      severity: 'minor',
    },
    {
      facet: 'simplicity',
      metric: 'longLines',
      label: 'paragraphs with lines over 85 characters',
      unit: '%',
      scale: { good: 0.25, poor: 1 },
    },
  ),
  criterion(
    {
      id: 'hierarchy',
      verifies: 'A title clearly larger than the text says where to look first',
      rule: 'size shows what matters most; without contrast in scale, nothing stands out',
      reference: SOURCES.hierarchy,
      severity: 'minor',
    },
    {
      facet: 'variety',
      metric: 'typeScale',
      label: 'largest text over the body text',
      unit: 'x',
      scale: { good: 3, poor: 1.5 },
      phone: { good: 2, poor: 1 },
    },
  ),
  criterion(
    {
      id: 'imagery',
      verifies: 'The first screen has a picture or an illustration with presence',
      rule: 'a page with nothing to look at but text scores low in diversity, one of the facets of its looks',
      reference: SOURCES.visawi,
      severity: 'minor',
    },
    {
      facet: 'variety',
      metric: 'imagery',
      label: 'largest picture of the first screen',
      unit: '%',
      scale: { good: 0.2, poor: 0.05 },
      phone: { good: 0.2, poor: 0 },
    },
  ),
  criterion(
    {
      id: 'main-action',
      verifies: 'A button stands out and says what to do next',
      rule: "a button that stands out carries the page's main call to action",
      reference: SOURCES.button,
      severity: 'minor',
    },
    {
      facet: 'variety',
      metric: 'mainActions',
      label: 'buttons that stand out',
      unit: 'count',
      scale: { good: 1, poor: 0 },
    },
  ),
  criterion(
    {
      id: 'palette',
      verifies: 'Text and surfaces share a palette of few hues',
      rule: 'a palette is limited to about three colors',
      reference: SOURCES.palette,
      severity: 'minor',
    },
    {
      facet: 'color',
      metric: 'hues',
      label: 'hues in use',
      unit: 'count',
      scale: { good: 2, poor: 7 },
    },
  ),
  criterion(
    {
      id: 'link-color',
      verifies: "Links wear the site's own colors, not the browser's default blue and purple",
      rule: "a link the author did not style shows in the browser's default colors",
      reference: SOURCES.rendering,
      severity: 'major',
    },
    {
      facet: 'color',
      metric: 'defaultLinks',
      label: "links in the browser's colors",
      unit: '%',
      scale: { good: 0.02, poor: 0.6 },
    },
  ),
  criterion(
    {
      id: 'legibility',
      verifies: 'Text stands out from the color behind it',
      rule: 'text contrasts at least 4.5 to 1 with its background, 3 to 1 when it is large',
      reference: SOURCES.wcagContrast,
      severity: 'minor',
    },
    {
      facet: 'color',
      metric: 'faintText',
      label: 'text hard to tell from its background',
      unit: '%',
      scale: { good: 0.05, poor: 0.5 },
    },
  ),
  criterion(
    {
      id: 'text-size',
      verifies: 'Most of the text reads without effort, at 14 px or more as it shows on the screen',
      rule: 'body text is set at 16 px or about, and smaller text is kept for captions',
      reference: SOURCES.typography,
      severity: 'major',
    },
    {
      facet: 'craft',
      metric: 'smallText',
      label: 'text under 14 px',
      unit: '%',
      scale: { good: 0.35, poor: 1 },
    },
  ),
  criterion(
    {
      id: 'line-height',
      verifies: 'Paragraphs leave air between their lines',
      rule: 'long texts are set with a line height of about 1.5; short ones take less',
      reference: SOURCES.typography,
      severity: 'minor',
    },
    {
      facet: 'craft',
      metric: 'lineHeight',
      label: 'line height of paragraphs',
      unit: 'x',
      scale: { good: 1.35, poor: 1.1 },
    },
  ),
  criterion(
    {
      id: 'typeface',
      verifies: 'The page chooses its typeface instead of showing the one a browser falls back to',
      rule: 'text the author did not style shows in the default font of the browser, Times on most',
      reference: SOURCES.rendering,
      severity: 'major',
    },
    {
      facet: 'craft',
      metric: 'defaultFont',
      label: "text in the browser's font",
      unit: '%',
      scale: { good: 0.05, poor: 0.8 },
    },
  ),
  criterion(
    {
      id: 'font-families',
      verifies: 'Few typefaces share the page',
      rule: 'most pages can tolerate a second font, few a third, and almost none four or more; code and icons add their own',
      reference: SOURCES.fonts,
      severity: 'minor',
    },
    {
      facet: 'craft',
      metric: 'fontFamilies',
      label: 'typefaces in use',
      unit: 'count',
      scale: { good: 4, poor: 9 },
    },
  ),
  criterion(
    {
      id: 'control-size',
      verifies: 'Fields and buttons are tall enough to aim at and to look finished',
      rule: 'a target measures at least 24 px, and comfortable controls 30 px or more',
      reference: SOURCES.wcagTarget,
      severity: 'major',
    },
    {
      facet: 'craft',
      metric: 'controlHeight',
      label: 'usual height of fields and buttons',
      unit: 'px',
      scale: { good: 30, poor: 12 },
      phone: { good: 30, poor: 8 },
    },
  ),
  criterion(
    {
      id: 'control-style',
      verifies: "Fields and buttons follow the site's look, not the browser's default one",
      rule: 'a control the author did not style shows with the bevels and the grey of the browser',
      reference: SOURCES.rendering,
      severity: 'major',
    },
    {
      facet: 'craft',
      metric: 'plainControls',
      label: "fields and buttons in the browser's style",
      unit: '%',
      scale: { good: 0, poor: 0.8 },
    },
  ),
  criterion(
    {
      id: 'image-sharpness',
      verifies: 'Images have enough pixels for the size they show at',
      rule: 'an image shown larger than its own pixels looks blurred',
      severity: 'minor',
    },
    {
      facet: 'craft',
      metric: 'blurredImages',
      label: 'images enlarged past their pixels',
      unit: '%',
      scale: { good: 0.05, poor: 0.6 },
    },
  ),
  criterion(
    {
      id: 'image-proportions',
      verifies: 'Images keep their proportions',
      rule: 'an image shown at another aspect ratio than its own looks distorted',
      reference: SOURCES.proportions,
      severity: 'major',
    },
    {
      facet: 'craft',
      metric: 'stretchedImages',
      label: 'images stretched or squeezed',
      unit: '%',
      scale: { good: 0.05, poor: 0.5 },
    },
  ),
  criterion(
    {
      id: 'current-markup',
      verifies: 'The look comes from current CSS, not from elements and attributes HTML has retired',
      rule: 'authors must not use font, center, bgcolor and the other obsolete ways to style a page',
      reference: SOURCES.obsolete,
      severity: 'minor',
    },
    {
      facet: 'craft',
      metric: 'obsoleteMarkup',
      label: 'obsolete elements and attributes',
      unit: 'count',
      scale: { good: 2, poor: 60 },
    },
  ),
  criterion(
    {
      id: 'layout-tables',
      verifies: 'No table lays the page out',
      rule: 'tables must not be used as layout aids',
      reference: SOURCES.tables,
      severity: 'minor',
    },
    {
      facet: 'craft',
      metric: 'tableLayout',
      label: 'first screen laid out by a table',
      unit: '%',
      scale: { good: 0.05, poor: 0.5 },
    },
  ),
];

/** The points a measured value earns, from 0 to 100, on a computer or on a phone. */
export function pointsFor(value: number, { scale, phone }: DesignCriterion, onPhone: boolean): number {
  const { good, poor } = (onPhone ? phone : undefined) ?? scale;
  const reached = (value - poor) / (good - poor);
  return Math.round(Math.min(1, Math.max(0, reached)) * 100);
}
