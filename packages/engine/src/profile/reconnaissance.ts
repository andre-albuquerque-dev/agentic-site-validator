/**
 * Reconnaissance (docs/ARCHITECTURE.md, Execution flow, step 2): the lead's one
 * navigation, on the shared `desktop-24` profile. It records the status and the
 * redirect chain, climbs the readiness ladder, handles the consent banner,
 * reads the page and builds the site profile. Every rung and action is a step
 * of the lead, so the report shows how the profile was reached.
 */
import type { Page, Response } from 'playwright';
import type { BrowserPool } from '../browser/browser-pool.ts';
import { handleConsent, type ConsentOutcome } from '../browser/consent.ts';
import { DESKTOP } from '../browser/devices.ts';
import { escalateReadiness, waitForReady } from '../browser/readiness.ts';
import type { BrowserSession } from '../browser/session.ts';
import { recordPage } from '../capture/record.ts';
import { errorMessage } from '../core/errors.ts';
import type { StepRecorder } from '../resilience/step-recorder.ts';
import type { Capture } from '../schemas/capture.ts';
import type { ProfileEvidence, SiteProfile } from '../schemas/contract.ts';
import { buildProfile, siteOf } from './classify.ts';
import type { ObservedFeature } from './probes.ts';
import { readSignals } from './signals.ts';

export interface ReconContext {
  /** Aborted when reconnaissance runs out of time. */
  signal: AbortSignal;
  /** How many times its time budget grew (ADR-0017); the browser waits grow with it. */
  escalation: number;
  /** The lead's steps. */
  steps: StepRecorder;
  /** Tried once when `url` cannot be reached, only when the user typed no scheme (ADR-0010). */
  fallback?: URL | undefined;
  /** Receives capture A, recorded from this same load (ADR-0018). */
  capture?: ((capture: Capture) => void) | undefined;
}

export type Reconnaissance = (url: URL, context: ReconContext) => Promise<SiteProfile>;

/** Hosts remembered to tell third-party requests apart; past this, requests are only counted. */
const MAX_HOSTS = 10_000;
/** Characters of the server's HTML read to measure its text. */
const MAX_HTML = 2_000_000;

export function createReconnaissance(pool: BrowserPool): Reconnaissance {
  return (url, context) =>
    pool.withSession(DESKTOP, (session) => survey(session, url, context, pool), context.signal);
}

async function survey(
  session: BrowserSession,
  url: URL,
  context: ReconContext,
  pool: BrowserPool,
): Promise<SiteProfile> {
  const { page } = session;
  const readiness = escalateReadiness(context.escalation);
  const requests = trackRequests(page);
  const recorder = context.capture ? recordPage(page) : undefined;
  const { response, observed } = await navigate(page, url, {
    context,
    pool,
    timeout: readiness.loadTimeoutMs,
  });
  await waitForReady(session, context.steps, readiness, {
    beforeScroll: () => {
      recorder?.markPhase('scroll');
    },
  });
  const consent = await context.steps
    .run('recon.consent', () => (recorder ? recorder.chooseConsent() : handleConsent(page)))
    .catch((): ConsentOutcome => ({ action: 'none' }));
  const signals = await readSignals(page);
  if (recorder && context.capture) {
    const keep = context.capture;
    await context.steps
      .run('recon.capture', async () => {
        keep(
          await recorder.finish(session, {
            id: 'A',
            url: url.href,
            response,
            signals,
            refusals: pool.refusals,
          }),
        );
      })
      .catch(() => undefined);
  }
  const finalUrl = page.url();
  const counted = requests.summary(finalUrl);
  return buildProfile({
    url: url.href,
    finalUrl,
    redirects: redirectsOf(response),
    status: response?.status(),
    signals,
    rawTextLength: await rawTextLength(page, response),
    requests: counted,
    observed: [
      ...observed,
      ...consentEvidence(consent),
      ...thirdPartyEvidence(counted),
      ...infiniteScrollEvidence(context.steps),
    ],
  });
}

