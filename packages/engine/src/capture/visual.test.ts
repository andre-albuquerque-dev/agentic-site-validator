/**
 * What a capture reads for the visual agent, with real browsers on the
 * fixture site (visual-defect-detection): media that did not load, texts that
 * look like rendering bugs or errors, cut text, covered controls, prices and
 * lazy images, each with the traps that must not count. Chromium and WebKit
 * agree.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../browser/browser-pool.ts';
import type { DeviceId } from '../browser/devices.ts';
import { Redactor } from '../safety/redaction.ts';
import type { Capture } from '../schemas/capture.ts';
import { FixtureSite } from '../testing/fixture-site.ts';
import { IDLE_MACHINE } from '../testing/idle-machine.ts';
import { Captures, createCapturer } from './captures.ts';
import { TargetLoads } from './politeness.ts';
import { failuresOf } from './visual.ts';
import { isErrorText, textDefectOf } from './visible-text.ts';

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

/** One device per engine. */
const DEVICES = ['galaxy-s25', 'iphone-17'] as const;

/** Each page's captures, taken once for the whole file: the tests read them, they do not load the page again. */
const taken = new Map<string, Promise<Capture[]>>();

function captures(path: string, devices: readonly DeviceId[] = DEVICES): Promise<Capture[]> {
  const key = `${path} ${devices.join(',')}`;
  let pending = taken.get(key);
  if (!pending) {
    pending = take(path, devices);
    taken.set(key, pending);
  }
  return pending;
}

async function take(path: string, devices: readonly DeviceId[]): Promise<Capture[]> {
  const store = new Captures({
    url: site.url(path),
    loads: new TargetLoads(),
    redactor: new Redactor(),
    take: createCapturer(pool),
  });
  const outcomes = await Promise.all(devices.map((id) => store.device(id)));
  return outcomes.map((outcome) => {
    if ('unavailable' in outcome) throw new Error(outcome.unavailable);
    return outcome.capture;
  });
}

const visualOf = (capture: Capture) => {
  if (!capture.visual) throw new Error(`capture ${capture.id} has no visual facts`);
  return capture.visual;
};

const image = (capture: Capture, selector: string) =>
  capture.layout.images.find((i) => i.selector === selector);

describe('media that did not load', { timeout: 60_000 }, () => {
  it('flags broken images, and names the backgrounds, posters and icons that failed', async () => {
    for (const capture of await captures('/visual-defects.html')) {
      expect(image(capture, '#hero')).toMatchObject({ complete: true, naturalWidth: 0 });
      expect(image(capture, '#hero')).not.toHaveProperty('hidden');
      expect(image(capture, '#deco')).toMatchObject({ naturalWidth: 0, decorative: true });
      expect(capture.layout.images.find((i) => i.src.endsWith('missing-hidden.png'))).toMatchObject({
        hidden: true,
      });
      const media = Object.fromEntries(visualOf(capture).media.map((m) => [m.selector, [m.kind, m.failed]]));
      expect(media).toEqual({
        '#banner': ['background', 'HTTP 404'],
        '#promo': ['poster', 'HTTP 404'],
        '#cart-icon': ['icon', 'no element has this id'],
      });
    }
  });

  it('finds nothing on a page whose media all load, and knows a hidden slide from a shown one', async () => {
    for (const capture of await captures('/visual-clean.html')) {
      const { media, mediaTotal } = visualOf(capture);
      expect(media).toEqual([]);
      expect(mediaTotal).toBe(2);
      expect(capture.layout.images.filter((i) => i.naturalWidth === 0)).toEqual([]);
      const slides = capture.layout.images.filter((i) => i.src.endsWith('photo.svg') && i.offscreen);
      expect(slides).toHaveLength(2);
    }
  });
});

