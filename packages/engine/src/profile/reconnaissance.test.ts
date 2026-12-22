/**
 * Golden tests: reconnaissance on every fixture page type and obstacle, in a
 * real browser through the egress proxy, and the plan the lead makes from it.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../browser/browser-pool.ts';
import { runValidation } from '../orchestrator/run-validation.ts';
import { PRIORITIES } from '../scenarios/catalog.ts';
import { planScenarios } from '../scenarios/planner.ts';
import { StepRecorder } from '../resilience/step-recorder.ts';
import type { Capture } from '../schemas/capture.ts';
import type { SiteProfile, SpecialistId } from '../schemas/contract.ts';
import { FixtureSite } from '../testing/fixture-site.ts';
import { createReconnaissance, type Reconnaissance } from './reconnaissance.ts';
import { IDLE_MACHINE } from '../testing/idle-machine.ts';

let site: FixtureSite;
let pool: BrowserPool;
let recon: Reconnaissance;

beforeAll(async () => {
  site = await FixtureSite.start();
  pool = await BrowserPool.start({ allowLocal: true, machine: IDLE_MACHINE });
  await pool.warmUp('chromium');
  recon = createReconnaissance(pool);
});
afterAll(async () => {
  await pool.close();
  await site.close();
});

const survey = (path: string, steps = new StepRecorder()): Promise<SiteProfile> =>
  recon(new URL(site.url(path)), { signal: AbortSignal.timeout(20_000), escalation: 0, steps });

describe('reconnaissance on each page type', { timeout: 30_000 }, () => {
  it.each<[string, Partial<SiteProfile>, string[]]>([
    [
      '/store.html',
      // Declared pt-BR; the page has too little text to read its language.
      { pageType: 'store', rendering: 'unknown', language: { declared: 'pt-BR', alternates: [] } },
      ['menus', 'carousels', 'search', 'lazy-media'],
    ],
    [
      '/article.html',
      {
        pageType: 'article',
        rendering: 'server',
        technologies: ['WordPress'],
        language: { declared: 'en', text: 'en', alternates: ['en', 'pt-BR'] },
      },
      ['menus', 'language-switcher'],
    ],
    ['/docs.html', { pageType: 'docs' }, ['menus', 'tabs']],
    ['/landing.html', { pageType: 'landing' }, ['menus', 'iframes']],
    ['/app.html', { pageType: 'app', rendering: 'client', technologies: ['Vue'] }, ['tabs', 'dialogs']],
    ['/form.html', { pageType: 'form' }, ['forms']],
    ['/clean.html?status=404', { pageType: 'error', status: 404 }, []],
  ])('profiles %s', async (path, expected, features) => {
    const profile = await survey(path);
    expect(profile).toMatchObject(expected);
    expect(profile.features).toEqual(expect.arrayContaining(features) as unknown);
    expect(profile.blocked).toBeUndefined();
    expect(profile.evidence.find((e) => e.subject === `page-type:${profile.pageType}`)?.signal).toBeTruthy();
    // Every priority of the page type that applies is planned, and says why it ranks first.
    const priorities = (PRIORITIES[profile.pageType] ?? []).flatMap((id) => {
      const agent = id.slice(0, id.indexOf('.')) as SpecialistId;
      return planScenarios(agent, { profile, targetVerified: false }).scenarios.filter((s) => s.id === id);
    });
    if (PRIORITIES[profile.pageType]) expect(priorities.length).toBeGreaterThan(0);
    for (const { reason } of priorities)
      expect(reason).toContain(`ranked first for ${profile.pageType} pages`);
  });

  it('reads a page that requires Trusted Types without leaving an error of its own in the console', async () => {
    let kept: Capture | undefined;
    const profile = await recon(new URL(site.url('/trusted-types.html')), {
      signal: AbortSignal.timeout(20_000),
      escalation: 0,
      steps: new StepRecorder(),
      capture: (capture) => (kept = capture),
    });
    expect(profile.rendering).toBe('server');
    expect(kept?.console.filter((m) => m.level === 'error')).toEqual([]);
    expect(kept?.dom.html).not.toContain('tt-inline-secret');
  });

  it('records the redirect chain and the final URL', async () => {
    const profile = await survey('/go?to=/store.html');
    expect(profile.redirects).toEqual([site.url('/go?to=/store.html')]);
    expect(profile.finalUrl).toBe(site.url('/store.html'));
    expect(profile.inventory).toMatchObject({ forms: 1, images: 2, requests: expect.any(Number) as unknown });
  });

  it('records each rung of the ladder and the consent banner as steps of the lead', async () => {
    const steps = new StepRecorder();
    const profile = await survey('/consent-reject.html', steps);
    expect(steps.steps.map((s) => s.name)).toEqual([
      'recon.navigation',
      'readiness.load',
      'readiness.network-quiet',
      'readiness.dom-stable',
      'readiness.lazy-content',
      'recon.consent',
    ]);
    expect(profile.evidence).toContainEqual({
      subject: 'feature:consent-banner',
      signal: 'generic banner, rejected with "Rejeitar todos"',
    });
  });
});

describe('reconnaissance on obstacles (ADR-0010)', { timeout: 30_000 }, () => {
  it.each([
    ['/challenge.html?status=403', 'bot-challenge'],
    ['/go?to=/login.html', 'auth-wall'],
    ['/region.html', 'geo-block'],
  ])('reports %s as %s, never as a defect', async (path, kind) => {
    expect((await survey(path)).blocked?.kind).toBe(kind);
  });

  it('falls back to HTTP once when HTTPS cannot be reached, and says so', async () => {
    const https = new URL(site.url('/clean.html'));
    https.protocol = 'https:';
    const profile = await recon(https, {
      signal: AbortSignal.timeout(20_000),
      escalation: 0,
      steps: new StepRecorder(),
      fallback: new URL(site.url('/clean.html')),
    });
    expect(profile.finalUrl).toBe(site.url('/clean.html'));
    expect(profile.features).toContain('no-https');
  });

  it('says why a page that cannot load failed, with the proxy reason when it refused the host', async () => {
    const strict = await BrowserPool.start();
    try {
      const refused = createReconnaissance(strict)(new URL(site.url('/clean.html')), {
        signal: AbortSignal.timeout(20_000),
        escalation: 0,
        steps: new StepRecorder(),
      });
      await expect(refused).rejects.toThrow(/could not load .*loopback/);
    } finally {
      await strict.close();
    }
  });
});

describe('the lead plans from the profile', { timeout: 30_000 }, () => {
  it('completes reconnaissance and plans for a page type, with the reasons recorded', async () => {
    const report = await runValidation(
      { url: site.url('/docs.html'), options: { allowLocal: true } },
      { agents: [], recon },
    );
    expect(report.status).toBe('completed');
    expect(report.profile?.pageType).toBe('docs');
    expect(report.plan?.skipped.map((s) => s.reason)).toContain('this agent is not available in this build');
    const leadSteps = report.events.flatMap((e) =>
      e.type === 'agent.step' && e.sender === 'lead' ? [e.payload.step.name] : [],
    );
    expect(leadSteps).toContain('readiness.network-quiet');
  });

  it('stops at a blocked page and runs no agent', async () => {
    const report = await runValidation(
      { url: site.url('/challenge.html?status=403'), options: { allowLocal: true } },
      { agents: [], recon },
    );
    expect(report.status).toBe('blocked');
    expect(report.reason).toContain('bot-challenge');
  });
});
