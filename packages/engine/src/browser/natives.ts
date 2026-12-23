/**
 * The browser's own built-ins, for the code the tool runs inside a page
 * (ADR-0042). A page may replace them: Prototype.js, MooTools and old
 * polyfills give `Array.prototype.reduce`, `Object.keys` or `Element` another
 * meaning, and a measurement that used them would be wrong without failing.
 *
 * Before any script of the page runs, `keepNatives` keeps a copy of the
 * built-ins a measurement may use. Each measurement then runs with that copy
 * in place, and the page gets its own versions back before any of its scripts
 * runs again. A measurement that has to wait, such as for a scroll to settle,
 * is a generator: it yields how long, and the page's versions are in place
 * while it waits.
 *
 * Playwright reads what a measurement returns with the same built-ins, right
 * after it ends, and what it receives before it starts. So the copy stays in
 * place until the result is read, and arguments travel inside the source.
 */
import type { BrowserContext, Page } from 'playwright';

const KEY = 'asv.natives';

/** Built-ins kept with their own members and their prototype's. */
const OWNERS = [
  'Object',
  'Function',
  'Array',
  'String',
  'Number',
  'RegExp',
  'Map',
  'Set',
  'Promise',
  'Date',
  'Math',
  'JSON',
  'Reflect',
  'EventTarget',
  'Node',
  'CharacterData',
  'Element',
  'HTMLElement',
  'HTMLInputElement',
  'HTMLImageElement',
  'Document',
  'Range',
  'TreeWalker',
  'NodeList',
  'HTMLCollection',
  'DOMTokenList',
  'DOMRectReadOnly',
  'MutationObserver',
  'PerformanceObserver',
  'Performance',
];

/** Globals kept by name, besides the owners themselves. */
const GLOBALS = [
  'Symbol',
  'URL',
  'CSS',
  'NodeFilter',
  'getComputedStyle',
  'matchMedia',
  'parseFloat',
  'parseInt',
  'isNaN',
  'setTimeout',
  'clearTimeout',
  'requestAnimationFrame',
  'scrollTo',
  'scrollBy',
];

interface KeepArgs {
  key: string;
  owners: readonly string[];
  globals: readonly string[];
}

/**
 * Runs `work` with the browser's built-ins in place of the page's. With `held`, they stay until
 * the code that called it ends: a microtask puts the page's back.
 */
type During = <T>(work: () => T, held?: boolean) => T;

/**
 * Runs in every document before its scripts. What it returns runs later, when
 * the page may have replaced anything: it uses only what is taken from the
 * browser here, and loops that need no iterator.
 */
export function keepNatives({ key, owners, globals }: KeepArgs): void {
  interface Kept {
    target: object;
    name: string | symbol;
    was: PropertyDescriptor | undefined;
  }
  const { defineProperty, deleteProperty, getOwnPropertyDescriptor, ownKeys } = Reflect;
  const { is } = Object;
  const afterThis = queueMicrotask;
  const scope = globalThis as unknown as Record<string, object | undefined>;
  const kept: Kept[] = [];
  const keep = (target: object, name: string | symbol) => {
    kept[kept.length] = { target, name, was: getOwnPropertyDescriptor(target, name) };
  };
  const keepAll = (target: object) => {
    for (const name of ownKeys(target)) keep(target, name);
  };
  for (const name of globals) keep(globalThis, name);
  for (const name of owners) {
    const owner = scope[name] as { prototype?: object } | undefined;
    if (!owner) continue;
    keep(globalThis, name);
    keepAll(owner);
    if (owner.prototype) keepAll(owner.prototype);
  }
  // The page's own descriptor counts as changed only when what it does changed: a page that
  // freezes the built-ins leaves them working.
  const same = (a: PropertyDescriptor | undefined, b: PropertyDescriptor | undefined) =>
    a === b || (!!a && !!b && is(a.value, b.value) && a.get === b.get && a.set === b.set);
  const put = (target: object, name: string | symbol, to: PropertyDescriptor | undefined) =>
    to ? defineProperty(target, name, to) : deleteProperty(target, name);
  const total = kept.length;
  const during: During = (work, held) => {
    const changed: Kept[] = [];
    let count = 0;
    for (let i = 0; i < total; i++) {
      const entry = kept[i];
      if (!entry) continue;
      const { target, name, was } = entry;
      const now = getOwnPropertyDescriptor(target, name);
      if (!same(was, now) && put(target, name, was)) changed[count++] = { target, name, was: now };
    }
    const restore = () => {
      for (let i = count - 1; i >= 0; i--) {
        const entry = changed[i];
        if (entry) put(entry.target, entry.name, entry.was);
      }
    };
    if (held) {
      afterThis(restore);
      return work();
    }
    try {
      return work();
    } finally {
      restore();
    }
  };
  defineProperty(globalThis, Symbol.for(key), { value: during });
}

