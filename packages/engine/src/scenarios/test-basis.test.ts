import { describe, expect, it } from 'vitest';
import { briefFor, createPlan, DEFAULT_BUDGET } from '../orchestrator/plan.ts';
import { PageType, type SiteProfile } from '../schemas/contract.ts';
import { CATALOG } from './catalog.ts';
import { pageContext, PURPOSES, TECHNIQUES, techniquesFor } from './test-basis.ts';

const profile: SiteProfile = {
  url: 'https://example.com/',
  finalUrl: 'https://example.com/',
  redirects: [],
  pageType: 'store',
  rendering: 'server',
  language: { declared: 'pt-BR', alternates: [] },
  technologies: ['Next.js'],
  features: ['search', 'carousels'],
  inventory: {
    links: 9,
    buttons: 3,
    forms: 1,
    fields: 1,
    images: 20,
    iframes: 0,
    videos: 0,
    headings: 4,
    requests: 40,
    thirdPartyRequests: 0,
  },
  evidence: [],
};

describe('the test basis', () => {
  it('names a technique for every scenario of the catalog, and for no other', () => {
    expect(Object.keys(TECHNIQUES).sort()).toEqual(CATALOG.map((s) => s.id).sort());
  });

  it('says what visitors come for on every type of page', () => {
    for (const type of PageType.options) expect(PURPOSES[type].risks.length, type).toBeGreaterThan(0);
  });

  it('gives each brief the techniques of its own planned scenarios, each once', () => {
    const plan = createPlan(['visual', 'responsive'], profile);
    for (const { agentId, scenarios } of plan.agents) {
      const { techniques } = briefFor(agentId, DEFAULT_BUDGET, profile, { scenarios });
      expect(techniques).toEqual(techniquesFor(scenarios.map((s) => s.id)));
      expect(new Set(techniques).size).toBe(techniques.length);
      expect(techniques.length).toBeGreaterThan(1);
    }
  });

  it('describes the page by facts only: its purpose, risks, language and how it was tested', () => {
    const text = pageContext(profile, techniquesFor(['responsive.core']));
    expect(text).toContain('compare products and buy');
    expect(text).toContain('Language of the page: pt.');
    expect(text).toContain('Built with: Next.js.');
    expect(text).toContain('boundary value analysis');
    expect(text).not.toContain('https://');
  });
});
