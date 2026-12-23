/**
 * Consent banners (ADR-0013, section 3): never accepted. When the banner
 * offers "reject all" or "necessary only", that control is chosen; otherwise
 * the banner is hidden with CSS for screenshots, without interacting, and the
 * outcome says which, for the report's privacy section, with the controls the
 * banner offers by name: what `network.privacy-signals` compares with the
 * ANPD guide.
 */
import type { ElementHandle, JSHandle, Page } from 'playwright';
import { pageCall, pristine } from './natives.ts';

export type ConsentOutcome =
  | { action: 'none' }
  | { action: 'rejected'; banner: string; control: string; offered: string[] }
  | { action: 'hidden'; banner: string; reason: string; offered: string[] };

/**
 * Consent platforms with known markup. Selectors as in DuckDuckGo's
 * autoconsent rules (https://github.com/duckduckgo/autoconsent, MPL-2.0):
 * lib/cmps/onetrust.ts, lib/cmps/cookiebot.ts and
 * rules/autoconsent/complianz-banner.json. Other banners are found by role,
 * position and text.
 */
export const PLATFORMS = [
  { name: 'OneTrust', banner: '#onetrust-banner-sdk', reject: '#onetrust-reject-all-handler' },
  {
    name: 'Cookiebot',
    banner: '#CybotCookiebotDialog',
    reject:
      '#CybotCookiebotDialogBodyLevelButtonLevelOptinDeclineAll, #CybotCookiebotDialogBodyButtonDecline',
  },
  {
    name: 'Complianz',
    banner: '#cmplz-cookiebanner-container .cmplz-cookiebanner',
    reject: '.cmplz-cookiebanner .cmplz-deny',
  },
] as const;

const GENERIC_BANNER =
  '[role="dialog"], [role="alertdialog"], [aria-modal="true"], [id*="cookie" i], [class*="cookie" i], [id*="consent" i], [class*="consent" i]';
const ABOUT_COOKIES = /cookie|consent|consentimento|privacidade|privacidad|lgpd|gdpr/i;

/** Controls a banner offers: buttons, and links that stay on the page. */
const CONTROLS = 'button, [role="button"], input[type="button"], a[href^="#"], a[href^="javascript:"]';

/** Refuses optional cookies, in English, Portuguese and Spanish. */
const REFUSE =
  /\b(reject|decline|deny|refuse|disagree)\b|continue without accepting|\b(rejeitar|recusar|negar)\b|continuar sem aceitar|\b(rechazar|denegar)\b|continuar sin aceptar/i;
const NECESSARY_ONLY =
  /(necessary|essential) (cookies )?only|only (the )?(necessary|essential)|(apenas|somente|s[oó]) (os )?(cookies )?(necess[aá]rios|essenciais)|s[oó]lo (las )?(cookies )?(necesarias|esenciales)/i;
/** A control that also accepts everything is never chosen, whatever else it says. */
const ACCEPTS_ALL = /\b(accept|allow|aceitar|permitir|aceptar)\b.*\b(all|todos|todas|tudo|todo)\b/i;

/** Why a banner was hidden when it offers nothing to reject with. */
export const NO_REJECT_CONTROL = 'the banner offers no reject or necessary-only control';

export function isRejectName(name: string): boolean {
  return (REFUSE.test(name) || NECESSARY_ONLY.test(name)) && !ACCEPTS_ALL.test(name);
}

/** How many candidates are inspected, so a page full of dialogs stays cheap. */
const MAX_CANDIDATES = 20;

interface ScanArgs {
  platforms: typeof PLATFORMS;
  generic: string;
  about: string;
  controls: string;
  max: number;
}

/** In the page: the banner, then its visible controls, the platform's own reject control first. */
interface Found {
  banner: string;
  known: boolean;
  names: string[];
  /** The banner, then the control named `names[i]` at `i + 1`. */
  elements: Element[];
}

