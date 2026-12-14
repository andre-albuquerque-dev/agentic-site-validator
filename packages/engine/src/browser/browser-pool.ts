/**
 * The browser pool (docs/ARCHITECTURE.md, engine/browser): launches Chromium
 * and WebKit once each, on demand, and gives every task its own context for a
 * device, within a bound on open contexts. Every browser goes through the
 * pool's egress proxy (ADR-0016), so none can run without it.
 */
import { chromium, webkit, type Browser, type BrowserContextOptions } from 'playwright';
import { Semaphore } from '../core/semaphore.ts';
import { EgressProxy, type EgressProxyOptions, type Refusal } from '../safety/egress-proxy.ts';
import type { BrowserEngine, DeviceProfile } from './devices.ts';
import { BrowserSession } from './session.ts';

/** Appended to every user agent, so sites can tell the tool from a person (ADR-0010). */
export const TOOL_TAG =
  'agentic-site-validator (+https://github.com/andre-albuquerque-dev/agentic-site-validator)';

/** Open contexts at once: enough for the shared load and two own-context agents, light on memory. */
export const DEFAULT_MAX_CONTEXTS = 4;

export interface PoolOptions extends EgressProxyOptions {
  maxContexts?: number;
}

const LAUNCHERS = { chromium, webkit } as const;

export function contextOptions(device: DeviceProfile): BrowserContextOptions {
  return {
    viewport: device.viewport,
    screen: device.screen,
    deviceScaleFactor: device.deviceScaleFactor,
    isMobile: device.isMobile,
    hasTouch: device.hasTouch,
    userAgent: `${device.userAgent} ${TOOL_TAG}`,
    // Service worker requests escape page-level interception; downloads and permissions stay off.
    serviceWorkers: 'block',
    acceptDownloads: false,
    permissions: [],
  };
}

export class BrowserPool {
  readonly #proxy: EgressProxy;
  readonly #slots: Semaphore;
  readonly #browsers = new Map<BrowserEngine, Promise<Browser>>();

  private constructor(proxy: EgressProxy, maxContexts: number) {
    this.#proxy = proxy;
    this.#slots = new Semaphore(maxContexts);
  }

  static async start({
    maxContexts = DEFAULT_MAX_CONTEXTS,
    ...proxyOptions
  }: PoolOptions = {}): Promise<BrowserPool> {
    return new BrowserPool(await EgressProxy.start(proxyOptions), maxContexts);
  }

  /** Hosts the egress proxy refused, each with the reason and how many times. */
  get refusals(): readonly Refusal[] {
    return this.#proxy.refusals;
  }

  /** Every connection the egress proxy refused, including those past the list's limit. */
  get refusedCount(): number {
    return this.#proxy.refusedCount;
  }

  /** Opens a session for the device, runs `use`, and closes the context whatever happens. */
  withSession<T>(device: DeviceProfile, use: (session: BrowserSession) => Promise<T>): Promise<T> {
    return this.#slots.run(async () => {
      const browser = await this.#browser(device.engine);
      const context = await browser.newContext(contextOptions(device));
      try {
        return await use(await BrowserSession.open(context, device));
      } finally {
        await context.close();
      }
    });
  }

  async close(): Promise<void> {
    const launched = [...this.#browsers.values()];
    this.#browsers.clear();
    await Promise.allSettled(launched.map(async (browser) => (await browser).close()));
    await this.#proxy.close();
  }

  #browser(engine: BrowserEngine): Promise<Browser> {
    let browser = this.#browsers.get(engine);
    if (!browser) {
      browser = LAUNCHERS[engine].launch({ proxy: { server: this.#proxy.url } });
      // A failed launch is not cached, so the next session tries again.
      browser.catch(() => this.#browsers.delete(engine));
      this.#browsers.set(engine, browser);
    }
    return browser;
  }
}
