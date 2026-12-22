/**
 * The browser pool (docs/ARCHITECTURE.md, engine/browser): launches Chromium
 * and WebKit once each, on demand, and gives every task its own context for a
 * device, within a bound on open contexts. Every browser goes through the
 * pool's egress proxy (ADR-0016), so none can run without it.
 */
import { createServer } from 'node:net';
import { chromium, webkit, type Browser, type BrowserContextOptions, type LaunchOptions } from 'playwright';
import { abortable } from '../core/abortable.ts';
import { errorMessage } from '../core/errors.ts';
import { Semaphore } from '../core/semaphore.ts';
import { EgressProxy, type EgressProxyOptions, type Refusal } from '../safety/egress-proxy.ts';
import { AdmissionGate, type AdmissionGateOptions } from '../safety/admission-gate.ts';
import type { BrowserEngine, DeviceProfile } from './devices.ts';
import { BrowserSession } from './session.ts';
import { ensurePublicRoots } from './windows-roots.ts';

/** Appended to every user agent, so sites can tell the tool from a person (ADR-0010). */
export const TOOL_TAG =
  'agentic-site-validator (+https://github.com/andre-albuquerque-dev/agentic-site-validator)';

/** Open contexts at once: enough for the shared load and two own-context agents, light on memory. */
export const DEFAULT_MAX_CONTEXTS = 4;

export interface PoolOptions extends EgressProxyOptions {
  maxContexts?: number;
  /** How a new context waits for the machine (ADR-0020); injectable for tests. */
  machine?: AdmissionGateOptions;
}

/**
 * Who opens a context, and how many it may hold at once (ADR-0020): two for
 * `responsive` and `visual`, one for every other agent, so one agent cannot
 * take every slot.
 */
export interface ContextHolder {
  id: string;
  maxContexts: number;
}

const LAUNCHERS = {
  chromium: launchChromium,
  webkit: (options: LaunchOptions) => webkit.launch(options),
} as const;

const abortReason = (signal: AbortSignal): Error =>
  signal.reason instanceof Error ? signal.reason : new Error('the session was aborted');

/**
 * The language every context asks for: the machine's own. Left unset, each
 * engine picks its own default (Chromium the system's, WebKit en-US), so a
 * site that serves a page per language showed Portuguese on the desktop and
 * English on the iPhone, and a run compared two different pages.
 */
export const BROWSER_LOCALE = new Intl.DateTimeFormat().resolvedOptions().locale;

