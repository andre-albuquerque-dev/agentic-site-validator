/**
 * What happens to a page before agents look at it: the readiness ladder, the
 * consent banner and masked screenshots, on the fixture site.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { StepRecorder } from '../resilience/step-recorder.ts';
import { FixtureSite } from '../testing/fixture-site.ts';
import { BrowserPool } from './browser-pool.ts';
import { handleConsent, isRejectName } from './consent.ts';
import { DESKTOP } from './devices.ts';
import { DEFAULT_READINESS, escalateReadiness, waitForReady } from './readiness.ts';
import { MASKED_FIELDS, maskedScreenshot } from './screenshot.ts';
import type { BrowserSession } from './session.ts';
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

const onPage = <T>(path: string, use: (session: BrowserSession) => Promise<T>): Promise<T> =>
  pool.withSession(DESKTOP, async (session) => {
    await session.page.goto(site.url(path));
    return use(session);
  });

describe('readiness ladder', { timeout: 30_000 }, () => {
  it('scales the limits that can run out with the attempt, and keeps what counts as quiet (ADR-0017)', () => {
    expect(escalateReadiness(0)).toEqual(DEFAULT_READINESS);
    expect(escalateReadiness(2)).toEqual({
      ...DEFAULT_READINESS,
      loadTimeoutMs: 50_700,
      networkMaxMs: 8_450,
      domMaxMs: 5_070,
      maxScreens: 34,
    });
  });

  it('waits for late requests, late DOM changes and lazy images, recording each rung', async () => {
    const steps = new StepRecorder();
    await onPage('/readiness.html', async (session) => {
      await waitForReady(session, steps);
      expect(await session.page.textContent('#late')).toBe('second');
      expect(await session.page.evaluate(() => window.scrollY)).toBe(0);
      expect(session.phase).toBe('interactive');
    });
    expect(steps.steps.map((s) => [s.name, s.status])).toEqual([
      ['readiness.load', 'passed'],
      ['readiness.network-quiet', 'passed'],
      ['readiness.dom-stable', 'passed'],
      ['readiness.lazy-content', 'passed'],
    ]);
    expect(site.hits.map((h) => h.path)).toContain('/assets/pixel.svg?lazy');
  });

  it('marks a rung that runs out of time inconclusive and goes on', async () => {
    const steps = new StepRecorder();
    await onPage('/readiness.html', (session) =>
      waitForReady(session, steps, { domMaxMs: 100, maxScreens: 1 }),
    );
    expect(steps.steps.map((s) => [s.name, s.status, s.note])).toEqual([
      ['readiness.load', 'passed', undefined],
      ['readiness.network-quiet', 'passed', undefined],
      ['readiness.dom-stable', 'inconclusive', 'the DOM kept changing for 100 ms'],
      ['readiness.lazy-content', 'inconclusive', 'the page kept growing after 1 screens'],
    ]);
  });
});

describe('readiness ladder on a page that redirects by script', { timeout: 30_000 }, () => {
  it('follows the redirect and settles on the new document instead of failing', async () => {
    const steps = new StepRecorder();
    await onPage('/script-redirect.html', async (session) => {
      await waitForReady(session, steps);
      expect(new URL(session.page.url()).pathname).toBe('/clean.html');
    });
    expect(steps.steps.map((s) => s.name)).toEqual([
      'readiness.load',
      'readiness.network-quiet',
      'readiness.dom-stable',
      'readiness.lazy-content',
    ]);
  });
});

describe('consent banners', { timeout: 30_000 }, () => {
  it.each([
    ['Reject all', true],
    ['Rejeitar todos', true],
    ['Recusar', true],
    ['Rechazar todo', true],
    ['Necessary cookies only', true],
    ['Aceitar apenas os necessários', true],
    ['Continuar sem aceitar', true],
    ['Accept all', false],
    ['Aceitar todos', false],
    ['Allow all cookies', false],
    ['Accept all or reject', false],
    ['Settings', false],
  ])('classifies "%s" as a reject control: %s', (name, expected) => {
    expect(isRejectName(name)).toBe(expected);
  });

  const cookie = (session: BrowserSession) =>
    session.page
      .context()
      .cookies()
      .then((all) => all.find((c) => c.name === 'consent')?.value);

  it('chooses the reject control of a generic banner, in Portuguese', async () => {
    await onPage('/consent-reject.html', async (session) => {
      expect(await handleConsent(session.page)).toEqual({
        action: 'rejected',
        banner: 'generic',
        control: 'Rejeitar todos',
        offered: ['Aceitar todos', 'Rejeitar todos'],
      });
      expect(await cookie(session)).toBe('rejected');
    });
  });

  it('uses the known reject control of a consent platform', async () => {
    await onPage('/consent-onetrust.html', async (session) => {
      expect(await handleConsent(session.page)).toEqual({
        action: 'rejected',
        banner: 'OneTrust',
        control: 'Reject All',
        offered: ['Reject All', 'Accept All Cookies'],
      });
      expect(await cookie(session)).toBe('rejected');
    });
  });

  it('hides a banner that offers no reject control, without accepting anything', async () => {
    await onPage('/consent-accept-only.html', async (session) => {
      expect(await handleConsent(session.page)).toEqual({
        action: 'hidden',
        banner: 'generic',
        reason: 'the banner offers no reject or necessary-only control',
        offered: ['Accept', 'Got it'],
      });
      expect(await session.page.isVisible('#banner')).toBe(false);
      expect(await cookie(session)).toBeUndefined();
    });
  });

  it('does nothing on a page without a banner', async () => {
    await onPage('/clean.html', async (session) => {
      expect(await handleConsent(session.page)).toEqual({ action: 'none' });
    });
  });
});

describe('screenshots', { timeout: 30_000 }, () => {
  /** The colour of one CSS pixel of a PNG, decoded in the page. */
  const pixel = (session: BrowserSession, png: Buffer, x: number, y: number) =>
    session.page.evaluate(
      async ({ data, x, y }) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d');
        context?.drawImage(image, 0, 0);
        return [...(context?.getImageData(x, y, 1, 1).data ?? [])].slice(0, 3);
      },
      { data: png.toString('base64'), x, y },
    );

  it('masks every field that may hold personal data, and nothing else', async () => {
    await onPage('/form.html', async (session) => {
      expect(await session.page.locator(MASKED_FIELDS).count()).toBe(4);
      const { image } = await maskedScreenshot(session.page);
      const box = await session.page.locator('#email').boundingBox();
      const heading = await session.page.locator('h1').boundingBox();
      if (!box || !heading) throw new Error('fixture elements are missing');
      // Playwright paints masks in magenta by default.
      expect(await pixel(session, image, box.x + box.width / 2, box.y + box.height / 2)).toEqual([
        255, 0, 255,
      ]);
      expect(await pixel(session, image, heading.x + 2, heading.y + 2)).not.toEqual([255, 0, 255]);
    });
  });

  it('captures a finite animation at its end, so every run gives the same image', async () => {
    await onPage('/animated.html', async (session) => {
      const { image } = await maskedScreenshot(session.page);
      expect(await pixel(session, image, 100, 100)).toEqual([0, 128, 0]);
    });
  });

  it('cuts a full-page capture at the height cap and says so', async () => {
    await onPage('/readiness.html', async (session) => {
      const shot = await maskedScreenshot(session.page, { fullPage: true, maxHeight: 1_500 });
      expect(shot.capped).toBe(true);
      expect(shot.image.readUInt32BE(20)).toBe(1_500); // PNG IHDR height
    });
  });
});
