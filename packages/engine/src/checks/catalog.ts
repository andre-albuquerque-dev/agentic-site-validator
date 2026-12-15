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

export type DeviceScope = 'all' | 'mobile' | 'desktop';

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
