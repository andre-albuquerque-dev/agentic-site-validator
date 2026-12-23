/**
 * The test basis of a page (ADR-0046): what its visitors come to do, what a
 * failure costs them there, and the ISTQB techniques each agent applies in
 * its planned scenarios. "Testing is context dependent" (CTFL v4.0.1, 1.3):
 * the same defect hurts a store and a manual in different ways. It is written
 * by rule from the site profile, travels in every brief and, with Claude on,
 * in the prompts. It never changes a check, a severity or a grade.
 */
import type { PageType, SiteProfile } from '../schemas/contract.ts';
import { pageLanguages } from '../profile/conditions.ts';

export interface PagePurpose {
  /** What a visitor comes to do. */
  goal: string;
  /** What fails them the most on this type of page, the worst first. */
  risks: readonly string[];
}

export const PURPOSES: Readonly<Record<PageType, PagePurpose>> = {
  store: {
    goal: 'compare products and buy with confidence',
    risks: [
      'a price, a photo or the buy button missing, wrong or covered',
      'a slow or jumping page that loses the sale',
      'a page that works on a computer and not on a phone',
    ],
  },
  article: {
    goal: 'read a text without effort',
    risks: [
      'text too small, too pale or in lines too long',
      'ads, banners and media that push or cover the text',
      'third-party scripts that delay the reading',
    ],
  },
  app: {
    goal: 'finish a task and trust the result',
    risks: [
      'a control that does nothing or throws an error',
      'an API failure the page hides or does not explain',
      'a control a keyboard or a screen reader cannot use',
    ],
  },
  docs: {
    goal: 'find one answer quickly',
    risks: [
      'a search or an index that does not lead to the answer',
      'links to parts of the page that do not exist',
      'code and tables that do not fit a phone',
    ],
  },
  landing: {
    goal: 'understand the offer in seconds and take the next step',
    risks: [
      'no clear title or no button that stands out',
      'a slow first screen',
      'a dated or careless look that costs trust',
    ],
  },
  form: {
    goal: 'fill the form once and get it right',
    risks: [
      'fields without labels or with a wrong keyboard on a phone',
      'fields and buttons too small to tap',
      'personal data sent without protection or notice',
    ],
  },
  error: {
    goal: 'learn what happened and find the way back',
    risks: ['a message that does not explain', 'no link to go on'],
  },
  unknown: {
    goal: 'do what the page promises in its title and its buttons',
    risks: ['the main content or the main action missing, covered or slow'],
  },
};

/** What each scenario does in the words of a tester: an ISTQB technique (CTFL v4.0.1, chapter 4) and where it is used. */
export const TECHNIQUES: Readonly<Record<string, readonly string[]>> = {
  'visual.core': ['error guessing: the known ways a page renders wrong'],
  'visual.design': ['checklist-based testing: the 22 design criteria, on a computer and on a phone'],
  'visual.lazy-media': ['state transition testing: media before and after the scroll'],
  'visual.carousel': [
    'state transition testing: each slide',
    'boundary value analysis: first and last slide',
  ],
  'visual.tabs-accordions': ['state transition testing: each panel, open and closed'],
  'visual.dialogs': ['state transition testing: each dialog opens, and Escape closes it'],
  'visual.price-rendering': ['equivalence partitioning: one product card per template'],
  'visual.search': ['equivalence partitioning: a term that should match and one that should not'],
  'responsive.core': [
    'equivalence partitioning: phones, tablets and computers',
    'boundary value analysis: the width where a failure starts, down to 320 CSS px',
  ],
  'responsive.mobile-navigation': ['state transition testing: the menu opens, shows every link and closes'],
  'responsive.sticky-coverage': ['boundary value analysis: the share of the screen fixed elements may take'],
  'responsive.orientation': ['equivalence partitioning: portrait and landscape'],
  'dom.core': [
    'checklist-based testing: WCAG 2.2 at levels A and AA',
    'static testing: the delivered markup',
  ],
  'dom.seo': ['checklist-based testing: what search engines need to read the page'],
  'dom.forms': ['checklist-based testing: labels, types and autocomplete of every field'],
  'dom.dynamic-content': ['state transition testing: what each opened control reveals'],
  'dom.repeated-items': ['equivalence partitioning: one item per template'],
  'dom.in-page-links': ['static testing: every link to a part of the page has its target'],
  'dom.search': ['equivalence partitioning: a term that should match and one that should not'],
  'console.core': ['error guessing: errors while the page loads', 'confirmation testing: a second load'],
  'console.interaction-smoke': ['state transition testing: no safe action may raise an error'],
  'console.proposed-journeys': ['exploratory testing: the journeys the lead composed for this page'],
  'console.hydration': ['error guessing: server and browser rendering different content'],
  'console.third-party': ["equivalence partitioning: the page's own scripts and other sites'"],
  'network.core': [
    'equivalence partitioning: requests by party and by type',
    'confirmation testing: a second load',
  ],
  'network.security-headers': ['checklist-based testing: the OWASP list of security headers'],
  'network.privacy-signals': [
    'decision table testing: banner, choice offered and trackers before the choice',
  ],
  'network.api-health': ['error guessing: failures behind a success status'],
  'network.search': ['equivalence partitioning: a search that finds and one that does not'],
  'network.lazy-requests': ['state transition testing: requests before and after the scroll'],
  'network.third-party-budget': ['boundary value analysis: weight and time taken by other sites'],
  'network.redirects': ['static testing: each hop between the address and the page'],
  'performance.core': [
    'boundary value analysis: the Core Web Vitals limits, per preset',
    'repeated measurement: a result near a limit is measured again',
  ],
  'performance.interaction': ['boundary value analysis: the 200 ms limit for a response to an action'],
  'performance.media-weight': ['boundary value analysis: image weight for the size shown'],
  'performance.infinite-scroll': ['state transition testing: memory and speed as the page grows'],
  'performance.load-test': ['boundary value analysis: the load at which answers slow down or fail'],
};

/** The techniques an agent's planned scenarios call for, each once, the riskiest scenario first. */
export function techniquesFor(scenarioIds: readonly string[]): string[] {
  return [...new Set(scenarioIds.flatMap((id) => TECHNIQUES[id] ?? []))];
}

/** Technologies and features named in a prompt, at most. */
const NAMED = 12;

/**
 * The page's context for a prompt: facts and rules only, no page text, since
 * page text is data an agent must never take for instructions.
 */
export function pageContext(
  profile: Pick<SiteProfile, 'pageType' | 'rendering' | 'language' | 'technologies' | 'features'>,
  techniques: readonly string[] = [],
): string {
  const { goal, risks } = PURPOSES[profile.pageType];
  const languages = pageLanguages(profile);
  const lines = [
    `Type of page: ${profile.pageType}. A visitor comes to ${goal}.`,
    `What hurts them the most here: ${risks.join('; ')}.`,
    ...(languages.length > 0 ? [`Language of the page: ${languages.join(', ')}.`] : []),
    ...(profile.rendering === 'unknown' ? [] : [`Rendered in: the ${profile.rendering}.`]),
    ...(profile.technologies.length > 0
      ? [`Built with: ${profile.technologies.slice(0, NAMED).join(', ')}.`]
      : []),
    ...(profile.features.length > 0 ? [`It has: ${profile.features.slice(0, NAMED).join(', ')}.`] : []),
    ...(techniques.length > 0 ? [`How you tested it: ${techniques.join('; ')}.`] : []),
  ];
  return lines.join('\n');
}
