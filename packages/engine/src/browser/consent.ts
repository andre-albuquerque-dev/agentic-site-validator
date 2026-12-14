/**
 * Consent banners (ADR-0013, section 3): never accepted. When the banner
 * offers "reject all" or "necessary only", that control is chosen; otherwise
 * the banner is hidden with CSS for screenshots, without interacting, and the
 * outcome says which, for the report's privacy section.
 */
import type { Locator, Page } from 'playwright';

export type ConsentOutcome =
  | { action: 'none' }
  | { action: 'rejected'; banner: string; control: string }
  | { action: 'hidden'; banner: string; reason: string };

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

export function isRejectName(name: string): boolean {
  return (REFUSE.test(name) || NECESSARY_ONLY.test(name)) && !ACCEPTS_ALL.test(name);
}

/** How many candidates are inspected, so a page full of dialogs stays cheap. */
const MAX_CANDIDATES = 20;

interface Banner {
  locator: Locator;
  name: string;
  reject?: Locator;
}

export async function handleConsent(page: Page): Promise<ConsentOutcome> {
  const banner = await findBanner(page);
  if (!banner) return { action: 'none' };
  const control = await findReject(banner);
  if (!control) return hide(banner, 'the banner offers no reject or necessary-only control');
  const closed = await control.locator
    .click({ timeout: 2_000 })
    .then(() => banner.locator.waitFor({ state: 'hidden', timeout: 2_000 }))
    .then(
      () => true,
      () => false,
    );
  if (closed) return { action: 'rejected', banner: banner.name, control: control.name };
  return hide(banner, `"${control.name}" did not close the banner`);
}

async function findBanner(page: Page): Promise<Banner | undefined> {
  for (const platform of PLATFORMS) {
    const locator = page.locator(platform.banner).first();
    if (await locator.isVisible()) {
      return { locator, name: platform.name, reject: page.locator(platform.reject).first() };
    }
  }
  const candidates = (await page.locator(GENERIC_BANNER).all()).slice(0, MAX_CANDIDATES);
  for (const locator of candidates) {
    if ((await locator.isVisible()) && (await isConsentOverlay(locator))) return { locator, name: 'generic' };
  }
  return undefined;
}

/** A dialog, or an element laid over the page, whose text is about cookies or consent. */
function isConsentOverlay(locator: Locator): Promise<boolean> {
  return locator.evaluate((element, about) => {
    const { position } = getComputedStyle(element);
    const overlay =
      position === 'fixed' ||
      position === 'sticky' ||
      ['dialog', 'alertdialog'].includes(element.getAttribute('role') ?? '') ||
      element.getAttribute('aria-modal') === 'true';
    return overlay && new RegExp(about, 'i').test(element.textContent);
  }, ABOUT_COOKIES.source);
}

async function findReject(banner: Banner): Promise<{ locator: Locator; name: string } | undefined> {
  const known = banner.reject && (await banner.reject.isVisible()) ? [banner.reject] : [];
  const candidates = [...known, ...(await banner.locator.locator(CONTROLS).all()).slice(0, MAX_CANDIDATES)];
  for (const locator of candidates) {
    const name = await controlName(locator);
    if ((known.includes(locator) || isRejectName(name)) && (await locator.isVisible()))
      return { locator, name };
  }
  return undefined;
}

/** The control's label: `aria-label`, an input's value, or its text. */
function controlName(locator: Locator): Promise<string> {
  return locator.evaluate((element) => {
    const label =
      element.getAttribute('aria-label') ?? (element instanceof HTMLInputElement ? element.value : '');
    return (label || element.textContent || '').replace(/\s+/g, ' ').trim();
  });
}

async function hide(banner: Banner, reason: string): Promise<ConsentOutcome> {
  await banner.locator.evaluate((element) => {
    if (element instanceof HTMLElement) element.style.setProperty('display', 'none', 'important');
  });
  return { action: 'hidden', banner: banner.name, reason };
}
