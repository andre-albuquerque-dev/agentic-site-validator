/**
 * What reconnaissance reads from the page (ADR-0009, section 1): structured
 * data, counts of elements, and markers of technologies, features and
 * obstacles. The markers are data, matched in the page by one generic
 * function, so adding one is a table row with a fixture test. Nothing read
 * here is stored except counts and the names of what matched; the text
 * sample only feeds the wording rules.
 */
import type { Page } from 'playwright';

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

export interface ProbeHit {
  name: string;
  signal: string;
  count: number;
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

export interface PageSignals {
  title: string;
  /** The root element's `lang` attribute, as written. */
  lang: string | undefined;
  /** `hreflang` values of the page's alternate links, as written. */
  hreflangs: string[];
  generator: string | undefined;
  ogType: string | undefined;
  /** `@type` values of JSON-LD and the last segment of microdata `itemtype`s. */
  structuredTypes: string[];
  /** Length of the rendered text, whitespace collapsed. */
  textLength: number;
  /** The start of the rendered text, for wording rules only. */
  text: string;
  /** Names of links and buttons, for wording rules only. */
  controlNames: string[];
  counts: Record<CountName, number>;
  technologies: ProbeHit[];
  features: ProbeHit[];
  challenges: ProbeHit[];
}

export interface CollectArgs {
  technologies: readonly Probe[];
  features: readonly Probe[];
  challenges: readonly Probe[];
  counts: Readonly<Record<CountName, string>>;
  textSample: number;
  maxNames: number;
  maxHreflangs: number;
}

/** Reads the page in two evaluations: the markers and counts, then the structured data. */
export async function readSignals(page: Page): Promise<PageSignals> {
  const signals = await page.evaluate(collectSignals, COLLECT_ARGS);
  return { ...signals, structuredTypes: await page.evaluate(structuredTypes) };
}

export const COLLECT_ARGS: CollectArgs = {
  technologies: TECHNOLOGIES,
  features: FEATURES,
  challenges: CHALLENGES,
  counts: COUNTS,
  textSample: 3_000,
  maxNames: 100,
  maxHreflangs: 50,
};

/** Runs in the page: every argument arrives as data, and nothing outside this function is in scope. */
export function collectSignals(args: CollectArgs): Omit<PageSignals, 'structuredTypes'> {
  const all = (selector: string) => {
    try {
      return document.querySelectorAll(selector).length;
    } catch {
      return 0;
    }
  };
  const roots = [...document.body.children];
  const probe = (list: readonly Probe[]): ProbeHit[] =>
    list.flatMap((p): ProbeHit[] => {
      for (const selector of p.selectors ?? []) {
        const count = all(selector);
        if (count >= (p.min ?? 1)) return [{ name: p.name, signal: selector, count }];
      }
      const global = (p.globals ?? []).find((name) => name in window);
      if (global) return [{ name: p.name, signal: `window.${global}`, count: 1 }];
      const prefix = p.keyPrefix;
      if (prefix && roots.some((e) => Object.keys(e).some((key) => key.startsWith(prefix)))) {
        return [{ name: p.name, signal: `a root element with ${prefix}…`, count: 1 }];
      }
      return [];
    });
  const meta = (selector: string) => document.querySelector(selector)?.getAttribute('content') ?? undefined;
  const text = document.body.innerText.replace(/\s+/g, ' ').trim();
  const named = document.querySelectorAll('a[href], button, [role="button"], input[type="submit"]');
  const controlNames = [...named]
    .slice(0, args.maxNames)
    .map((e) =>
      (e.getAttribute('aria-label') ?? (e instanceof HTMLInputElement ? e.value : e.textContent))
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80),
    );
  const hreflangs = [...document.querySelectorAll('link[rel~="alternate" i][hreflang]')]
    .map((e) => e.getAttribute('hreflang') ?? '')
    .filter(Boolean);
  const counts = Object.fromEntries(
    Object.entries(args.counts).map(([name, selector]) => [name, all(selector)]),
  ) as Record<CountName, number>;
  return {
    title: document.title,
    lang: document.documentElement.getAttribute('lang') ?? undefined,
    hreflangs: [...new Set(hreflangs)].slice(0, args.maxHreflangs),
    generator: meta('meta[name="generator" i]'),
    ogType: meta('meta[property="og:type" i]'),
    textLength: text.length,
    text: text.slice(0, args.textSample),
    controlNames: controlNames.filter(Boolean),
    counts,
    technologies: probe(args.technologies),
    features: probe(args.features),
    challenges: probe(args.challenges),
  };
}

/** Runs in the page: `@type` values of JSON-LD, including `@graph`, and the last segment of microdata `itemtype`s. */
export function structuredTypes(): string[] {
  const types: string[] = [];
  const walk = (node: unknown, depth: number): void => {
    if (depth > 6 || node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
      return;
    }
    const record = node as Record<string, unknown>;
    const type = record['@type'];
    for (const t of Array.isArray(type) ? type : [type]) if (typeof t === 'string') types.push(t);
    walk(record['@graph'], depth + 1);
    walk(record.mainEntity, depth + 1);
  };
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      walk(JSON.parse(script.textContent), 0);
    } catch {
      // Malformed JSON-LD says nothing about the page type.
    }
  }
  for (const element of document.querySelectorAll('[itemtype]')) {
    const last = (element.getAttribute('itemtype') ?? '').split('/').pop();
    if (last) types.push(last);
  }
  return [...new Set(types)];
}