/** Loads the page, then the HTTP fallback if HTTPS cannot be reached; the load itself is the ladder's first rung. */
async function navigate(
  page: Page,
  url: URL,
  { context, pool, timeout }: { context: ReconContext; pool: BrowserPool; timeout: number },
): Promise<{ response: Response | null; observed: ProfileEvidence[] }> {
  const go = (target: URL) =>
    context.steps.run('recon.navigation', () => page.goto(target.href, { waitUntil: 'commit', timeout }));
  try {
    return { response: await go(url), observed: [] };
  } catch (error) {
    const { fallback } = context;
    if (!fallback) throw unreachable(url, error, pool);
    // Chromium replaces a failed navigation with its error page, which would interrupt the next one: let it land.
    // On a busy machine it can take seconds; the wait ends as soon as it has, or at once if it already did.
    await page
      .waitForURL((u) => u.protocol === 'chrome-error:', { waitUntil: 'commit', timeout: ERROR_PAGE_WAIT_MS })
      .catch(() => undefined);
    const response = await go(fallback).catch((fallbackError: unknown) => {
      throw unreachable(fallback, fallbackError, pool);
    });
    const signal = `HTTPS could not be reached (${firstLine(error)}); the page loaded over HTTP`;
    return { response, observed: [observedFeature('no-https', signal)] };
  }
}

/** How long the fallback waits for Chromium's error page to land: a load failed seconds ago, so it is near. */
const ERROR_PAGE_WAIT_MS = 5_000;

/** Says why the page could not load, with the egress proxy's reason when it refused the host. */
function unreachable(url: URL, error: unknown, pool: BrowserPool): Error {
  const refusal = pool.refusals.find((r) => r.host === url.hostname);
  return new Error(`could not load ${url.href}: ${refusal?.reason ?? firstLine(error)}`);
}

const firstLine = (error: unknown) => errorMessage(error).split('\n')[0]?.trim() ?? '';

/** The URLs before the final response, oldest first. */
function redirectsOf(response: Response | null): string[] {
  const chain: string[] = [];
  for (let request = response?.request().redirectedFrom(); request; request = request.redirectedFrom()) {
    chain.unshift(request.url());
  }
  return chain;
}

/** The text in the HTML the server sent, parsed in the page without running its scripts. */
async function rawTextLength(page: Page, response: Response | null): Promise<number | undefined> {
  const html = await response?.text().catch(() => undefined);
  if (html === undefined) return undefined;
  return page
    .evaluate(
      (source) => {
        const document = new DOMParser().parseFromString(source, 'text/html');
        for (const element of document.querySelectorAll('script, style, noscript, template'))
          element.remove();
        return document.body.textContent.replace(/\s+/g, ' ').trim().length;
      },
      html.slice(0, MAX_HTML),
    )
    .catch(() => undefined);
}

function trackRequests(page: Page): { summary: (finalUrl: string) => { total: number; thirdParty: number } } {
  const hosts: string[] = [];
  let total = 0;
  page.on('request', (request) => {
    const { protocol, hostname } = new URL(request.url());
    if (protocol !== 'http:' && protocol !== 'https:') return;
    total++;
    if (hosts.length < MAX_HOSTS) hosts.push(hostname);
  });
  return {
    summary: (finalUrl) => {
      const site = siteOf(new URL(finalUrl).hostname);
      return { total, thirdParty: hosts.filter((host) => siteOf(host) !== site).length };
    },
  };
}

function consentEvidence(consent: ConsentOutcome): ProfileEvidence[] {
  if (consent.action === 'none') return [];
  const signal =
    consent.action === 'rejected'
      ? `${consent.banner} banner, rejected with "${consent.control}"`
      : `${consent.banner} banner, hidden without interacting: ${consent.reason}`;
  return [observedFeature('consent-banner', signal)];
}

function thirdPartyEvidence({ total, thirdParty }: { total: number; thirdParty: number }): ProfileEvidence[] {
  if (thirdParty === 0) return [];
  return [observedFeature('third-party-requests', `${thirdParty} of ${total} requests went to other sites`)];
}

/** A lazy-content rung that ran out of screens means the page keeps loading more as it scrolls. */
function infiniteScrollEvidence(steps: StepRecorder): ProfileEvidence[] {
  const lazy = steps.steps.findLast((s) => s.name === 'readiness.lazy-content');
  return lazy?.status === 'inconclusive' && lazy.note ? [observedFeature('infinite-scroll', lazy.note)] : [];
}

/** Evidence of a feature found outside the markup; the type keeps it in the condition vocabulary. */
const observedFeature = (name: ObservedFeature, signal: string): ProfileEvidence => ({
  subject: `feature:${name}`,
  signal,
});
