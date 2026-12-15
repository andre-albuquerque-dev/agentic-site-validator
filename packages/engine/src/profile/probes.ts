/**
 * What reconnaissance looks for in a page (ADR-0009, section 1): markers of
 * technologies, features and obstacles, and the elements it counts. Plain data,
 * with no browser types, so the skill conditions (conditions.ts) and the docs
 * check share one vocabulary with the code that reads pages (signals.ts).
 */

/** A marker: the first selector, window global or element key prefix found is the evidence. */
export interface Probe {
  name: string;
  selectors?: readonly string[];
  globals?: readonly string[];
  /** A property name prefix on the body's top-level elements, as frameworks attach their roots. */
  keyPrefix?: string;
  /** How many elements the selector must match; 1 by default. */
  min?: number;
}

/**
 * Technologies by the markers their builds leave in the page. A `generator`
 * meta tag also names one, in classify.ts.
 */
export const TECHNOLOGIES: readonly Probe[] = [
  {
    name: 'Next.js',
    selectors: ['script#__NEXT_DATA__', 'script[src*="/_next/static/"]'],
    globals: ['__NEXT_DATA__', '__next_f'],
  },
  { name: 'Nuxt', selectors: ['#__nuxt', 'script[src*="/_nuxt/"]'], globals: ['__NUXT__'] },
  { name: 'Angular', selectors: ['[ng-version]'] },
  { name: 'Vue', selectors: ['[data-v-app]'], globals: ['__VUE__'] },
  { name: 'React', selectors: ['[data-reactroot]'], keyPrefix: '__reactContainer$' },
  { name: 'Svelte', selectors: ['[class*="svelte-"]'] },
  { name: 'Gatsby', selectors: ['#___gatsby'] },
  {
    name: 'WordPress',
    selectors: ['link[href*="/wp-content/"]', 'script[src*="/wp-content/"]', 'script[src*="/wp-includes/"]'],
  },
  {
    name: 'Shopify',
    selectors: ['script[src*="cdn.shopify.com"]', 'link[href*="cdn.shopify.com"]'],
    globals: ['Shopify'],
  },
  { name: 'jQuery', globals: ['jQuery'] },
];

/** Interface features that decide which scenarios apply (docs/SCENARIOS.md). */
export const FEATURES: readonly Probe[] = [
  { name: 'forms', selectors: ['form'] },
  {
    name: 'menus',
    selectors: ['nav', '[role="navigation"]', '[aria-haspopup="menu"]', '[aria-haspopup="true"]'],
  },
  { name: 'tabs', selectors: ['[role="tablist"]'] },
  { name: 'accordions', selectors: ['details > summary', '[class*="accordion" i]'] },
  {
    name: 'dialogs',
    selectors: ['dialog', '[role="dialog"]', '[aria-modal="true"]', '[aria-haspopup="dialog"]'],
  },
  {
    name: 'carousels',
    selectors: [
      '[aria-roledescription="carousel" i]',
      '[class*="carousel" i]',
      '[class*="swiper" i]',
      '[class*="slick" i]',
      '[class*="splide" i]',
    ],
  },
  { name: 'lazy-media', selectors: ['img[loading="lazy"]', 'iframe[loading="lazy"]', 'img[data-src]'] },
  {
    name: 'video',
    selectors: [
      'video',
      'iframe[src*="youtube.com/embed"]',
      'iframe[src*="youtube-nocookie.com"]',
      'iframe[src*="player.vimeo.com"]',
    ],
  },
  { name: 'iframes', selectors: ['iframe'] },
  { name: 'language-switcher', selectors: ['link[rel="alternate"][hreflang]'], min: 2 },
  {
    name: 'search',
    selectors: ['input[type="search"]', '[role="search"]', 'form[action*="search" i]', 'input[name="q"]'],
  },
];

/** Bot challenges and CAPTCHAs. A CAPTCHA alone may guard a form; classify.ts decides when it blocks. */
export const CHALLENGES: readonly Probe[] = [
  {
    name: 'Cloudflare challenge',
    selectors: [
      '#challenge-form',
      '#cf-challenge-running',
      'script[src*="/cdn-cgi/challenge-platform/"]',
      'iframe[src*="challenges.cloudflare.com"]',
      '.cf-turnstile',
    ],
  },
  { name: 'reCAPTCHA', selectors: ['.g-recaptcha', 'iframe[src*="/recaptcha/"]'] },
  { name: 'hCaptcha', selectors: ['.h-captcha', 'iframe[src*="hcaptcha.com"]'] },
  { name: 'DataDome', selectors: ['iframe[src*="captcha-delivery.com"]'] },
  { name: 'HUMAN (PerimeterX)', selectors: ['#px-captcha'] },
];

/** Elements counted for the inventory and the page-type rules. */
export const COUNTS = {
  links: 'a[href]',
  buttons: 'button, [role="button"], input[type="button"], input[type="submit"]',
  forms: 'form',
  fields:
    'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), textarea, select',
  passwordFields: 'input[type="password"]',
  images: 'img',
  iframes: 'iframe',
  videos: 'video',
  headings: 'h1, h2, h3, h4, h5, h6',
  h1: 'h1',
  sections: 'section',
  articles: 'article',
  codeBlocks: 'pre',
  navs: 'nav, [role="navigation"]',
  times: 'time[datetime]',
  applications: '[role="application"]',
} as const;

export type CountName = keyof typeof COUNTS;

/** Features reconnaissance observes outside the markup: on the network, in the consent step and on the readiness ladder. */
export const OBSERVED_FEATURES = [
  'consent-banner',
  'infinite-scroll',
  'no-https',
  'third-party-requests',
] as const;
export type ObservedFeature = (typeof OBSERVED_FEATURES)[number];

/** Every feature a profile can list. */
export const FEATURE_NAMES: readonly string[] = [...FEATURES.map((f) => f.name), ...OBSERVED_FEATURES];

/** A technology's name as a condition value: lower-case letters and digits, such as `nextjs` for `Next.js`. */
export const techId = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The technologies a skill condition may name: those the markers detect. */
export const TECH_IDS: readonly string[] = TECHNOLOGIES.map((t) => techId(t.name));