/** Keeps the browser's built-ins in every document the context opens; call it before opening a page. */
export async function keepNativesIn(context: BrowserContext): Promise<void> {
  await context.addInitScript(keepNatives, { key: KEY, owners: OWNERS, globals: GLOBALS });
}

/** What a measurement waits for before its next step: a time in milliseconds, or two frames, so a scroll is painted. */
export type Pause = number | 'painted';

/** A measurement that waits between its steps. */
export type Steps<R> = Generator<Pause, R>;

/** The page's `during`, or a plain call in a page opened without the copy. */
const DURING = `(globalThis[Symbol.for('${KEY}')] ?? ((work) => work()))`;

const ONCE = (source: string) => `(...args) => ${DURING}(() => (${source})(...args), true)`;

/**
 * A generator's driver: an object Playwright awaits as a promise. Resolving it queues the read of
 * the value, so the built-ins put in place right after are there for it, and leave right after.
 */
const STEPS = (source: string) => `(...args) => {
  const during = ${DURING};
  const [timer, frame] = during(() => [setTimeout, requestAnimationFrame]);
  const steps = during(() => (${source})(...args));
  return { then: (resolve, reject) => {
    const advance = () => {
      try {
        const { done, value } = during(() => steps.next());
        if (!done) return value === 'painted' ? frame(() => frame(advance)) : timer(advance, value);
        resolve(value);
        during(() => undefined, true);
      } catch (error) {
        reject(error);
      }
    };
    advance();
  } };
}`;

const isGenerator = (fn: (...args: never[]) => unknown) =>
  Object.prototype.toString.call(fn) === '[object GeneratorFunction]';

/**
 * The function to hand to a handle's or a locator's `evaluate` so that `fn` runs with the browser's
 * own built-ins. Playwright sends a function to the page as its source, so what it gets is the
 * source of `fn` wrapped in the swap. `fn` must be synchronous, or a generator when it has to wait:
 * after an `await` the page's versions would be back.
 */
export function pristine<A extends unknown[], R>(
  fn: (...args: A) => Steps<R> | R,
): (...args: A) => Promise<R> {
  const source = (isGenerator(fn) ? STEPS : ONCE)(String(fn));
  const inPage = (): never => {
    throw new Error('this function runs only inside a page');
  };
  return Object.assign(inPage, { toString: () => source });
}

/** The expression that calls `fn(...args)` in the page, with arguments that JSON can hold. */
export function pageCall<A extends unknown[], R>(fn: (...args: A) => Steps<R> | R, ...args: A): string {
  return `(${String(pristine(fn))})(${args.map((arg) => JSON.stringify(arg)).join(', ')})`;
}

/** Runs `fn(...args)` in the page with the browser's own built-ins; the arguments are what JSON can hold. */
export function measure<A extends unknown[], R>(
  page: Page,
  fn: (...args: A) => Steps<R> | R,
  ...args: A
): Promise<R> {
  return page.evaluate<R>(pageCall(fn, ...args));
}
