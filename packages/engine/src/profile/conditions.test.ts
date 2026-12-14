/** Unit tests for the skill condition vocabulary and how a profile meets a condition. */
import { describe, expect, it } from 'vitest';
import type { SiteProfile } from '../schemas/contract.ts';
import { conditionProblem, meetsCondition, pageLanguages } from './conditions.ts';

const profile = (overrides: Partial<SiteProfile> = {}): SiteProfile => ({
  url: 'https://loja.example/',
  finalUrl: 'https://loja.example/',
  redirects: [],
  pageType: 'store',
  rendering: 'client',
  language: { declared: 'en', text: 'pt', alternates: [] },
  technologies: ['Next.js', 'WordPress'],
  features: ['search', 'consent-banner'],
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
});

describe('conditionProblem', () => {
  it.each([
    'page-type:store',
    'feature:search',
    'feature:consent-banner',
    'rendering:client',
    'tech:nextjs',
    'tech:wordpress',
    'language:pt',
    'language:not-en',
    'target:verified',
  ])('accepts %s', (condition) => {
    expect(conditionProblem(condition)).toBeUndefined();
  });

  it.each([
    ['page-type:product', /^page-type "product" is not one of store, article/],
    ['feature:checkout', /^feature "checkout" is not one of forms, menus/],
    ['tech:Next.js', /^tech "Next.js" is not one of nextjs/],
    ['framework:nextjs', /^"framework" is not one of page-type, feature, rendering, tech, target, language$/],
    ['language:portuguese', /is not a language code/],
    ['target:owned', /^target "owned" is not one of verified$/],
    ['search', /^"search" is not one of/],
  ])('refuses %s', (condition, message) => {
    expect(conditionProblem(condition)).toMatch(message);
  });
});

describe('meetsCondition', () => {
  const facts = { profile: profile(), targetVerified: false };

  it.each([
    ['page-type:store', true],
    ['page-type:article', false],
    ['feature:search', true],
    ['feature:forms', false],
    ['rendering:client', true],
    ['tech:nextjs', true],
    ['tech:shopify', false],
    ['target:verified', false],
    ['page-type:product', false],
  ])('%s is %s', (condition, met) => {
    expect(meetsCondition(condition, facts)).toBe(met);
  });

  it('counts the declared and the read language, as primary subtags', () => {
    expect(meetsCondition('language:en', facts)).toBe(true);
    expect(meetsCondition('language:pt', facts)).toBe(true);
    expect(meetsCondition('language:not-en', facts)).toBe(true);
    expect(meetsCondition('language:es', facts)).toBe(false);
  });

  it('meets no language condition when the language is unknown', () => {
    const unknown = { profile: profile({ language: { alternates: ['pt-BR'] } }), targetVerified: false };
    expect(meetsCondition('language:not-en', unknown)).toBe(false);
    expect(meetsCondition('language:pt', unknown)).toBe(false);
  });

  it('meets target:verified only on a verified target', () => {
    expect(meetsCondition('target:verified', { ...facts, targetVerified: true })).toBe(true);
  });

  it('reads the page languages once each', () => {
    expect(pageLanguages(profile({ language: { declared: 'pt-BR', text: 'pt', alternates: [] } }))).toEqual([
      'pt',
    ]);
  });
});
