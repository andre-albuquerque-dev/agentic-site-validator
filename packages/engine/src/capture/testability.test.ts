/**
 * What a capture reads for the dom agent, with real browsers on the fixture
 * site (testability-selectors, seo): every locator it keeps finds exactly its
 * element, the elements without one say why, and the document's metadata is
 * read as written. Chromium and WebKit agree, and the traps (names from
 * `aria-labelledby`, an image's `alt` or visually hidden text, a closed menu,
 * `#top` and a hash route) do not count.
 */
import type { Locator, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../browser/browser-pool.ts';
import { DEVICES } from '../browser/devices.ts';
import { rawTextLength } from '../profile/raw-text.ts';
import { FixtureSite } from '../testing/fixture-site.ts';
import { IDLE_MACHINE } from '../testing/idle-machine.ts';
import {
  cssEscape,
  GENERATED_ID,
  measureTestability,
  VOLATILE_TEXT,
  type TestabilityReading,
} from './testability.ts';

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

/** A desktop per engine: Chromium, and WebKit on the tablet. */
const ENGINES = ['desktop-24', 'ipad-air-5'] as const;

interface Read {
  reading: TestabilityReading;
  /** How many elements each kept locator finds, run again on the same page. */
  found: number[];
}

/** Reads the page, then runs every locator the reading kept, as a test would. */
async function read(path: string, device: (typeof ENGINES)[number]): Promise<Read> {
  return pool.withSession(DEVICES[device], async ({ page }) => {
    await page.goto(site.url(path));
    const reading = await measureTestability(page);
    const found = await Promise.all(
      reading.testability.elements.flatMap((e) => (e.locator ? [count(page, e.locator)] : [])),
    );
    return { reading, found };
  });
}

type Scope = Page | Locator;
const STRING = String.raw`'((?:[^'\\]|\\.)*)'`;
const unquote = (s: string) => s.replace(/\\(.)/g, '$1');

/**
 * Runs Playwright code such as `page.getByRole(...)` against the page and
 * counts what it finds. It reads the calls the reading writes, so the test
 * runs the exact text the report would suggest.
 */
function count(page: Page, code: string): Promise<number> {
  const call = new RegExp(
    `\\.(\\w+)\\(${STRING}(?:, \\{ name: ${STRING}, exact: true \\}| ?, \\{ exact: true \\})?\\)`,
    'gy',
  );
  const filter = new RegExp(`\\.filter\\(\\{ hasText: ${STRING} \\}\\)`, 'y');
  let scope: Scope = page;
  let at = 'page'.length;
  while (at < code.length) {
    filter.lastIndex = at;
    const filtered = filter.exec(code);
    if (filtered) {
      scope = (scope as Locator).filter({ hasText: unquote(filtered[1] ?? '') });
      at = filter.lastIndex;
      continue;
    }
    call.lastIndex = at;
    const m = call.exec(code);
    if (!m) throw new Error(`cannot read ${code.slice(at)}`);
    scope = apply(scope, m[1] ?? '', unquote(m[2] ?? ''), m[3] === undefined ? undefined : unquote(m[3]));
    at = call.lastIndex;
  }
  return (scope as Locator).count();
}

function apply(scope: Scope, method: string, arg: string, name: string | undefined): Locator {
  const exact = { exact: true };
  switch (method) {
    case 'getByRole':
      return scope.getByRole(
        arg as Parameters<Page['getByRole']>[0],
        name === undefined ? {} : { name, exact: true },
      );
    case 'getByTestId':
      return scope.getByTestId(arg);
    case 'getByLabel':
      return scope.getByLabel(arg, exact);
    case 'getByPlaceholder':
      return scope.getByPlaceholder(arg, exact);
    case 'getByTitle':
      return scope.getByTitle(arg, exact);
    case 'locator':
      return scope.locator(arg);
    default:
      throw new Error(`unknown call ${method}`);
  }
}

describe('the locators a capture keeps for each interactive element', () => {
  it('keeps one that finds exactly its element, and says why where there is none', async () => {
    for (const device of ENGINES) {
      const { reading, found } = await read('/dom-defects.html', device);
      const { testability } = reading;
      expect(
        found.every((n) => n === 1),
        device,
      ).toBe(true);
      expect(testability).toMatchObject({ total: 26, checked: 26, hidden: 1, duplicateIdsTotal: 2 });
      const weak = testability.elements
        .filter((e) => e.weakness)
        .map((e) => `${e.role ?? e.tag} "${e.name}" ${e.weakness ?? ''}`);
      expect(weak, device).toEqual([
        'button "" no-name',
        'link "R$ 19,90" volatile',
        'button "Add to cart" not-unique',
        'link "R$ 21,90" volatile',
        'button "Add to cart" not-unique',
        'link "R$ 18,90" volatile',
        'button "Add to cart" not-unique',
        'textbox "" no-name',
        'textbox "" no-name',
        'link "Learn more" not-unique',
        'link "Learn more" not-unique',
      ]);
      // The same name in the header and the footer: told apart by their landmarks.
      const homes = testability.elements.filter((e) => e.name === 'Home').map((e) => e.locator);
      expect(homes).toEqual([
        "page.getByRole('navigation').getByRole('link', { name: 'Home', exact: true })",
        "page.getByRole('contentinfo').getByRole('link', { name: 'Home', exact: true })",
      ]);
      expect(testability.groups).toEqual([{ selector: 'body > main > ul.cards > li.card', count: 3 }]);
      expect(testability.duplicateIds).toEqual([
        { id: 'email', count: 2, referenced: true },
        { id: 'promo', count: 2, referenced: false },
      ]);
      expect(testability.elements.find((e) => e.name === 'Learn more')).toMatchObject({ generatedId: true });
    }
  }, 120_000);

  it('finds every element of the clean page by a resilient locator, list items by their test ID', async () => {
    for (const device of ENGINES) {
      const { reading, found } = await read('/dom-clean.html', device);
      const { testability } = reading;
      expect(
        testability.elements.filter((e) => e.weakness),
        device,
      ).toEqual([]);
      expect(found).toHaveLength(testability.total);
      expect(found.every((n) => n === 1)).toBe(true);
      const cart = testability.elements.filter((e) => e.name === 'Add to cart').map((e) => e.locator);
      expect(cart[0]).toBe(
        "page.getByTestId('product-card').filter({ hasText: 'Blue mug' }).getByRole('button', { name: 'Add to cart', exact: true })",
      );
      expect(testability.groups).toEqual([
        { selector: 'body > main > ul.cards > li.card', count: 3, testId: 'product-card' },
      ]);
      expect(reading.capsReached).toEqual([]);
    }
  }, 120_000);
});

describe("the document's metadata", () => {
  it('reads the head, the outline, structured data and links within the page as written', async () => {
    for (const device of ENGINES) {
      const { document } = (await read('/dom-defects.html', device)).reading;
      expect(document).toMatchObject({
        canonical: ['https://shop.example/mugs', 'https://shop.example/mugs?ref=home'],
        robots: 'noindex, nofollow',
        hreflang: [{ lang: 'pt_BR', href: 'https://shop.example/pt/mugs' }],
        missingTargets: [{ to: '#reviews', name: 'reviews' }],
        fragmentLinks: 3,
      });
      expect(document.lang).toBeUndefined();
      expect(document.title).toBeUndefined();
      expect(document.headings.map((h) => h.level)).toEqual([1, 1, 3, 4, 4, 4, 2]);
      expect(document.structuredData.map((b) => [b.valid, b.types])).toEqual([
        [false, []],
        [true, ['Organization', 'WebSite']],
      ]);
    }
  }, 120_000);

  it('reads the clean page with nothing missing', async () => {
    const { document } = (await read('/dom-clean.html', 'desktop-24')).reading;
    expect(document).toMatchObject({
      lang: 'en',
      title: 'Mugs | Example shop',
      canonical: ['https://shop.example/mugs'],
      missingTargets: [],
    });
    expect(document.robots).toBeUndefined();
    expect(document.structuredData.every((b) => b.valid)).toBe(true);
  }, 60_000);
});

describe('what makes a locator fragile', () => {
  it('tells generated ids from ids a team chose', () => {
    for (const id of [
      ':r1:',
      ':R2a:',
      'ember123',
      'mui-4',
      'radix-:r3:',
      'headlessui-menu-button-7',
      'a1b2c3d4e5',
    ]) {
      expect(GENERATED_ID.test(id), id).toBe(true);
    }
    for (const id of ['email', 'main-nav', 'checkout-button', 'step-2', 'h1']) {
      expect(GENERATED_ID.test(id), id).toBe(false);
    }
  });

  it('tells names that change with content from names that stay', () => {
    for (const name of ['R$ 19,90', '$5.00', '€ 12', 'Cart (3)', '12/05/2026', '10:30', '42']) {
      expect(VOLATILE_TEXT.test(name), name).toBe(true);
    }
    for (const name of ['Add to cart', 'Step 2', 'Top 10 mugs', 'iPhone 17']) {
      expect(VOLATILE_TEXT.test(name), name).toBe(false);
    }
  });

  it('counts the text a crawler that runs no script reads', () => {
    const html =
      '<html><head><title>Mugs</title><style>p{}</style></head><body><!-- note --><div id="root"></div>' +
      '<script>render("Hidden")</script><noscript>Enable JS</noscript><p>Blue&nbsp;mug</p></body></html>';
    // Only "Blue&nbsp;mug" counts, the entity as one character: "Bluexmug".
    expect(rawTextLength(html)).toBe(8);
    expect(rawTextLength('<body><div id="root"></div></body>')).toBe(0);
  });

  it('escapes an id for CSS as the browser does', () => {
    expect(cssEscape(':r1:')).toBe('\\:r1\\:');
    expect(cssEscape('1st')).toBe('\\31 st');
    expect(cssEscape('main-nav')).toBe('main-nav');
  });
});
