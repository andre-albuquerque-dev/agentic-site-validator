/** Unit tests for the profile rules, on synthetic signals. Golden tests on real pages are in reconnaissance.test.ts. */
import { describe, expect, it } from 'vitest';
import {
  buildProfile,
  generatorName,
  obstacleOf,
  pageTypeOf,
  renderingOf,
  siteOf,
  type ProfileInput,
} from './classify.ts';
import { COUNTS, type CountName } from './probes.ts';
import type { PageSignals } from './signals.ts';

const noCounts = Object.fromEntries(Object.keys(COUNTS).map((k) => [k, 0])) as Record<CountName, number>;

function input(signals: Partial<PageSignals> = {}, rest: Partial<ProfileInput> = {}): ProfileInput {
  return {
    url: 'https://shop.example/',
    finalUrl: 'https://shop.example/',
    redirects: [],
    status: 200,
    rawTextLength: 5_000,
    requests: { total: 10, thirdParty: 0 },
    observed: [],
    ...rest,
    signals: {
      title: 'Example',
      lang: 'en',
      hreflangs: [],
      generator: undefined,
      ogType: undefined,
      structuredTypes: [],
      textLength: 5_000,
      text: 'Some ordinary text.',
      controlNames: [],
      counts: noCounts,
      technologies: [],
      features: [],
      challenges: [],
      ...signals,
    },
  };
}

const counts = (c: Partial<Record<CountName, number>>) => ({ counts: { ...noCounts, ...c } });
const captcha = { name: 'reCAPTCHA', signal: '.g-recaptcha', count: 1 };

describe('obstacles (ADR-0010)', () => {
  it.each<[string, ProfileInput, string | undefined]>([
    ['451', input({}, { status: 451 }), 'geo-block'],
    [
      'region wording on a short page',
      input({ text: 'This service is not available in your country.', textLength: 60 }),
      'geo-block',
    ],
    ['a challenge with 403', input({ challenges: [captcha] }, { status: 403 }), 'bot-challenge'],
    ['a challenge on an empty page', input({ challenges: [captcha], textLength: 80 }), 'bot-challenge'],
    ['a CAPTCHA guarding a form on a full page', input({ challenges: [captcha] }), undefined],
    [
      'a browser check title with 503',
      input({ title: 'Just a moment...' }, { status: 503 }),
      'bot-challenge',
    ],
    ['401', input({}, { status: 401 }), 'auth-wall'],
    [
      'a redirect to a login page',
      input(
        { ...counts({ passwordFields: 1 }), title: 'Sign in' },
        { redirects: ['https://shop.example/account'] },
      ),
      'auth-wall',
    ],
    [
      'a login page asked for directly',
      input({ ...counts({ passwordFields: 1 }), title: 'Sign in' }),
      undefined,
    ],
    ['429', input({}, { status: 429 }), 'rate-limited'],
    ['403 without markers', input({}, { status: 403 }), 'access-denied'],
    ['404', input({}, { status: 404 }), undefined],
  ])('%s → %s', (_, value, kind) => {
    expect(obstacleOf(value)?.kind).toBe(kind);
  });
});

describe('page type', () => {
  it.each<[string, ProfileInput, string]>([
    ['a 5xx status', input({ structuredTypes: ['Product'] }, { status: 500 }), 'error'],
    ['Product structured data', input({ structuredTypes: ['BreadcrumbList', 'Product'] }), 'store'],
    ['BlogPosting structured data', input({ structuredTypes: ['BlogPosting'] }), 'article'],
    ['og:type article', input({ ogType: 'article' }), 'article'],
    ['a docs generator', input({ generator: 'Docusaurus v3.5' }), 'docs'],
    [
      'a price and an add-to-cart control',
      input({ text: 'Caneca R$ 49,90', controlNames: ['Adicionar ao carrinho'] }),
      'store',
    ],
    ['an article element with a date', input(counts({ articles: 1, times: 1 })), 'article'],
    ['code blocks, navigation and headings', input(counts({ codeBlocks: 3, navs: 1, headings: 6 })), 'docs'],
    ['a form with little else', input({ ...counts({ forms: 1, fields: 3 }), textLength: 400 }), 'form'],
    ['role="application"', input(counts({ applications: 1 })), 'app'],
    [
      'a call to action and sections',
      input({ ...counts({ h1: 1, sections: 3 }), controlNames: ['Get started'] }),
      'landing',
    ],
    ['nothing specific', input(), 'unknown'],
  ])('%s → %s', (_, value, type) => {
    expect(pageTypeOf(value, 'server').type).toBe(type);
  });

  it('calls a client-rendered page with few links an app', () => {
    expect(pageTypeOf(input(counts({ links: 3 })), 'client')).toEqual({
      type: 'app',
      signal: 'rendered by scripts, with few links',
    });
  });
});

