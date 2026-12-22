/**
 * The scenario catalog (ADR-0009, section 2; docs/SCENARIOS.md): every
 * scenario as data, with the rule that decides whether it applies to a site
 * profile. A rule answers `unknown` when reconnaissance cannot see the signal,
 * such as a sticky header, which only computed styles reveal: the scenario is
 * then planned at a lower risk, and the agent skips it with the reason when the
 * signal is absent.
 */
import type { PageType, SiteProfile, SpecialistId } from '../schemas/contract.ts';
import type { ConditionFacts } from '../profile/conditions.ts';
import { techId } from '../profile/probes.ts';

/** What a scenario may do (docs/SCENARIOS.md, Safety classes). */
export type SafetyClass = 'passive' | 'interactive' | 'search' | 'load';

export interface Applicability {
  applies: boolean | 'unknown';
  reason: string;
}

export interface ScenarioDefinition {
  id: string;
  agentId: SpecialistId;
  safetyClass: SafetyClass;
  /** Core scenarios run on every site that is not blocked. */
  core: boolean;
  rule: (facts: ConditionFacts) => Applicability;
}

const yes = (reason: string): Applicability => ({ applies: true, reason });
const no = (reason: string): Applicability => ({ applies: false, reason });
const unknown = (reason: string): Applicability => ({ applies: 'unknown', reason });
const always: ScenarioDefinition['rule'] = () => yes('core scenario, runs on every site');

const has = (profile: SiteProfile, ...features: string[]): string | undefined =>
  features.find((f) => profile.features.includes(f));

/** A rule met by the first of `features` the profile lists. */
function anyFeature(label: string, ...features: string[]): ScenarioDefinition['rule'] {
  return ({ profile }) => {
    const found = has(profile, ...features);
    return found ? yes(`the page has ${found}`) : no(`no ${label} found`);
  };
}

/** Controls the safe action vocabulary can operate (ADR-0009, section 5). */
const INTERACTIVE = ['menus', 'tabs', 'accordions', 'dialogs', 'carousels'];
const interactiveControls = anyFeature('interactive controls', ...INTERACTIVE);
const interactiveOrSearch = anyFeature('interactive controls or search', ...INTERACTIVE, 'search');

/** The tool's threshold for a media-heavy page: any video, or this many images. */
export const MEDIA_HEAVY_IMAGES = 15;

function mediaHeavy({ inventory }: SiteProfile): string | undefined {
  if (inventory.videos > 0) return `${String(inventory.videos)} video(s)`;
  if (inventory.images >= MEDIA_HEAVY_IMAGES) return `${String(inventory.images)} images`;
  return undefined;
}

/** Frameworks that render on the server and hydrate in the browser. */
const HYDRATING = ['nextjs', 'nuxt', 'angular', 'vue', 'react', 'svelte', 'gatsby'];

const hydration: ScenarioDefinition['rule'] = ({ profile }) => {
  const framework = profile.technologies.find((t) => HYDRATING.includes(techId(t)));
  if (!framework) return no('no framework that hydrates was detected');
  if (profile.rendering === 'server') return yes(`${framework} renders on the server and hydrates`);
  if (profile.rendering === 'client') return no(`${framework} renders only in the browser`);
  return unknown(`${framework} detected; whether it renders on the server is unknown`);
};

const lazyMedia: ScenarioDefinition['rule'] = ({ profile }) => {
  const found = has(profile, 'lazy-media', 'infinite-scroll');
  return found ? yes(`the page has ${found}`) : unknown('a long page shows only after scrolling');
};

const mediaWeight: ScenarioDefinition['rule'] = ({ profile }) => {
  const media = mediaHeavy(profile) ?? has(profile, 'lazy-media');
  return media ? yes(`the page has ${media}`) : no('not a media-heavy page');
};

const orientation: ScenarioDefinition['rule'] = ({ profile }) => {
  if (profile.pageType === 'app') return yes('a web app');
  const media = mediaHeavy(profile);
  return media ? yes(`a media-heavy page: ${media}`) : no('neither a web app nor a media-heavy page');
};

const pageType =
  (type: PageType, label: string): ScenarioDefinition['rule'] =>
  ({ profile }) =>
    profile.pageType === type ? yes(`the page is ${label}`) : no(`the page is not ${label}`);

const S = (
  id: string,
  safetyClass: SafetyClass,
  rule: ScenarioDefinition['rule'] = always,
): ScenarioDefinition => ({
  id,
  agentId: id.slice(0, id.indexOf('.')) as SpecialistId,
  safetyClass,
  core: rule === always,
  rule,
});

