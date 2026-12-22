import http from 'node:http';
import net from 'node:net';
import { chromium, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FixtureSite } from '../testing/fixture-site.ts';
import { BROWSER_LOCALE, BrowserPool, TOOL_TAG } from './browser-pool.ts';
import { DESKTOP, DEVICES, type DeviceId } from './devices.ts';
import { MAX_BLOCKED_KEPT, type BrowserSession } from './session.ts';
import { IDLE_MACHINE } from '../testing/idle-machine.ts';

let site: FixtureSite;
/** Local targets allowed, as when a user tests their own development server. */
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

/**
 * Loads the interactions page and waits for its load beacon to be answered,
 * then ends the initial load so the guards apply. (Not `networkidle`: the
 * page never reads the beacon's response body, as many real pages do not, so
 * Chromium keeps that request open.)
 */
async function open(session: BrowserSession): Promise<void> {
  await session.page.goto(site.url('/interactions.html'));
  await expect.poll(() => session.page.textContent('#status')).toBe('/api/echo?from=load: 200');
  await session.endInitialLoad();
}

const hitPaths = (method: string) => site.hits.filter((h) => h.method === method).map((h) => h.path);

describe('browser sessions', { timeout: 30_000 }, () => {
  it('knows the version of each browser it launched, for the report', () => {
    expect(pool.versions()).toEqual({
      chromium: expect.stringMatching(/^\d+\.\d+/) as unknown,
      webkit: expect.stringMatching(/^\d+\.\d+/) as unknown,
    });
  });

  it.each<DeviceId>(['desktop-24', 'iphone-17'])(
    'load a page on %s through the proxy, naming the tool, in the same language on every engine',
    async (id) => {
      await pool.withSession(DEVICES[id], async (session) => {
        await session.page.goto(site.url('/clean.html'));
        const seen = await session.page.evaluate(() => ({
          ua: navigator.userAgent,
          width: window.innerWidth,
          language: navigator.language,
        }));
        expect(seen.ua).toContain(TOOL_TAG);
        expect(seen.width).toBe(DEVICES[id].viewport.width);
        expect(seen.language).toBe(BROWSER_LOCALE);
      });
    },
  );

  it('lets the initial load post, then aborts a POST triggered by an interaction before it leaves the browser', async () => {
    await pool.withSession(DESKTOP, async (session) => {
      await open(session);
      await session.page.click('#load-more');
      await expect.poll(() => session.page.textContent('#status')).toBe('/api/echo?from=click: blocked');
      expect(session.blocked).toEqual([
        {
          method: 'POST',
          url: site.url('/api/echo?from=click'),
          rule: 'network-guard',
          reason: 'POST requests are not sent after the initial load',
        },
      ]);
    });
    expect(hitPaths('POST')).toContain('/api/echo?from=load');
    expect(hitPaths('POST')).not.toContain('/api/echo?from=click');
  });

  it('runs Chromium in its own sandbox unless the system cannot give it one (ADR-0039)', async () => {
    const launch = vi.spyOn(chromium, 'launch').mockRejectedValue(new Error('stop here'));
    const own = await BrowserPool.start({ machine: IDLE_MACHINE });
    try {
      vi.stubEnv('ASV_CHROMIUM_SANDBOX', undefined);
      await expect(own.warmUp('chromium')).rejects.toThrow('stop here');
      await expect(own.labPort()).rejects.toThrow('stop here');
      vi.stubEnv('ASV_CHROMIUM_SANDBOX', '0');
      await expect(own.warmUp('chromium')).rejects.toThrow('stop here');
      expect(launch.mock.calls.map(([options]) => options?.chromiumSandbox)).toEqual([true, true, false]);
      launch.mockRejectedValue(new Error('FATAL: No usable sandbox! Update your kernel'));
      await expect(own.warmUp('chromium')).rejects.toThrow(/user namespaces/);
    } finally {
      vi.unstubAllEnvs();
      launch.mockRestore();
      await own.close();
    }
  });

  it.each<DeviceId>(['desktop-24', 'iphone-17'])(
    'keeps a WebSocket opened after the load from reaching its server on %s (ADR-0039)',
    async (id) => {
      const upgrades: string[] = [];
      const server = http.createServer((_req, res) => {
        res.setHeader('content-type', 'text/html');
        res.end(`<button id="b">Go</button><script>
          const open = (path) => new WebSocket('ws://' + location.host + path);
          open('/early');
          document.querySelector('#b').onclick = () => { open('/late').onopen = (e) => e.target.send('x'); };
        </script>`);
      });
      server.on('upgrade', (req, socket) => {
        upgrades.push(req.url ?? '');
        socket.destroy();
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address() as net.AddressInfo;
      try {
        await pool.withSession(DEVICES[id], async (session) => {
          await session.page.goto(`http://127.0.0.1:${port}/`);
          // WebKit on Windows opens no socket through a proxy, so only Chromium proves the load's own.
          if (id === 'desktop-24') await expect.poll(() => upgrades).toEqual(['/early']);
          await session.endInitialLoad();
          await session.page.click('#b');
          await expect
            .poll(() => session.blocked.map((b) => `${b.method} ${b.url}`))
            .toEqual([`WEBSOCKET ws://127.0.0.1:${port}/late`]);
          await session.page.waitForTimeout(300);
          expect(upgrades).not.toContain('/late');
        });
      } finally {
        server.closeAllConnections();
        server.close();
      }
    },
  );

  it('keeps the first blocked requests for the report and counts the rest', async () => {
    const burst = MAX_BLOCKED_KEPT + 5;
    await pool.withSession(DESKTOP, async (session) => {
      await open(session);
      await session.page.evaluate(async (n) => {
        const post = () => fetch('/api/echo?from=burst', { method: 'POST' });
        await Promise.allSettled(Array.from({ length: n }, post));
      }, burst);
      expect(session.blocked).toHaveLength(MAX_BLOCKED_KEPT);
      expect(session.blockedCount).toBe(burst);
    });
    expect(hitPaths('POST')).not.toContain('/api/echo?from=burst');
  });

  it('abandons a session whose signal aborts, closing its page and freeing its slot', async () => {
    const single = await BrowserPool.start({ allowLocal: true, maxContexts: 1, machine: IDLE_MACHINE });
    const seen: { page?: Page } = {};
    try {
      const controller = new AbortController();
      const hung = single.withSession(
        DESKTOP,
        (session) => {
          seen.page = session.page;
          // The attempt runs out of time while the page hangs.
          controller.abort(new Error('time budget exhausted'));
          return new Promise<never>(() => undefined);
        },
        controller.signal,
      );
      await expect(hung).rejects.toThrow('time budget exhausted');
      expect(seen.page?.isClosed()).toBe(true);
      await single.withSession(DESKTOP, (session) => session.page.goto(site.url('/clean.html')));
    } finally {
      await single.close();
    }
  });

  it('stops waiting for a browser still launching when the signal aborts, and the launch goes on', async () => {
    const cold = await BrowserPool.start({ allowLocal: true, machine: IDLE_MACHINE });
    try {
      const controller = new AbortController();
      let used = false;
      const waiting = cold.withSession(
        DESKTOP,
        () => {
          used = true;
          return Promise.resolve();
        },
        controller.signal,
      );
      // Chromium takes hundreds of milliseconds to launch: the attempt's time ends first.
      setTimeout(() => {
        controller.abort(new Error('time budget exhausted'));
      }, 10);
      await expect(waiting).rejects.toThrow('time budget exhausted');
      // It stopped waiting before Chromium was up, whatever the machine's speed.
      expect(cold.versions()).toEqual({});
      expect(used).toBe(false);
      // The launch was not cancelled: the next session uses it.
      await cold.withSession(DESKTOP, (session) => session.page.goto(site.url('/clean.html')));
    } finally {
      await cold.close();
    }
  });

  it("holds an agent to its share of contexts, without blocking another agent's (ADR-0020)", async () => {
    const open: string[] = [];
    let peak = 0;
    const visit = (holder: { id: string; maxContexts: number }) =>
      pool.withSession(
        DESKTOP,
        async () => {
          open.push(holder.id);
          peak = Math.max(peak, open.filter((id) => id === 'dom').length);
          await new Promise((resolve) => setTimeout(resolve, 30));
          open.splice(open.indexOf(holder.id), 1);
        },
        undefined,
        holder,
      );
    const dom = { id: 'dom', maxContexts: 1 };
    const visual = { id: 'visual', maxContexts: 2 };
    await Promise.all([visit(dom), visit(dom), visit(visual)]);
    expect(peak).toBe(1);
    // Both of visual's contexts open together, held until counted.
    let close: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (close = resolve));
    let together = 0;
    const hold = () =>
      pool.withSession(
        DESKTOP,
        async () => {
          together++;
          await held;
        },
        undefined,
        visual,
      );
    const both = [hold(), hold()];
    await expect.poll(() => together).toBe(2);
    close();
    await Promise.all(both);
  });

  it('opens a context only when memory is free or no other context is open', async () => {
    let free = 0;
    const tight = await BrowserPool.start({
      allowLocal: true,
      machine: { ...IDLE_MACHINE, free: () => free, pollMs: 5 },
    });
    try {
      const order: string[] = [];
      let release: () => void = () => undefined;
      const opened = Promise.withResolvers<undefined>();
      const first = tight.withSession(DESKTOP, async () => {
        order.push('first opened');
        opened.resolve(undefined);
        await new Promise<void>((resolve) => (release = resolve));
        order.push('first closing');
      });
      await opened.promise;
      const second = tight.withSession(DESKTOP, () => Promise.resolve(order.push('second opened')));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(order).toEqual(['first opened']);
      release();
      await Promise.all([first, second]);
      expect(order).toEqual(['first opened', 'first closing', 'second opened']);
      free = 8 * 1024 ** 3;
      await Promise.all([1, 2].map(() => tight.withSession(DESKTOP, () => Promise.resolve())));
    } finally {
      await tight.close();
    }
  });

  it('sends a GraphQL query and blocks a GraphQL mutation', async () => {
    await pool.withSession(DESKTOP, async (session) => {
      await open(session);
      await session.page.click('#graphql-query');
      await expect.poll(() => session.page.textContent('#status')).toBe('/graphql?op=query: 200');
      await session.page.click('#graphql-mutation');
      await expect.poll(() => session.page.textContent('#status')).toBe('/graphql?op=mutation: blocked');
    });
    expect(hitPaths('POST')).toContain('/graphql?op=query');
    expect(hitPaths('POST')).not.toContain('/graphql?op=mutation');
  });

  it('keeps the page in place when a script navigates, and closes windows it opens', async () => {
    const before = site.hits.length;
    await pool.withSession(DESKTOP, async (session) => {
      await open(session);
      await session.page.evaluate(() => (document.body.dataset.marker = 'same document'));
      await session.page.click('#script-navigation');
      await session.page.click('#open-window');
      await expect.poll(() => session.popupsClosed).toBe(1);
      expect(session.page.url()).toBe(site.url('/interactions.html'));
      expect(await session.page.getAttribute('body', 'data-marker')).toBe('same document');
      expect(session.blocked.map((b) => b.rule)).toContain('navigation-guard');
    });
    expect(site.hits.slice(before).map((h) => h.path)).not.toContain('/clean.html');
  });
});

describe('the egress proxy in front of the browser', { timeout: 30_000 }, () => {
  it.each<DeviceId>(['desktop-24', 'iphone-17'])(
    'keeps %s away from loopback unless local targets are allowed',
    async (id) => {
      const strict = await BrowserPool.start();
      const before = site.hits.length;
      try {
        await strict.withSession(DEVICES[id], async (session) => {
          // A failed connection, not an HTTP status that would read as the site's answer.
          await expect(session.page.goto(site.url('/clean.html'))).rejects.toThrow();
        });
        expect(strict.refusals[0]?.reason).toContain('loopback');
        expect(site.hits.length).toBe(before);
      } finally {
        await strict.close();
      }
    },
  );

  it('refuses the requests of a page whose host rebinds to a private address after loading', async () => {
    let lookups = 0;
    const rebinding = await BrowserPool.start({
      // A public answer for the page, a loopback answer for everything after it.
      lookup: () => Promise.resolve([lookups++ === 0 ? '93.184.215.14' : '127.0.0.1']),
      dial: () => net.connect({ host: '127.0.0.1', port: site.port }),
    });
    const before = site.hits.length;
    try {
      await rebinding.withSession(DESKTOP, async (session) => {
        await session.page.goto('http://rebind.example/clean.html');
        const loaded = await session.page.$eval('img', (img) => img.naturalWidth);
        expect(loaded).toBe(0);
      });
      expect(
        rebinding.refusals.some((r) => r.host === 'rebind.example' && r.reason.includes('loopback')),
      ).toBe(true);
      expect(site.hits.slice(before).map((h) => h.path)).toEqual(['/clean.html']);
    } finally {
      await rebinding.close();
    }
  });
});