describe('rendering, technologies and sites', () => {
  it('is client-rendered when the HTML holds under a quarter of the final text', () => {
    expect(renderingOf(100, 4_000)).toBe('client');
    expect(renderingOf(3_000, 4_000)).toBe('server');
    expect(renderingOf(undefined, 4_000)).toBe('unknown');
    expect(renderingOf(0, 50)).toBe('unknown');
  });

  it('names the generator without its version, and ignores what is not a name', () => {
    expect(generatorName('WordPress 6.6')).toBe('WordPress');
    expect(generatorName('  Hugo 0.120.0')).toBe('Hugo');
    expect(generatorName('<script>')).toBeUndefined();
    expect(generatorName(undefined)).toBeUndefined();
  });

  it.each([
    ['www.shop.example', 'shop.example'],
    ['cdn.loja.com.br', 'loja.com.br'],
    ['static.news.co.uk', 'news.co.uk'],
    ['assets.example.de', 'example.de'],
    ['127.0.0.1', '127.0.0.1'],
    ['[::1]', '[::1]'],
    ['localhost', 'localhost'],
    ['LOJA.COM.BR.', 'loja.com.br'],
    // Public suffixes that two or three labels cannot tell apart.
    ['www.prefeitura.sp.gov.br', 'prefeitura.sp.gov.br'],
    ['meu.blog.br', 'meu.blog.br'],
    ['user.github.io', 'user.github.io'],
    ['preview-123.vercel.app', 'preview-123.vercel.app'],
    ['my_api.shop.example', 'shop.example'],
  ])('puts %s in the site %s', (host, site) => {
    expect(siteOf(host)).toBe(site);
  });
});

describe('buildProfile', () => {
  it('gives every conclusion its evidence and merges observed features', () => {
    const profile = buildProfile(
      input(
        {
          structuredTypes: ['Product'],
          generator: 'WordPress 6.6',
          technologies: [{ name: 'jQuery', signal: 'window.jQuery', count: 1 }],
          features: [{ name: 'carousels', signal: '.carousel', count: 2 }],
        },
        {
          observed: [
            { subject: 'feature:consent-banner', signal: 'OneTrust banner, rejected with "Reject All"' },
          ],
        },
      ),
    );
    expect(profile).toMatchObject({
      pageType: 'store',
      rendering: 'server',
      technologies: ['jQuery', 'WordPress'],
      features: ['carousels', 'consent-banner'],
    });
    expect(profile.evidence).toEqual([
      { subject: 'page-type:store', signal: 'structured data of type Product' },
      {
        subject: 'rendering:server',
        signal: 'the HTML holds 5000 characters of text; the rendered page shows 5000',
      },
      { subject: 'language:declared', signal: 'lang="en" on the html element' },
      {
        subject: 'language:text',
        signal: 'the visible text is too short or too mixed to tell its language',
      },
      { subject: 'technology:jQuery', signal: 'window.jQuery' },
      { subject: 'technology:WordPress', signal: 'generator meta tag "WordPress 6.6"' },
      { subject: 'feature:carousels', signal: '.carousel ×2' },
      { subject: 'feature:consent-banner', signal: 'OneTrust banner, rejected with "Reject All"' },
    ]);
  });

  it('puts the obstacle first in the evidence', () => {
    const profile = buildProfile(input({}, { status: 451 }));
    expect(profile.blocked).toEqual({
      kind: 'geo-block',
      reason: 'the server answered 451 Unavailable For Legal Reasons',
    });
    expect(profile.evidence[0]?.subject).toBe('blocked:geo-block');
  });
});