/** Every scenario, in the order of docs/SCENARIOS.md. */
export const CATALOG: readonly ScenarioDefinition[] = [
  S('visual.core', 'passive'),
  S('visual.design', 'passive'),
  S('visual.lazy-media', 'interactive', lazyMedia),
  S('visual.carousel', 'interactive', anyFeature('carousel', 'carousels')),
  S('visual.tabs-accordions', 'interactive', anyFeature('tabs or accordions', 'tabs', 'accordions')),
  S('visual.dialogs', 'interactive', anyFeature('dialogs', 'dialogs')),
  S('visual.price-rendering', 'passive', pageType('store', 'a product or product listing')),
  S('visual.search', 'search', anyFeature('search field', 'search')),
  S('responsive.core', 'passive'),
  S('responsive.mobile-navigation', 'interactive', ({ profile }) =>
    has(profile, 'menus') && profile.inventory.links > 0
      ? yes('navigation with links')
      : no('no navigation with links'),
  ),
  S('responsive.sticky-coverage', 'interactive', () =>
    unknown('fixed and sticky elements show only in computed styles'),
  ),
  S('responsive.orientation', 'interactive', orientation),
  S('dom.core', 'passive'),
  S('dom.seo', 'passive'),
  S('dom.forms', 'passive', anyFeature('forms', 'forms')),
  S(
    'dom.dynamic-content',
    'interactive',
    anyFeature('menus, tabs, accordions or dialogs', ...INTERACTIVE.slice(0, 4)),
  ),
  S('dom.repeated-items', 'passive', ({ profile }) =>
    profile.pageType === 'store'
      ? yes('product cards repeat')
      : unknown('repeated items show only in the DOM'),
  ),
  S('dom.in-page-links', 'passive', () => unknown('fragment links are checked against the DOM')),
  S('dom.search', 'search', anyFeature('search field', 'search')),
  S('console.core', 'passive'),
  S('console.interaction-smoke', 'interactive', interactiveOrSearch),
  // The lead adds it, with the journeys it composed, when Claude is on (ADR-0031).
  S('console.proposed-journeys', 'interactive', () =>
    no('it runs only the journeys the lead composes with Claude'),
  ),
  S('console.hydration', 'passive', hydration),
  S('console.third-party', 'passive', anyFeature('third-party requests', 'third-party-requests')),
  S('network.core', 'passive'),
  // Reconnaissance profiles HTML documents only, so the rule always holds once a profile exists.
  S('network.security-headers', 'passive', () => yes('the main document is HTML')),
  S('network.privacy-signals', 'passive'),
  S('network.api-health', 'passive', ({ profile }) =>
    profile.pageType === 'app' || profile.rendering === 'client'
      ? yes('content is built by scripts that call APIs')
      : unknown('API calls show on the network during the run'),
  ),
  S('network.search', 'passive', anyFeature('search field', 'search')),
  S(
    'network.lazy-requests',
    'interactive',
    anyFeature('lazy content or infinite scroll', 'lazy-media', 'infinite-scroll'),
  ),
  S('network.third-party-budget', 'passive', anyFeature('third-party requests', 'third-party-requests')),
  S('network.redirects', 'passive', ({ profile }) =>
    profile.redirects.length > 0
      ? yes(`${String(profile.redirects.length)} redirect(s) before the page`)
      : no('the main document was not redirected'),
  ),
  S('performance.core', 'passive'),
  S('performance.interaction', 'interactive', interactiveControls),
  S('performance.media-weight', 'passive', mediaWeight),
  S('performance.infinite-scroll', 'interactive', anyFeature('infinite scroll', 'infinite-scroll')),
  S('performance.load-test', 'load', ({ targetVerified }) =>
    targetVerified
      ? yes('a local or verified target, and the user confirmed the load test (ADR-0004)')
      : no('load runs only on a local or verified target the user confirmed (ADR-0004)'),
  ),
];

/** Scenarios ranked first for each page type (docs/SCENARIOS.md, Priorities by page type). */
export const PRIORITIES: Readonly<Partial<Record<PageType, readonly string[]>>> = {
  store: [
    'visual.price-rendering',
    'visual.carousel',
    'dom.repeated-items',
    'visual.search',
    'performance.media-weight',
  ],
  article: [
    'visual.lazy-media',
    'performance.media-weight',
    'network.third-party-budget',
    'responsive.sticky-coverage',
  ],
  app: ['console.interaction-smoke', 'network.api-health', 'console.hydration', 'dom.dynamic-content'],
  docs: ['dom.search', 'responsive.mobile-navigation', 'dom.in-page-links', 'responsive.core'],
  landing: ['visual.design', 'performance.core', 'visual.core', 'responsive.core', 'dom.seo'],
  form: ['dom.forms', 'responsive.core', 'network.privacy-signals'],
};
