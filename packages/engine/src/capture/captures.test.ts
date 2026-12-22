/**
 * Captures with real browsers against the fixture site (ADR-0018): what a
 * capture records and leaves out, one load per capture, obstacles, the site
 * slowing the run down, and a whole run within ten loads of the page.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../browser/browser-pool.ts';
import { DEVICE_IDS } from '../browser/devices.ts';
import type { AgentContext, SpecialistAgent } from '../orchestrator/agent-runner.ts';
import { runValidation } from '../orchestrator/run-validation.ts';
import { createReconnaissance } from '../profile/reconnaissance.ts';
import { Redactor } from '../safety/redaction.ts';
import type { Capture } from '../schemas/capture.ts';
import type { AgentOutput, SpecialistId } from '../schemas/contract.ts';
import { FixtureSite } from '../testing/fixture-site.ts';
import { IDLE_MACHINE } from '../testing/idle-machine.ts';
import { readFileSync } from 'node:fs';
import { Capture as CaptureSchema } from '../schemas/capture.ts';
import {
  Captures,
  createCapturer,
  createDriver,
  unavailableReason,
  type CaptureOutcome,
} from './captures.ts';
import { TargetLoads } from './politeness.ts';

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

const storeFor = (path: string, loads = new TargetLoads(), pictures = false) =>
  new Captures({
    url: site.url(path),
    loads,
    redactor: new Redactor(),
    take: createCapturer(pool),
    pictures,
  });

const captured = (outcome: CaptureOutcome) => {
  if ('unavailable' in outcome) throw new Error(outcome.unavailable);
  return outcome.capture;
};

const pageLoads = (path: string) => site.hits.filter((h) => h.path.split('?')[0] === path).length;

describe('a capture', () => {
  it('records the load, the console, the errors and the layout, and takes no image', async () => {
    const capture = captured(await storeFor('/defects.html').reproduction());
    expect(capture).toMatchObject({ id: 'B', device: 'desktop-24', status: 200 });
    expect(capture.blocked).toBeUndefined();
    expect(capture.console).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ level: 'error', text: 'Failed to render widget: missing config' }),
        expect.objectContaining({ level: 'warning', text: 'Deprecated API used' }),
      ]),
    );
    // Each exception keeps the script it was thrown from: the page's own, and the vendor's on another host.
    expect(capture.pageErrors).toHaveLength(2);
    expect(capture.pageErrors).toEqual(
      expect.arrayContaining([
        // The capture is redacted: the page's IP address is not kept.
        {
          message: 'Uncaught widget failure',
          source: expect.stringMatching(/^http:\/\/\[REDACTED:ip\]:\d+\/defects\.html$/) as string,
        },
        {
          message: 'Vendor widget crashed',
          source: site.url('/assets/third-party.js').replace('127.0.0.1', 'localhost'),
        },
      ]),
    );
    const status = (path: string) => capture.requests.find((r) => r.url.endsWith(path))?.status;
    expect([status('/assets/missing.png'), status('/api/missing'), status('/assets/pixel.svg')]).toEqual([
      404, 404, 200,
    ]);
    const broken = capture.layout.images.find((i) => i.src.endsWith('/assets/missing.png'));
    // A broken image settles with no natural size; Chromium draws its alt text instead.
    expect(broken).toMatchObject({ complete: true, naturalWidth: 0, naturalHeight: 0 });
    expect(capture.dom.aria).toContain('heading "A page with known defects"');
    expect(capture).not.toHaveProperty('screenshot');
    expect(capture.headers['content-type']).toContain('text/html');
  });

  it('keeps no form value, textarea text or inline script body, but keeps structured data', async () => {
    const { dom } = captured(await storeFor('/defects.html').reproduction());
    expect(dom.html).not.toContain('maria.silva@example.com');
    expect(dom.html).not.toContain('private note');
    expect(dom.html).not.toContain('inline-script-secret');
    expect(dom.html).toContain('"@type": "WebPage"');
  });

  it('records a page that requires Trusted Types, still without its inline script body', async () => {
    const { dom, axe } = captured(await storeFor('/trusted-types.html').reproduction());
    expect(dom.html).toContain('A page that requires Trusted Types');
    expect(dom.html).not.toContain('tt-inline-secret');
    expect(dom.html).not.toContain('tt-user@example.com');
    expect(dom.html).toContain('"@type": "WebPage"');
    expect(axe).toBeDefined();
  });

  it('is taken once per device, emulates that device, and is redacted before agents read it', async () => {
    const before = pageLoads('/defects.html');
    const store = storeFor('/defects.html?email=maria.silva@example.com');
    const [first, second] = await Promise.all([store.device('iphone-17'), store.device('iphone-17')]);
    expect(first).toBe(second);
    expect(pageLoads('/defects.html') - before).toBe(1);
    const capture = captured(first);
    expect(capture).toMatchObject({ id: 'device:iphone-17', device: 'iphone-17' });
    expect(capture.layout.viewportWidth).toBeLessThan(500);
    // The 1400 px strip overflows a phone, which a desktop capture cannot show.
    expect(capture.layout.documentWidth).toBeGreaterThan(capture.layout.viewportWidth);
    expect(capture.url).not.toContain('maria.silva');
  });

  it('marks a capture that meets an obstacle, and stops new loads after two in a row', async () => {
    const store = storeFor('/challenge.html?status=403');
    const first = await store.device('desktop-24');
    expect(unavailableReason(first)).toMatch(/^capture device:desktop-24 met an obstacle \(bot-challenge: /);
    await store.reproduction();
    expect(unavailableReason(await store.device('ipad-air-5'))).toMatch(
      /^no new loads: two loads in a row met an obstacle/,
    );
  });

  it("waits for a 429's Retry-After before the next load, and stops new loads at the second", async () => {
    const store = storeFor('/clean.html?status=429&retry-after=1');
    const started = Date.now();
    await store.reproduction();
    await store.device('desktop-24');
    expect(Date.now() - started).toBeGreaterThanOrEqual(1_000);
    expect(unavailableReason(await store.device('ipad-air-5'))).toBe(
      'no new loads: the site asked us to slow down',
    );
  });
});

describe('a live session', () => {
  const liveStore = (path: string, loads = new TargetLoads()) =>
    new Captures({ url: site.url(path), loads, redactor: new Redactor(), drive: createDriver(pool) });

  it('drives a settled page on a device and reads its layout again, as one more load', async () => {
    const before = pageLoads('/responsive-defects.html');
    const loads = new TargetLoads();
    const outcome = await liveStore('/responsive-defects.html', loads).live('iphone-17', async (view) => {
      const overflow = async () => {
        const { documentWidth, viewportWidth } = await view.layout();
        return documentWidth - viewportWidth;
      };
      const atDevice = await overflow();
      await view.executor.resize(600, view.device.viewport.height);
      return {
        device: view.device.id,
        atDevice,
        at600: await overflow(),
        actions: view.executor.actions.length,
      };
    });
    // The 520 px box overflows the 402 px phone and fits 600 px; the resize went through the executor.
    expect(outcome).toEqual({ value: { device: 'iphone-17', atDevice: 126, at600: 0, actions: 1 } });
    expect(pageLoads('/responsive-defects.html') - before).toBe(1);
    expect(loads.loads).toBe(1);
  }, 30_000);

  it('is unavailable when its load meets an obstacle, and redacts what it returns', async () => {
    const blocked = await liveStore('/challenge.html?status=403').live('galaxy-s25', () =>
      Promise.resolve(1),
    );
    expect(blocked).toEqual({
      unavailable: expect.stringMatching(/^the live session met an obstacle \(bot-challenge: /) as string,
    });
    const read = await liveStore('/clean.html').live('galaxy-s25', () =>
      Promise.resolve('write to maria.silva@example.com'),
    );
    expect(read).toEqual({ value: 'write to [REDACTED:email]' });
  }, 30_000);

  it('is unavailable in a run without a browser', async () => {
    const store = new Captures({
      url: site.url('/clean.html'),
      loads: new TargetLoads(),
      redactor: new Redactor(),
    });
    expect(await store.live('iphone-17', () => Promise.resolve(1))).toEqual({
      unavailable: 'this run has no browser for live sessions',
    });
  });
});

describe('the captures the design is judged on', () => {
  it('are of the computer and the phone, from those already taken: no new load, and no picture', async () => {
    const store = storeFor('/index.html');
    expect(await store.showcase()).toEqual([]);
    await store.device('galaxy-s25');
    const before = pageLoads('/index.html');
    const [phone, ...others] = await store.showcase();
    expect([phone?.device, others]).toEqual(['galaxy-s25', []]);
    expect(phone?.design).toBeDefined();
    expect(phone).not.toHaveProperty('firstScreen');
    expect(pageLoads('/index.html')).toBe(before);
  });

  it('come with the whole page on the computer when a review asks for it, and count none of its requests', async () => {
    const store = storeFor('/network-defects.html', new TargetLoads(), true);
    const capture = captured(await store.device('desktop-24'));
    expect(capture.screenshot?.png.subarray(1, 4).toString()).toBe('PNG');
    // The image of the whole page makes Chromium ask for the broken picture again, after the recording.
    expect(capture.requests.filter((r) => r.url.endsWith('/assets/missing-photo.png'))).toHaveLength(1);
  });
});

describe('the desktop device', () => {
  it('is capture A when the run has it: one load less', async () => {
    const stored: unknown = JSON.parse(
      readFileSync(new URL('../../../../fixtures/captures/clean-desktop.json', import.meta.url), 'utf8'),
    );
    const a = CaptureSchema.parse(stored);
    const store = new Captures({ url: a.url, loads: new TargetLoads(), redactor: new Redactor() });
    store.setA(a);
    const outcome = await store.device('desktop-24');
    expect('capture' in outcome && outcome.capture.id).toBe('A');
    // Other devices still need their own load.
    expect(await store.device('desktop-19')).toEqual({
      unavailable: 'this run has no browser to take captures',
    });
  });
});

describe('how a capture records delivery', () => {
  it("keeps each response's delivery headers but never its cookies, the redirects before the page and its time to first byte", async () => {
    const capture = captured(await storeFor('/go?to=%2Fapi%2Fcookie%3Fdelay%3D300').reproduction());
    expect(capture.redirects).toEqual([{ url: expect.stringMatching(/\/go\?to=/) as string, status: 302 }]);
    const document = capture.requests.find((r) => r.url.includes('/api/cookie'));
    expect(document?.headers).toEqual({
      'content-type': 'application/json',
      'cache-control': 'private, max-age=60',
      etag: '"v1"',
    });
    expect(capture.headers['set-cookie']).toBeUndefined();
    // The page answered 300 ms late, after a redirect: both count in the time to first byte.
    expect(capture.timing.timeToFirstByteMs).toBeGreaterThanOrEqual(300);
    // A loopback origin is a secure context, though it is plain HTTP (W3C Secure Contexts).
    expect(capture.secureContext).toBe(true);
  });

  it('records a failed connection as a failure, never as a status, and says why the proxy refused a host', async () => {
    const capture = captured(await storeFor('/network-defects.html').reproduction());
    const request = (part: string) => capture.requests.find((r) => r.url.includes(part));
    expect(request('cdn.nowhere.invalid')).toMatchObject({
      failure: expect.any(String) as string,
      refusal: expect.stringContaining('could not be resolved') as string,
    });
    expect(request('cdn.nowhere.invalid')?.status).toBeUndefined();
    // The server closed the connection: the proxy fails it too, instead of answering 502.
    expect(request('/drop/widget.js')).toMatchObject({ failure: 'net::ERR_EMPTY_RESPONSE' });
    expect(request('/drop/widget.js')?.status).toBeUndefined();
    expect(request('/drop/widget.js')?.refusal).toBeUndefined();
    // The failure keeps Chromium's code whole through redaction.
    expect(request(':1/offline.js')).toMatchObject({ failure: 'net::ERR_UNSAFE_PORT' });
    expect(request('/assets/vendor.5c7d9e1a.js')?.headers).toMatchObject({
      'content-encoding': 'gzip',
      'cache-control': 'no-store',
    });
    expect(request('/assets/legacy.js')?.headers?.['content-encoding']).toBeUndefined();
    expect(request('/assets/legacy.js')?.bodyBytes).toBeGreaterThan(1024);
    expect(request('/assets/missing-photo.png')?.status).toBe(404);
    expect(capture.requests.filter((r) => r.url.endsWith('/assets/missing-photo.png'))).toHaveLength(1);
  });
});

describe("how a capture records APIs, privacy and the tool's own phases", () => {
  const at = (capture: Capture, path: string) => capture.requests.find((r) => r.url.endsWith(path));
  const after = (capture: Capture, from: number | undefined) =>
    capture.requests
      .slice(from ?? capture.requests.length)
      .map(
        (r) =>
          new URL(r.url.replace(/\[REDACTED:ip\]/, 'ip')).pathname +
          new URL(r.url.replace(/\[REDACTED:ip\]/, 'ip')).search,
      );

  it('keeps what an API body showed, never the body: invalid JSON, GraphQL errors and a redacted snippet of a failure', async () => {
    const capture = captured(await storeFor('/network-api.html').reproduction());
    expect(at(capture, '/api/products/42')).toMatchObject({ status: 200, resourceType: 'fetch' });
    expect(at(capture, '/api/products/42')?.api).toBeUndefined();
    expect(at(capture, '/api/cart?status=500')).toMatchObject({
      status: 500,
      api: { snippet: '{"error":"Internal error","trace":"contact [REDACTED:email]"}' },
    });
    expect(at(capture, '/api/recommendations?html=1')?.api).toEqual({
      invalidJson: true,
      snippet: '<!doctype html><title>Error</title><p>Upstream error</p>',
    });
    expect(at(capture, '/graphql?errors=1')).toMatchObject({
      method: 'POST',
      status: 200,
      api: { graphql: { operation: 'CartSummary' }, graphqlErrors: 1 },
    });
    expect(at(capture, '/api/stock?ms=1100')?.durationMs).toBeGreaterThanOrEqual(1_100);
  });

  it('keeps the cookies before and after the consent choice by name and flags, and what the banner offered', async () => {
    const capture = captured(await storeFor('/network-privacy.html').reproduction());
    const { privacy, marks } = capture;
    expect(privacy?.cookiesBefore).toEqual([
      {
        name: 'ad_id',
        domain: 'localhost',
        secure: true,
        httpOnly: false,
        sameSite: 'None',
        expiresInDays: 1,
      },
    ]);
    expect(privacy?.consent).toEqual({
      action: 'rejected',
      banner: 'generic',
      control: 'Rejeitar todos',
      offered: ['Aceitar todos', 'Rejeitar todos'],
    });
    expect(privacy?.cookiesAfter?.map((c) => c.name).sort()).toEqual(['ad_after_reject', 'ad_id', 'consent']);
    // No value is ever read into the capture.
    expect(JSON.stringify(privacy)).not.toContain('fixture');
    // Query values are redacted like every URL a capture keeps.
    expect(after(capture, marks?.choice)).toEqual(['/track?name=[REDACTED:url-param]']);
  });

  it('marks the scroll through the page, so the requests it triggered are told from the load', async () => {
    const capture = captured(await storeFor('/network-lazy.html').reproduction());
    const scrolled = after(capture, capture.marks?.scroll);
    expect(scrolled).toEqual(
      expect.arrayContaining(['/assets/missing-lazy-photo.png', '/api/stories?page=2&status=500']),
    );
    expect(capture.requests.slice(0, capture.marks?.scroll).map((r) => r.url)).not.toContainEqual(
      expect.stringContaining('/api/stories') as string,
    );
  });

  it('marks the typing in the search field, so the suggestions requests are told from the clicks', async () => {
    const capture = captured(await storeFor('/network-search.html').interaction());
    expect(capture.interactions?.actions).toContainEqual(
      expect.objectContaining({ action: 'type', outcome: 'done', detail: 'produtos' }),
    );
    expect(after(capture, capture.marks?.search)).toEqual(
      ['p', 'pr', 'pro', 'prod', 'produ', 'produt', 'produto', 'produtos'].map((q) => `/api/suggest?q=${q}`),
    );
  });

  it("records each script's main-thread time in long frames, with its longest run", async () => {
    const capture = captured(await storeFor('/network-third-party.html').reproduction());
    const widget = capture.scripts?.find((s) => s.url.endsWith('/assets/heavy-widget.js'));
    expect(widget?.url).toMatch(/^http:\/\/localhost:\d+\//);
    expect(widget?.longestMs).toBeGreaterThanOrEqual(100);
  });
});

describe('a whole run', () => {
  const clean = (): AgentOutput => ({
    status: 'passed',
    findings: [],
    metrics: {},
    coverage: { scenariosRun: [], scenariosSkipped: [], capsReached: [] },
  });
  /** An agent that reads captures the way analyzers will, without a live session. */
  const reader = (id: SpecialistId, read: (ctx: AgentContext) => Promise<unknown>): SpecialistAgent => ({
    id,
    run: async (ctx) => {
      await read(ctx);
      return clean();
    },
  });

  it('loads the page at most nine times with no interactive scenario and no performance agent', async () => {
    const before = pageLoads('/defects.html');
    const seenA: string[] = [];
    const outcomes: string[] = [];
    const everyDevice = async (ctx: AgentContext) => {
      const all = await Promise.all(DEVICE_IDS.map((d) => ctx.captures.device(d)));
      outcomes.push(...all.map((o) => unavailableReason(o) ?? 'ok'));
    };
    const report = await runValidation(
      { url: site.url('/defects.html'), options: { allowLocal: true } },
      {
        recon: createReconnaissance(pool),
        capture: createCapturer(pool),
        machine: IDLE_MACHINE,
        agents: [
          reader('console', async (ctx) => {
            seenA.push(ctx.captures.a?.id ?? 'none');
            await ctx.captures.reproduction();
          }),
          reader('network', (ctx) => ctx.captures.reproduction()),
          reader('responsive', everyDevice),
          reader('visual', everyDevice),
        ],
      },
    );
    expect(report.status).toBe('completed');
    expect(seenA).toEqual(['A']);
    // Reconnaissance (A), one reproduction (B) and seven devices: the desktop profile's is capture A.
    expect(pageLoads('/defects.html') - before).toBe(9);
  }, 60_000);
});
