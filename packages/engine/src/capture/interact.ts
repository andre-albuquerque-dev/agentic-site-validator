/**
 * The safe interactions of an interaction capture (`I`, replayed as `R`):
 * the smoke test that `console.interaction-smoke` reads, and that later
 * stages can reuse (ADR-0018). Everything goes through the safe action
 * executor (ADR-0009, ADR-0011): it clicks only interface controls, refuses
 * links, submits and purchases with the reason, and types only into a real
 * search field, never pressing Enter.
 */
import type { BrowserSession } from '../browser/session.ts';
import { SafeActionExecutor, type ActionRecord, type TermCounter } from '../scenarios/executor.ts';

/** Controls clicked per capture: enough to reach menus, tabs and accordions without a crawl. */
export const MAX_SMOKE_CONTROLS = 8;
/** How long each control gets to show what it opens, and to fail, before the next one. */
export const SETTLE_MS = 300;

const CONTROLS = [
  'button',
  '[role="button"]',
  '[role="tab"]',
  'summary',
  '[aria-expanded]',
  '[aria-controls]',
].join(', ');
/** Search fields the executor may type into, once its classifier agrees. */
export const SEARCH_FIELDS = 'input[type="search"], [role="searchbox"], input[role="combobox"]';

/**
 * Clicks the page's first visible controls, then types one term into its
 * search field; `beforeSearch` lets a recording mark where the typing began,
 * and `terms` counts the run's search terms (ADR-0011).
 */
export async function interact(
  session: BrowserSession,
  { beforeSearch, terms }: { beforeSearch?: () => void; terms?: TermCounter | undefined } = {},
): Promise<ActionRecord[]> {
  const { page } = session;
  const executor = new SafeActionExecutor(session, terms ? { runTerms: terms } : {});
  const controls = page.locator(CONTROLS).filter({ visible: true });
  const count = Math.min(await controls.count(), MAX_SMOKE_CONTROLS);
  for (let i = 0; i < count; i++) {
    const { outcome } = await executor.click(controls.nth(i));
    if (outcome !== 'done') continue;
    await executor.wait(SETTLE_MS);
    // Close what the control opened, so it does not cover the next one.
    await executor.pressEscape();
  }
  const search = page.locator(SEARCH_FIELDS).filter({ visible: true }).first();
  if ((await search.count()) > 0) {
    beforeSearch?.();
    await executor.typeSearch(search, await page.evaluate(pickTerm));
    await executor.wait(SETTLE_MS);
  }
  return [...executor.actions];
}

/**
 * The term ADR-0011 allows: one word of 3 to 20 letters from the page's
 * navigation labels, lowercased, or a neutral word in the page's language.
 * Runs in the page, so it is self-contained.
 */
export function pickTerm(): string {
  const word = /^\p{L}{3,20}$/u;
  for (const element of document.querySelectorAll('nav a, nav button, header a')) {
    const [first = ''] = element.textContent.trim().split(/\s+/);
    if (word.test(first)) return first.toLowerCase();
  }
  const lang = document.documentElement.lang.toLowerCase();
  if (lang.startsWith('pt')) return 'ajuda';
  if (lang.startsWith('es')) return 'ayuda';
  return 'help';
}
