/**
 * The network agent's privacy signals (docs/CHECKS.md, Network; skill
 * privacy-signals; ADR-0013): what the consent banner offers, and the cookies
 * and services present before any choice and after a rejection, compared with
 * the ANPD's cookie guide. Signals for review, never a legal assessment, so
 * every check here is a heuristic.
 *
 * A cookie counts when another site set it; a first-party cookie can be the
 * one that stores the choice, and its purpose cannot be known from outside.
 * A service counts when Third Party Web classifies it as advertising,
 * analytics or social media (analyzers/third-parties.ts).
 */
import { NO_REJECT_CONTROL } from '../browser/consent.ts';
import { requireCheck } from '../checks/catalog.ts';
import { hostOf } from '../core/urls.ts';
import { siteOf } from '../profile/classify.ts';
import type { CaptureData, CapturedCookie, CapturedRequest } from '../schemas/capture.ts';
import type { Analysis } from './confirm.ts';
import { conclude, inconclusive, notApplicable, note, obstructed, type Problem } from './conclude.ts';
import { partyOf, request } from './network-shared.ts';
import { thirdPartyOf } from './third-parties.ts';

const checks = {
  reject: requireCheck('network.consent-reject-option'),
  before: requireCheck('network.no-tracking-before-consent'),
  after: requireCheck('network.rejection-honored'),
};

const NOT_RECORDED = 'the capture did not record the cookies and the consent banner';

type Privacy = NonNullable<CaptureData['privacy']>;

/** The capture's privacy record and the request index of the choice, or the result that says why there is none. */
function privacyOf(check: Parameters<typeof conclude>[0], capture: CaptureData): Privacy | Analysis {
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  return capture.privacy ?? inconclusive(check, capture, NOT_RECORDED);
}

const isAnalysis = (value: Privacy | Analysis): value is Analysis => 'report' in value;

/** `network.consent-reject-option`: the banner's first level offers a reject control that works. */
export function analyzeRejectOption(capture: CaptureData): Analysis {
  const check = checks.reject;
  const privacy = privacyOf(check, capture);
  if (isAnalysis(privacy)) return privacy;
  const { consent } = privacy;
  if (consent.action === 'none')
    return notApplicable(check, capture, 'no consent banner was found on the page');
  const offers = note(
    `The banner (${consent.banner ?? 'generic'}) offers: ${consent.offered.join(', ') || 'no control the tool could read'}.`,
  );
  if (consent.action === 'rejected') {
    return conclude(check, capture, { problems: [] });
  }
  const noControl = consent.reason === NO_REJECT_CONTROL;
  const problem: Problem = noControl
    ? {
        title: 'The consent banner offers no way to reject cookies on its first level',
        description:
          'The banner has no control to reject all non-necessary cookies, or to accept only the necessary ones, next to the one that accepts them. The ANPD guide recommends one, as easy to see (page 30). A signal for review, not a legal assessment.',
        recommendation:
          'Add a "reject all" button on the banner\'s first level, as visible as "accept all", and keep non-necessary cookies off until the visitor chooses.',
        evidence: [offers],
      }
    : {
        title: "The consent banner's reject control does not close it",
        description: `The tool chose the banner's reject control, but the banner stayed open: ${consent.reason ?? ''}. A rejection that does not take effect is one of the practices the ANPD guide says to avoid (page 33). A signal for review, not a legal assessment.`,
        recommendation: 'Make the reject control record the choice and close the banner, as accepting does.',
        evidence: [offers],
      };
  return conclude(check, capture, { problems: [problem] });
}

/** The site a cookie belongs to, by its domain as browsers scope it. */
const cookieSite = (cookie: CapturedCookie) => siteOf(cookie.domain.replace(/^\./, '').toLowerCase());

/** Cookies other sites set, by site. */
function thirdPartyCookies(
  capture: CaptureData,
  cookies: readonly CapturedCookie[],
): Map<string, CapturedCookie[]> {
  const page = siteOf(hostOf(capture.finalUrl) ?? '');
  const bySite = new Map<string, CapturedCookie[]>();
  for (const cookie of cookies) {
    const site = cookieSite(cookie);
    if (site !== page) bySite.set(site, [...(bySite.get(site) ?? []), cookie]);
  }
  return bySite;
}

/** Requests to services that measure or track visitors, by service. */
function trackingRequests(capture: CaptureData, requests: readonly CapturedRequest[]) {
  const party = partyOf(capture);
  const byService = new Map<string, { tracking: string; requests: CapturedRequest[] }>();
  for (const r of requests) {
    if (party(r.url) !== 'third') continue;
    const { name, tracking } = thirdPartyOf(r.url);
    if (!tracking) continue;
    const entry = byService.get(name) ?? { tracking, requests: [] };
    entry.requests.push(r);
    byService.set(name, entry);
  }
  return byService;
}

