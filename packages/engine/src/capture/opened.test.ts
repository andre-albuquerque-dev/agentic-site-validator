/**
 * What the safe interactions open, and the form fields, read in a capture
 * with real browsers on the fixture site: in Chromium and WebKit, only the
 * controls a menu, a tab or the typed term showed are read, each locator
 * finds its element, the page keeps no mark of the reading, and no field's
 * value is read.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../browser/browser-pool.ts';
import { DEVICES } from '../browser/devices.ts';
import { FixtureSite } from '../testing/fixture-site.ts';
import { IDLE_MACHINE } from '../testing/idle-machine.ts';
import { interact } from './interact.ts';
import { OpenedReader } from './opened.ts';
import { measureTestability } from './testability.ts';

let site: FixtureSite;
let pool: BrowserPool;

beforeAll(async () => {
  site = await FixtureSite.start();
  pool = await BrowserPool.start({ allowLocal: true, machine: IDLE_MACHINE });
  await pool.warmUp('chromium', 'webkit');
});
afterAll(async () => {
  await pool.close();
  await site.close();
});

const ENGINES = ['desktop-24', 'ipad-air-5'] as const;

function open(path: string, device: (typeof ENGINES)[number]) {
  return pool.withSession(DEVICES[device], async (session) => {
    await session.page.goto(site.url(path));
    const reader = new OpenedReader(session.page);
    await reader.start();
    await interact(session, {
      afterControl: (control) => reader.afterControl(control),
      afterSearch: (term) => reader.afterSearch(term),
      terms: { used: 0 },
    });
    const read = await reader.end();
    const left = await session.page.evaluate(() => Symbol.for('asv.seen') in globalThis);
    return { ...read, left };
  });
}

describe('what the safe interactions open', { timeout: 120_000 }, () => {
  it('reads only the controls that showed, with the state that showed them, in both engines', async () => {
    for (const device of ENGINES) {
      const { opened, capsReached, left } = await open('/dom-interactive-defects.html', device);
      expect(capsReached, device).toEqual([]);
      expect(left, device).toBe(false);
      expect(
        opened?.states.map((s) => [s.label, s.elements.map((e) => [e.selector, e.weakness ?? e.via])]),
        device,
      ).toEqual([
        [
          'The control "Categorias"',
          [
            ['#menu > li:nth-of-type(1) > a', 'not-unique'],
            ['#menu > li:nth-of-type(2) > a', 'not-unique'],
            ['#menu > li:nth-of-type(3) > a', 'no-name'],
          ],
        ],
        [
          'The control "Favoritos"',
          [
            ['#panel-2 > ul.favs > li.fav:nth-of-type(1) > button.remove', 'no-name'],
            ['#panel-2 > ul.favs > li.fav:nth-of-type(2) > button.remove', 'no-name'],
            ['#panel-2 > ul.favs > li.fav:nth-of-type(3) > button.remove', 'no-name'],
          ],
        ],
        [
          'Searching "categorias"',
          [
            ['search > ul.suggest > li:nth-of-type(1) > a', 'role'],
            ['search > ul.suggest > li:nth-of-type(2) > a', 'role'],
          ],
        ],
      ]);
      // A state has no list of its own: the cards' buttons keep no index into one.
      expect(
        opened?.states.flatMap((s) => s.elements).filter((e) => 'group' in e),
        device,
      ).toEqual([]);
      // aria-owns names a list that stays hidden: the suggestions show elsewhere.
      expect(opened?.search, device).toEqual({
        selector: '#q',
        role: 'searchbox',
        name: 'Buscar produtos',
        controlsShown: false,
        options: 0,
        appeared: 2,
      });
    }
  });

  it('reads the combobox pattern of the clean twin, whose options are not interactive elements', async () => {
    for (const device of ENGINES) {
      const { opened } = await open('/dom-interactive-clean.html', device);
      expect(opened?.search, device).toEqual({
        selector: '#q',
        role: 'combobox',
        name: 'Buscar produtos',
        expanded: 'true',
        controlsShown: true,
        options: 2,
        appeared: 0,
      });
      expect(
        opened?.states.flatMap((s) => s.elements).filter((e) => e.weakness),
        device,
      ).toEqual([]);
    }
  });

  it('reads the form fields by their markup, never their values', async () => {
    for (const device of ENGINES) {
      const fields = await pool.withSession(DEVICES[device], async ({ page }) => {
        await page.goto(site.url('/dom-interactive-defects.html'));
        await page.fill('#email', 'private@example.com');
        return (await measureTestability(page)).forms;
      });
      expect(fields.total, device).toBe(6);
      expect(
        fields.fields.map((f) => [f.selector, f.type, f.nameFrom, f.required, f.markedRequired]),
      ).toEqual([
        ['body > main > form > input:nth-of-type(1)', 'text', 'placeholder', false, false],
        ['#email', 'text', 'label', false, true],
        ['#tel', 'tel', 'label', true, false],
        ['#cep', 'text', 'label', false, false],
        ['body > main > form > input:nth-of-type(5)', 'text', 'title', false, false],
        ['#msg', 'textarea', 'label', false, false],
      ]);
      expect(JSON.stringify(fields)).not.toContain('private@example.com');
    }
  });

  it('reads aria-required as required', async () => {
    const fields = await pool.withSession(DEVICES['desktop-24'], async ({ page }) => {
      await page.goto(site.url('/dom-interactive-clean.html'));
      return (await measureTestability(page)).forms.fields;
    });
    expect(fields.find((f) => f.selector === '#cep')).toMatchObject({ required: true, markedRequired: true });
  });
});
