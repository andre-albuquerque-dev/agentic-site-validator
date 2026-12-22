/**
 * What reconnaissance reads from the page (ADR-0009, section 1): structured
 * data, counts of elements, and markers of technologies, features and
 * obstacles. The markers are data, matched in the page by one generic
 * function, so adding one is a table row with a fixture test. Nothing read
 * here is stored except counts and the names of what matched; the text
 * sample only feeds the wording rules.
 */
import type { Page } from 'playwright';
import { measure } from '../browser/natives.ts';
import { CHALLENGES, COUNTS, FEATURES, TECHNOLOGIES, type CountName, type Probe } from './probes.ts';

export interface ProbeHit {
  name: string;
  signal: string;
  count: number;
}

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
  const signals = await measure(page, collectSignals, COLLECT_ARGS);
  return { ...signals, structuredTypes: await measure(page, structuredTypes) };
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