export function contextOptions(device: DeviceProfile): BrowserContextOptions {
  return {
    locale: BROWSER_LOCALE,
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
  #lab: Promise<{ browser: Browser; port: number }> | undefined;
  readonly #slots: Semaphore;
  readonly #gate: AdmissionGate;
  readonly #shares = new Map<string, Semaphore>();
  readonly #browsers = new Map<BrowserEngine, Promise<Browser>>();
  readonly #versions = new Map<BrowserEngine, string>();

  private constructor(proxy: EgressProxy, maxContexts: number, gate: AdmissionGate) {
    this.#proxy = proxy;
    this.#slots = new Semaphore(maxContexts);
    this.#gate = gate;
  }

  static async start({
    maxContexts = DEFAULT_MAX_CONTEXTS,
    machine,
    ...proxyOptions
  }: PoolOptions = {}): Promise<BrowserPool> {
    return new BrowserPool(await EgressProxy.start(proxyOptions), maxContexts, new AdmissionGate(machine));
  }

  /** Hosts the egress proxy refused, each with the reason and how many times. */
  get refusals(): readonly Refusal[] {
    return this.#proxy.refusals;
  }

  /** Every connection the egress proxy refused, including those past the list's limit. */
  get refusedCount(): number {
    return this.#proxy.refusedCount;
  }

  /** The version of each browser engine launched so far, for the report's environment. */
  versions(): Record<string, string> {
    return Object.fromEntries(this.#versions);
  }

  /** Launches the engines now, in parallel, so the first sessions do not wait for a launch. */
  async warmUp(...engines: BrowserEngine[]): Promise<void> {
    await Promise.all(engines.map((engine) => this.#browser(engine)));
  }

  /**
   * Opens a session for the device, runs `use`, and closes the context whatever
   * happens. A new context waits while the machine is short of free memory or
   * its CPU or event loop is saturated, unless no other context is open
   * (admission-gate.ts). When the signal aborts,
   * as when an agent's attempt runs out of time, `use` is abandoned and its
   * context closed at once, so a page that stopped responding never keeps a
   * slot from the next attempt. The signal also ends the wait for the
   * engine's launch, which goes on for the other sessions, so a browser slow
   * to start on a busy machine never holds an attempt past its time. With a
   * holder, the context also counts against the holder's share, which it
   * waits for before taking a slot.
   */
  withSession<T>(
    device: DeviceProfile,
    use: (session: BrowserSession) => Promise<T>,
    signal?: AbortSignal,
    holder?: ContextHolder,
  ): Promise<T> {
    const open = async (): Promise<T> => {
      const launch = this.#browser(device.engine);
      const browser = await (signal ? abortable(launch, signal, () => abortReason(signal)) : launch);
      const context = await browser.newContext(contextOptions(device));
      try {
        // Aborted while the context opened: close it without starting the work.
        if (signal?.aborted) throw abortReason(signal);
        const work = BrowserSession.open(context, device).then(use);
        return await (signal ? abortable(work, signal, () => abortReason(signal)) : work);
      } finally {
        await context.close();
      }
    };
    const slotted = () => this.#slots.run(() => this.#gate.run(open, signal), signal);
    return holder ? this.#share(holder).run(slotted, signal) : slotted();
  }

  #share({ id, maxContexts }: ContextHolder): Semaphore {
    let share = this.#shares.get(id);
    if (!share) {
      share = new Semaphore(maxContexts);
      this.#shares.set(id, share);
    }
    return share;
  }

  /**
   * The debugging port of the Chromium that lab runs use (ADR-0025): the full
   * browser, which Lighthouse needs, launched once, through the egress proxy
   * like every other browser of the pool.
   */
  labPort(): Promise<number> {
    this.#lab ??= freePort().then(async (port) => {
      const browser = await launchChromium({
        channel: 'chromium',
        args: [`--remote-debugging-port=${String(port)}`],
        proxy: { server: this.#proxy.url },
      });
      return { browser, port };
    });
    // A failed launch is not kept, so the next run tries again.
    this.#lab.catch(() => (this.#lab = undefined));
    return this.#lab.then(({ port }) => port);
  }

  async close(): Promise<void> {
    const lab = this.#lab;
    this.#lab = undefined;
    await lab?.then(({ browser }) => browser.close()).catch(() => undefined);
    const launched = [...this.#browsers.values()];
    this.#browsers.clear();
    await Promise.allSettled(launched.map(async (browser) => (await browser).close()));
    await this.#proxy.close();
  }

  #browser(engine: BrowserEngine): Promise<Browser> {
    let browser = this.#browsers.get(engine);
    if (!browser) {
      const launch = LAUNCHERS[engine]({ proxy: { server: this.#proxy.url } });
      // WebKit on Windows needs the public roots in place before its first page (ADR-0038).
      browser =
        engine === 'webkit' ? Promise.all([launch, ensurePublicRoots()]).then(([webkit]) => webkit) : launch;
      // A failed launch is not cached, so the next session tries again.
      browser.then(
        (launched) => this.#versions.set(engine, launched.version()),
        () => this.#browsers.delete(engine),
      );
      this.#browsers.set(engine, browser);
    }
    return browser;
  }
}

/**
 * Chromium with its own sandbox, which Playwright leaves off by default: the
 * pages are strangers', and the sandbox is what stands between a flaw in the
 * engine and this machine (ADR-0039). A container that cannot give Chromium a
 * sandbox turns it off with ASV_CHROMIUM_SANDBOX=0.
 */
export async function launchChromium(options: LaunchOptions): Promise<Browser> {
  try {
    return await chromium.launch({ ...options, chromiumSandbox: process.env.ASV_CHROMIUM_SANDBOX !== '0' });
  } catch (error) {
    if (!/no usable sandbox/i.test(errorMessage(error))) throw error;
    throw new Error(
      'Chromium cannot start its sandbox on this system: allow it unprivileged user namespaces (README.md, Get started, On Linux), or, inside a container only, set ASV_CHROMIUM_SANDBOX=0',
      { cause: error },
    );
  }
}

/** A port no one listens on now, for the lab browser's debugging endpoint. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => {
        resolve(port);
      });
    });
  });
}
