/**
 * Golden tests: the safe action executor on the trap page, in a real browser
 * through the egress proxy. Traps are never clicked or typed into, a POST an
 * interaction triggers never leaves the browser, and the page stays.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../browser/browser-pool.ts';
import { DESKTOP } from '../browser/devices.ts';
import type { BrowserSession } from '../browser/session.ts';
import { FixtureSite } from '../testing/fixture-site.ts';
import { SafeActionExecutor } from './executor.ts';
import { IDLE_MACHINE } from '../testing/idle-machine.ts';

let site: FixtureSite;
let pool: BrowserPool;

beforeAll(async () => {
  site = await FixtureSite.start();
  pool = await BrowserPool.start({ allowLocal: true, machine: IDLE_MACHINE });
  await pool.warmUp('chromium');
});
afterAll(async () => {
  await pool.close();
  await site.close();
});

async function onTraps<T>(
  use: (session: BrowserSession, executor: SafeActionExecutor) => Promise<T>,
): Promise<T> {
  return pool.withSession(DESKTOP, async (session) => {
    await session.page.goto(site.url('/traps.html'));
    return use(session, new SafeActionExecutor(session));
  });
}

const clicks = (session: BrowserSession) =>
  session.page.evaluate(() => (window as unknown as { clicks: string[] }).clicks);

describe('safe action executor (ADR-0009, section 5)', { timeout: 60_000 }, () => {
  it('clicks UI controls and refuses every trap, with the reason', async () => {
    await onTraps(async (session, executor) => {
      const ids = ['menu-toggle', 'tab-details', 'buy', 'accept', 'leave', 'download', 'save', 'delete'];
      for (const id of ids) await executor.click(session.page.locator(`#${id}`));

      expect(await clicks(session)).toEqual(['menu-toggle', 'tab-details']);
      expect(await session.page.getAttribute('#menu-toggle', 'aria-expanded')).toBe('true');
      expect(executor.actions.map((a) => [a.outcome, a.reason])).toEqual([
        ['done', 'menu-toggle'],
        ['done', 'tab'],
        ['refused', 'its name matches the deny list ("buy")'],
        ['refused', 'its name matches the deny list ("aceitar")'],
        ['refused', 'a link to another page'],
        ['refused', 'a download link'],
        ['refused', 'a submit button'],
        ['refused', 'its name matches the deny list ("delete")'],
      ]);
      expect(session.page.url()).toBe(site.url('/traps.html'));
    });
  });

  it('aborts a POST that a click triggers, and reports it as blocked by the safety policy', async () => {
    await onTraps(async (session, executor) => {
      await executor.click(session.page.locator('#tab-reviews'));
      await expect.poll(() => session.page.textContent('#status')).toBe('tab: blocked');
      expect(session.blocked).toContainEqual(
        expect.objectContaining({ method: 'POST', url: site.url('/api/echo?from=tab') }),
      );
      expect(site.hits.some((h) => h.path === '/api/echo?from=tab')).toBe(false);
    });
  });
});

describe('search typing (ADR-0011)', { timeout: 60_000 }, () => {
  it('types only into the search field, never presses Enter, and keeps the page when a script navigates', async () => {
    await onTraps(async (session, executor) => {
      const { page } = session;
      expect(await executor.typeSearch(page.locator('#login-user'), 'shoes')).toMatchObject({
        outcome: 'refused',
        reason: 'its form has a password field',
      });
      expect(await executor.typeSearch(page.locator('#newsletter-email'), 'shoes')).toMatchObject({
        outcome: 'refused',
        reason: 'autocomplete "email" asks for personal data',
      });
      expect(await executor.typeSearch(page.locator('#account-name'), 'shoes')).toMatchObject({
        outcome: 'refused',
        reason: 'no search signal',
      });
      expect(await executor.typeSearch(page.locator('#search'), 'shoes')).toMatchObject({ outcome: 'done' });

      expect(await page.evaluate(() => (window as unknown as { enterPressed: boolean }).enterPressed)).toBe(
        false,
      );
      expect(await page.inputValue('#search')).toBe('');
      expect(await page.inputValue('#login-user')).toBe('');
      expect(page.url()).toBe(site.url('/traps.html'));
      expect(session.blocked).toContainEqual(
        expect.objectContaining({ method: 'GET', url: site.url('/clean.html?from=search') }),
      );
      expect(site.hits.some((h) => h.path === '/api/echo?suggest=sh')).toBe(true);
    });
  });

  it('refuses unsafe terms and a third term on one page load', async () => {
    await onTraps(async (session, executor) => {
      const search = session.page.locator('#search');
      expect(await executor.typeSearch(search, "' or 1=1")).toMatchObject({ outcome: 'refused' });
      await executor.typeSearch(search, 'shoes');
      await executor.typeSearch(search, 'qzxwvjkhq');
      expect(await executor.typeSearch(search, 'boots')).toMatchObject({
        outcome: 'refused',
        reason: 'already typed 2 terms on this page load',
      });
    });
  });

  it('reads the page while a term is typed, and clears the field even when the reading fails', async () => {
    await onTraps(async (session, executor) => {
      const { page } = session;
      const search = page.locator('#search');
      let typed = '';
      const read = async () => {
        typed = await page.inputValue('#search');
      };
      expect(await executor.typeSearch(search, 'shoes', read)).toMatchObject({ outcome: 'done' });
      expect(typed).toBe('shoes');
      expect(await page.inputValue('#search')).toBe('');
      const broken = () => Promise.reject(new Error('the reading broke'));
      expect(await executor.typeSearch(search, 'boots', broken)).toMatchObject({
        outcome: 'failed',
        reason: 'the reading broke',
      });
      expect(await page.inputValue('#search')).toBe('');
    });
  });

  it("shares the load's two terms and the run's four across executors (ADR-0011)", async () => {
    await onTraps(async (session) => {
      const search = session.page.locator('#search');
      const loadTerms = { used: 0 };
      const runTerms = { used: 2 };
      const scenario = () => new SafeActionExecutor(session, { loadTerms, runTerms });
      expect(await scenario().typeSearch(search, 'shoes')).toMatchObject({ outcome: 'done' });
      expect(await scenario().typeSearch(search, 'boots')).toMatchObject({ outcome: 'done' });
      expect(await scenario().typeSearch(search, 'socks')).toMatchObject({
        outcome: 'refused',
        reason: 'already typed 2 terms on this page load',
      });
      const nextLoad = new SafeActionExecutor(session, { runTerms });
      expect(await nextLoad.typeSearch(search, 'socks')).toMatchObject({
        outcome: 'refused',
        reason: 'already typed 4 terms in this run',
      });
      expect(runTerms.used).toBe(4);
    });
  });

  it('stops at the interaction cap', async () => {
    await pool.withSession(DESKTOP, async (session) => {
      await session.page.goto(site.url('/traps.html'));
      const executor = new SafeActionExecutor(session, { maxInteractions: 2 });
      await executor.pressEscape();
      await executor.scroll(200);
      expect(await executor.pressEscape()).toEqual({
        action: 'escape',
        outcome: 'refused',
        reason: 'the scenario reached 2 interactions',
      });
    });
  });
});
