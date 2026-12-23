import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { SiteProfile } from '../schemas/contract.ts';
import { CATALOG, PRIORITIES } from './catalog.ts';
import { planScenarios } from './planner.ts';

const scenariosDoc = readFileSync(new URL('../../../../docs/SCENARIOS.md', import.meta.url), 'utf8');

function profile(overrides: Partial<SiteProfile> = {}): SiteProfile {
  return {
    url: 'https://example.com/',
    finalUrl: 'https://example.com/',
    redirects: [],
    pageType: 'unknown',
    rendering: 'unknown',
    language: { alternates: [] },
    technologies: [],
    features: [],
    inventory: {
      links: 0,
      buttons: 0,
      forms: 0,
      fields: 0,
      images: 0,
      iframes: 0,
      videos: 0,
      headings: 0,
      requests: 0,
      thirdPartyRequests: 0,
    },
    evidence: [],
    ...overrides,
  };
}

const plan = (p: SiteProfile, agent: Parameters<typeof planScenarios>[0], targetVerified = false) =>
  planScenarios(agent, { profile: p, targetVerified });

describe('the catalog follows docs/SCENARIOS.md', () => {
  const rows = [...scenariosDoc.matchAll(/^\| `([a-z]+\.[a-z-]+)` \| ([^|]+) \|[^|]+\| `([a-z]+)` \|$/gm)];

  it('lists every documented scenario with its safety class, and no other', () => {
    const documented = rows.map(([, id, , safetyClass]) => `${id ?? ''} ${safetyClass ?? ''}`);
    expect(CATALOG.map((s) => `${s.id} ${s.safetyClass}`)).toEqual(documented);
  });

  it('marks as core exactly the scenarios documented to run always', () => {
    const always = rows.filter(([, , when]) => when?.trim() === 'Always').map(([, id]) => id);
    expect(CATALOG.filter((s) => s.core).map((s) => s.id)).toEqual(always);
  });

  it('ranks first, for each page type, the documented scenarios', () => {
    const section = scenariosDoc.slice(scenariosDoc.indexOf('## Priorities by page type'));
    for (const ids of Object.values(PRIORITIES)) {
      expect(section).toContain(ids.map((id) => `\`${id}\``).join(', '));
    }
    for (const id of Object.values(PRIORITIES).flat()) expect(CATALOG.some((s) => s.id === id)).toBe(true);
  });
});

describe('risk-based planning (ADR-0009, section 3)', () => {
  it('runs core scenarios everywhere and skips the inapplicable ones with the reason', () => {
    const { scenarios, skipped } = plan(profile(), 'visual');
    expect(scenarios.map((s) => s.id)).toEqual(['visual.core', 'visual.design', 'visual.lazy-media']);
    expect(skipped).toContainEqual({ id: 'visual.carousel', reason: 'not applicable: no carousel found' });
  });

  it('ranks the page type priorities first, in their order', () => {
    const store = profile({ pageType: 'store', features: ['carousels', 'search', 'lazy-media', 'menus'] });
    const ids = plan(store, 'visual').scenarios.map((s) => s.id);
    expect(ids.slice(0, 3)).toEqual(['visual.price-rendering', 'visual.carousel', 'visual.search']);
    expect(plan(store, 'visual').scenarios[0]?.reason).toBe(
      'the page is a product or product listing; ranked first for store pages',
    );
  });

  it('plans a signal reconnaissance cannot see at half the risk, for the agent to confirm', () => {
    const sticky = plan(profile(), 'responsive').scenarios.find((s) => s.id === 'responsive.sticky-coverage');
    expect(sticky).toEqual({
      id: 'responsive.sticky-coverage',
      reason: 'fixed and sticky elements show only in computed styles; the agent confirms it applies',
      risk: 0.5,
    });
  });

  it('reads hydration from the framework and the rendering mode', () => {
    const next = (rendering: SiteProfile['rendering']) =>
      plan(profile({ technologies: ['Next.js'], rendering }), 'console').scenarios.map((s) => s.id);
    expect(next('server')).toContain('console.hydration');
    expect(next('client')).not.toContain('console.hydration');
    expect(plan(profile({ technologies: ['Next.js'] }), 'console').scenarios).toContainEqual(
      expect.objectContaining({ id: 'console.hydration', risk: 0.5 }),
    );
  });

  it('plans a load test only on a verified target (ADR-0004)', () => {
    const ids = (verified: boolean) => plan(profile(), 'performance', verified).scenarios.map((s) => s.id);
    expect(ids(false)).not.toContain('performance.load-test');
    expect(ids(true)).toContain('performance.load-test');
  });

  it('skips the lowest risks past the cap, saying so', () => {
    const { scenarios, skipped } = planScenarios('network', { profile: profile(), targetVerified: false }, 2);
    expect(scenarios.map((s) => s.id)).toEqual(['network.core', 'network.privacy-signals']);
    expect(skipped).toContainEqual({
      id: 'network.security-headers',
      reason: 'out of budget: more than 2 scenarios',
    });
  });
});