/**
 * Finds the banner and the names of its controls in one pass in the page.
 * Visible means what it means to Playwright: a non-empty box, and not
 * `visibility: hidden`.
 */
function scan({ platforms, generic, about, controls, max }: ScanArgs): Found | null {
  const visible = (element: Element) => {
    const box = Element.prototype.getBoundingClientRect.call(element);
    return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== 'hidden';
  };
  const aboutCookies = new RegExp(about, 'i');
  const isOverlay = (element: Element) =>
    (['fixed', 'sticky'].includes(getComputedStyle(element).position) ||
      ['dialog', 'alertdialog'].includes(element.getAttribute('role') ?? '') ||
      element.getAttribute('aria-modal') === 'true') &&
    aboutCookies.test(element.textContent);
  const nameOf = (element: Element) => {
    const label =
      element.getAttribute('aria-label') ?? (element instanceof HTMLInputElement ? element.value : '');
    return (label || element.textContent).replace(/\s+/g, ' ').trim();
  };
  const show = (element: Element | null) => (element && visible(element) ? element : undefined);
  const platform = platforms.find((p) => show(document.querySelector(p.banner)));
  const banner = platform
    ? document.querySelector(platform.banner)
    : [...document.querySelectorAll(generic)].slice(0, max).find((e) => visible(e) && isOverlay(e));
  if (!banner) return null;
  const known = platform ? show(document.querySelector(platform.reject)) : undefined;
  const offered = [...banner.querySelectorAll(controls)]
    .slice(0, max)
    .filter((e) => e !== known && visible(e));
  const found = known ? [known, ...offered] : offered;
  return {
    banner: platform?.name ?? 'generic',
    known: !!known,
    names: found.map(nameOf),
    elements: [banner, ...found],
  };
}

const SCAN: ScanArgs = {
  platforms: PLATFORMS,
  generic: GENERIC_BANNER,
  about: ABOUT_COOKIES.source,
  controls: CONTROLS,
  max: MAX_CANDIDATES,
};

/**
 * Finds the banner in one pass, then clicks the chosen control through a
 * handle to that exact element: a banner that re-renders in between can make
 * the click fail, but never land on another control, such as "accept all".
 */
export async function handleConsent(page: Page): Promise<ConsentOutcome> {
  const found = await page.evaluateHandle<Found | null>(pageCall(scan, SCAN));
  try {
    const summary = await found.evaluate(
      pristine((f: Found | null) => f && { banner: f.banner, known: f.known, names: f.names }),
    );
    const banner = summary && (await elementAt(found, 0));
    if (!summary || !banner) return { action: 'none' };
    const choice = summary.names.findIndex((name, i) => (summary.known && i === 0) || isRejectName(name));
    const control = choice === -1 ? null : await elementAt(found, choice + 1);
    const offered = summary.names.filter(Boolean);
    if (!control) {
      return await hide(banner, summary.banner, NO_REJECT_CONTROL, offered);
    }
    const name = summary.names[choice] ?? '';
    const closed = await control
      .click({ timeout: 2_000 })
      .then(() => banner.waitForElementState('hidden', { timeout: 2_000 }))
      .then(
        () => true,
        () => false,
      );
    if (closed) return { action: 'rejected', banner: summary.banner, control: name, offered };
    return await hide(banner, summary.banner, `"${name}" did not close the banner`, offered);
  } finally {
    await found.dispose().catch(() => undefined);
  }
}

async function elementAt(found: JSHandle<Found | null>, index: number): Promise<ElementHandle | null> {
  return (await found.evaluateHandle((f, i) => f?.elements[i], index)).asElement();
}

async function hide(
  banner: ElementHandle,
  name: string,
  reason: string,
  offered: string[],
): Promise<ConsentOutcome> {
  await banner.evaluate((element) => {
    if (element instanceof HTMLElement) element.style.setProperty('display', 'none', 'important');
  });
  return { action: 'hidden', banner: name, reason, offered };
}