describe('texts that look like rendering bugs or errors', { timeout: 60_000 }, () => {
  it('reads each with where it shows, and leaves code and hostnames out', async () => {
    for (const capture of await captures('/visual-defects.html')) {
      const { texts } = visualOf(capture);
      const found = Object.fromEntries(texts.map((t) => [t.selector, t.context]));
      expect(found).toMatchObject({
        '#total': 'main',
        '#greeting': 'heading',
        '#template': 'main',
        '#key': 'main',
        '#mojibake': 'main',
        '#todo': 'heading',
        '#alert': 'alert',
      });
      expect(texts.some((t) => t.text.includes('{{ user.name }}') || t.text.startsWith('www.'))).toBe(false);
      // A piece of an address the page breaks up with <wbr>: alone, it would look like a key.
      expect(textDefectOf('openLoginPage.do')).toBe('key');
      expect(texts.some((t) => t.text === 'openLoginPage.do')).toBe(false);
      const story = texts.find((t) => t.text.includes('something went wrong'));
      expect(story?.blockChars).toBeGreaterThan(200);
    }
  });

  it('tells each kind of bug, and an error message from text about errors', () => {
    expect(textDefectOf('Total: NaN')).toBe('unresolved');
    expect(textDefectOf('Hello, undefined!')).toBe('unresolved');
    expect(textDefectOf('[object Object]')).toBe('unresolved');
    expect(textDefectOf('Welcome back, {{user.name}}')).toBe('template');
    expect(textDefectOf('home.hero.subtitle')).toBe('key');
    expect(textDefectOf('cart.empty_message')).toBe('key');
    expect(textDefectOf('Ships from SÃ£o Paulo')).toBe('mojibake');
    expect(textDefectOf('Promo��o')).toBe('replacement');
    expect(textDefectOf('TODO')).toBe('placeholder');
    for (const text of [
      'null and void',
      'undefined behavior',
      'www.example.com.br',
      'v1.2.3',
      'node.js',
      'SÃO PAULO',
    ])
      expect(textDefectOf(text)).toBeUndefined();
    expect(isErrorText('Something went wrong. Please try again.')).toBe(true);
    expect(isErrorText('Erro 500')).toBe(true);
    expect(isErrorText('Página não encontrada')).toBe(true);
    expect(isErrorText('No results found')).toBe(false);
  });
});

describe('cut text and covered controls', { timeout: 60_000 }, () => {
  it('finds a label its box cuts and a button another layer covers', async () => {
    for (const capture of await captures('/visual-defects.html')) {
      const { clipped, covered } = visualOf(capture);
      expect(clipped.map((c) => [c.selector, c.axis])).toEqual([['#clip-box', 'x']]);
      expect(covered.map((c) => [c.selector, c.by])).toEqual([['#buy', '#overlay']]);
    }
  });

  it('leaves out an ellipsis, visually hidden text, a carousel, an expandable excerpt and a sticky header', async () => {
    for (const capture of await captures('/visual-clean.html')) {
      const { clipped, covered, coveredTested } = visualOf(capture);
      expect(clipped).toEqual([]);
      expect(covered).toEqual([]);
      // The links further down were scrolled to and tested too, some under the sticky header.
      expect(coveredTested).toBe(45);
    }
  });
});

describe('prices', { timeout: 60_000 }, () => {
  it('keeps each price whole, marks the old one and groups a sale', async () => {
    const [capture] = await captures('/visual-store-clean.html', ['galaxy-s25']);
    if (!capture) throw new Error('no capture');
    const { prices, lang } = visualOf(capture);
    expect(lang).toBe('pt-BR');
    expect(prices.map(({ text, old, group }) => [text, old ?? false, group])).toEqual([
      ['R$ 120,00', true, 0],
      ['R$ 99,90', false, 0],
      ['-17%', false, 1],
      ['R$ 1.299,00', true, 2],
      ['R$ 999,00', false, 2],
      ['R$ 1.299', false, undefined],
      ['R$ 89,90', false, undefined],
    ]);
  });
});

describe('lazy images', { timeout: 60_000 }, () => {
  it('tells an image a script never swapped in from ones that loaded or wait in a hidden slide', async () => {
    for (const capture of await captures('/visual-lazy.html')) {
      expect(image(capture, '#native')).toMatchObject({ lazy: 'native', complete: true });
      expect(image(capture, '#swapped')).toMatchObject({ lazy: 'script' });
      expect(image(capture, '#swapped')).not.toHaveProperty('pending');
      expect(image(capture, '#stuck')).toMatchObject({ lazy: 'script', pending: true });
      expect(capture.layout.images.find((i) => i.src.endsWith('?slide=2'))).toMatchObject({
        offscreen: true,
      });
    }
  });
});

describe('failed requests', () => {
  it('keeps the browser reason or the status, and leaves out what the egress proxy refused', () => {
    const failures = failuresOf([
      { method: 'GET', url: 'https://a.example/x.png', resourceType: 'image', status: 404 },
      {
        method: 'GET',
        url: 'https://b.example/y.png',
        resourceType: 'image',
        failure: 'net::ERR_NAME_NOT_RESOLVED',
      },
      {
        method: 'GET',
        url: 'https://c.example/z.png',
        resourceType: 'image',
        failure: 'x',
        refusal: 'private',
      },
      { method: 'GET', url: 'https://a.example/ok.png', resourceType: 'image', status: 200 },
    ]);
    expect([...failures]).toEqual([
      ['https://a.example/x.png', 'HTTP 404'],
      ['https://b.example/y.png', 'net::ERR_NAME_NOT_RESOLVED'],
    ]);
  });
});