const cookieList = (cookies: readonly CapturedCookie[]) =>
  cookies
    .map(
      (c) =>
        `${c.name} (${[c.secure && 'Secure', c.httpOnly && 'HttpOnly', c.sameSite && `SameSite=${c.sameSite}`, c.expiresInDays === undefined ? 'session' : `${String(c.expiresInDays)} days`].filter(Boolean).join(', ')})`,
    )
    .join('; ');

interface Moment {
  /** "before any consent choice" or "after the visitor rejected cookies". */
  when: string;
  /** What the guide says, for the description. */
  guide: string;
  noBanner?: boolean;
}

function signals(
  capture: CaptureData,
  cookies: Map<string, CapturedCookie[]>,
  services: ReturnType<typeof trackingRequests>,
  { when, guide, noBanner }: Moment,
): Problem[] {
  const banner = noBanner ? ' The page shows no consent banner, so the visitor had no choice to make.' : '';
  const fromCookies = [...cookies.entries()].map(([site, list]): Problem => ({
    title: `Cookie set by another site ${when}: ${site}`,
    description: `${String(list.length)} cookie(s) of ${thirdPartyOf(`https://${site}/`).name}, a third party, were in the browser ${when}: ${cookieList(list)}. Their purpose is an inference from outside: a third-party cookie usually recognizes the visitor across sites. ${guide}${banner}`,
    recommendation:
      'Load the service that sets these cookies only after the visitor consents, or keep it if it is strictly necessary and say so in the cookie policy.',
    evidence: [note(`Cookies, by name and flags (never values): ${cookieList(list)}.`)],
  }));
  const fromServices = [...services.entries()].map(([name, { tracking, requests }]): Problem => ({
    title: `${tracking} service contacted ${when}: ${name}`,
    description: `The page made ${String(requests.length)} request(s) to ${name}, which the Third Party Web dataset classifies as ${tracking.toLowerCase()}, ${when}. ${guide}${banner}`,
    recommendation: `Load ${name} only after the visitor consents to it.`,
    evidence: requests.slice(0, 2).map((r) => request(r)),
  }));
  return [...fromCookies, ...fromServices];
}

/** `network.no-tracking-before-consent`: third-party cookies and tracking services before any choice. */
export function analyzeTrackingBeforeConsent(capture: CaptureData): Analysis {
  const check = checks.before;
  const privacy = privacyOf(check, capture);
  if (isAnalysis(privacy)) return privacy;
  const choice = capture.marks?.choice ?? capture.requests.length;
  const before = capture.requests.slice(0, choice);
  const cookies = thirdPartyCookies(capture, privacy.cookiesBefore);
  const problems = signals(capture, cookies, trackingRequests(capture, before), {
    when: 'before any consent choice',
    guide:
      'The ANPD guide recommends keeping cookies that need consent off until the visitor chooses (page 31). A signal for review, not a legal assessment.',
    noBanner: privacy.consent.action === 'none',
  });
  const party = partyOf(capture);
  return conclude(check, capture, {
    value: problems.length,
    problems,
    measurements: [
      { name: 'cookies before the choice', value: privacy.cookiesBefore.length, unit: 'count' },
      {
        name: 'third-party cookies before the choice',
        value: [...cookies.values()].flat().length,
        unit: 'count',
      },
      {
        name: 'third-party sites before the choice',
        value: new Set(before.filter((r) => party(r.url) === 'third').map((r) => siteOf(hostOf(r.url) ?? '')))
          .size,
        unit: 'count',
      },
    ],
  });
}

/** `network.rejection-honored`: new third-party cookies and tracking services after the visitor rejected cookies. */
export function analyzeRejectionHonored(capture: CaptureData): Analysis {
  const check = checks.after;
  const privacy = privacyOf(check, capture);
  if (isAnalysis(privacy)) return privacy;
  const { consent, cookiesBefore, cookiesAfter } = privacy;
  if (consent.action === 'none')
    return notApplicable(check, capture, 'no consent banner was found on the page');
  if (consent.action === 'hidden') {
    return notApplicable(check, capture, `the banner was not rejected: ${consent.reason ?? 'it was hidden'}`);
  }
  if (!cookiesAfter)
    return inconclusive(check, capture, 'the capture did not read the cookies after the rejection');
  const known = new Set(cookiesBefore.map((c) => `${c.name}@${c.domain}`));
  const added = cookiesAfter.filter((c) => !known.has(`${c.name}@${c.domain}`));
  const after = capture.requests.slice(capture.marks?.choice ?? capture.requests.length);
  const problems = signals(capture, thirdPartyCookies(capture, added), trackingRequests(capture, after), {
    when: 'after the visitor rejected cookies',
    guide:
      'The ANPD guide lists a rejection that does not take effect among the practices to avoid (page 33). A signal for review, not a legal assessment.',
  });
  return conclude(check, capture, {
    value: problems.length,
    problems,
    measurements: [{ name: 'cookies added after the rejection', value: added.length, unit: 'count' }],
  });
}
