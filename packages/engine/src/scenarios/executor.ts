/**
 * The safe action executor (ADR-0009, section 5; ADR-0011): the only way a
 * scenario acts on a page. It can scroll, hover, press Escape, resize, wait,
 * click elements the click classifier accepts, and type a safe term into a
 * field the search classifier accepts. It has no way to press Enter, submit a
 * form or type anything else. Every action is recorded, refused ones with the
 * reason, and the network and navigation guards of the session are on before
 * the first action.
 */
import type { ElementHandle, Locator } from 'playwright';
import { pristine } from '../browser/natives.ts';
import type { BrowserSession } from '../browser/session.ts';
import { errorMessage } from '../core/errors.ts';
import { classifyClick } from './click-classifier.ts';
import { readElementFacts, readFieldFacts } from './page-facts.ts';
import { classifySearchField, isSafeTerm } from './search-classifier.ts';

export interface ActionRecord {
  action: 'scroll' | 'hover' | 'escape' | 'resize' | 'wait' | 'click' | 'type';
  outcome: 'done' | 'refused' | 'failed';
  /** What the action was about: an element's name, a term, a size. */
  detail?: string;
  /** Why it was refused or failed, or how the element was classified. */
  reason?: string;
}

/** Search terms typed so far in the run, shared by every executor of the run (ADR-0011: four). */
export interface TermCounter {
  used: number;
}

export interface ExecutorOptions {
  /** Interactions per scenario (ADR-0009, section 8). */
  maxInteractions?: number;
  /** Milliseconds per typed character, a human pace (ADR-0011). */
  typingDelayMs?: number;
  /** How long an element may take to appear or accept an action. */
  actionTimeoutMs?: number;
  runTerms?: TermCounter;
  /** Search terms typed on this page load, shared by every executor of the load (ADR-0011: two). */
  loadTerms?: TermCounter;
}

export const MAX_INTERACTIONS = 20;
export const TERMS_PER_LOAD = 2;
export const TERMS_PER_RUN = 4;
/**
 * How long the executor waits after the last keystroke, and after the last
 * request the typing caused, before it clears the field. Many searches wait
 * for a pause in typing before they ask; one that has asked for nothing a
 * second later is past the one-second limit for staying in the flow (NN/g,
 * Response Times), so it is treated as a search that answers on submission.
 */
export const SEARCH_PAUSE_MS = 1_000;

export class SafeActionExecutor {
  readonly #session: BrowserSession;
  readonly #max: number;
  readonly #delay: number;
  readonly #timeout: number;
  readonly #runTerms: TermCounter;
  readonly #loadTerms: TermCounter;
  readonly #actions: ActionRecord[] = [];
  #interactions = 0;

  constructor(session: BrowserSession, options: ExecutorOptions = {}) {
    this.#session = session;
    this.#max = options.maxInteractions ?? MAX_INTERACTIONS;
    this.#delay = options.typingDelayMs ?? 100;
    this.#timeout = options.actionTimeoutMs ?? 5_000;
    this.#runTerms = options.runTerms ?? { used: 0 };
    this.#loadTerms = options.loadTerms ?? { used: 0 };
  }

  /** Whether the scenario has used all its interactions. */
  get exhausted(): boolean {
    return this.#interactions >= this.#max;
  }

  /** Every action asked for, in order. */
  get actions(): readonly ActionRecord[] {
    return this.#actions;
  }

  scroll(deltaY: number): Promise<ActionRecord> {
    return this.#act({ action: 'scroll', detail: `${String(deltaY)} px` }, () =>
      this.#session.page.mouse.wheel(0, deltaY),
    );
  }

  hover(target: Locator): Promise<ActionRecord> {
    return this.#act({ action: 'hover' }, () => target.hover({ timeout: this.#timeout }));
  }

  pressEscape(): Promise<ActionRecord> {
    return this.#act({ action: 'escape' }, () => this.#session.page.keyboard.press('Escape'));
  }

  resize(width: number, height: number): Promise<ActionRecord> {
    const detail = `${String(width)}×${String(height)}`;
    return this.#act({ action: 'resize', detail }, () =>
      this.#session.page.setViewportSize({ width, height }),
    );
  }

  /** Waiting is not an interaction, so it never counts against the cap. */
  async wait(ms: number): Promise<ActionRecord> {
    await this.#session.page.waitForTimeout(ms);
    return this.#record({ action: 'wait', outcome: 'done', detail: `${String(ms)} ms` });
  }

  /** Clicks the element only when the click classifier accepts it, read right before the click. */
  click(target: Locator): Promise<ActionRecord> {
    return this.#withElement('click', target, async (handle) => {
      const facts = await handle.evaluate(pristine(readElementFacts));
      const decision = classifyClick(facts);
      if (!decision.allow) return { outcome: 'refused', detail: facts.name, reason: decision.reason };
      await handle.click({ timeout: this.#timeout });
      return { outcome: 'done', detail: facts.name, reason: decision.control };
    });
  }

  /**
   * Types one safe term into a field the search classifier accepts, at a human
   * pace, with the documented search endpoints allowed, then presses Escape and
   * clears the field. Never presses Enter. `whileTyped` reads the page while
   * the term is in the field, after the search answered or paused.
   */
  typeSearch(target: Locator, term: string, whileTyped?: () => Promise<void>): Promise<ActionRecord> {
    const limit = this.#termLimit(term);
    if (limit)
      return Promise.resolve(
        this.#record({ action: 'type', outcome: 'refused', detail: term, reason: limit }),
      );
    return this.#withElement('type', target, async (handle) => {
      const decision = classifySearchField(await handle.evaluate(pristine(readFieldFacts)));
      if (!decision.search) return { outcome: 'refused', detail: term, reason: decision.reason };
      this.#loadTerms.used++;
      this.#runTerms.used++;
      await this.#session.whileSearching(async () => {
        const { keyboard } = this.#session.page;
        await handle.focus();
        await keyboard.type(term, { delay: this.#delay });
        await this.#session.quiet(SEARCH_PAUSE_MS, 3_000, { fromNow: true });
        try {
          await whileTyped?.();
        } finally {
          // The field is left as found even when the reading failed.
          await keyboard.press('Escape');
          await handle.fill('');
        }
      });
      return { outcome: 'done', detail: term, reason: decision.signals.join(', ') };
    });
  }

  #termLimit(term: string): string | undefined {
    if (!isSafeTerm(term)) return 'not a single lower-case word of 3 to 20 letters';
    if (this.#loadTerms.used >= TERMS_PER_LOAD)
      return `already typed ${String(TERMS_PER_LOAD)} terms on this page load`;
    if (this.#runTerms.used >= TERMS_PER_RUN)
      return `already typed ${String(TERMS_PER_RUN)} terms in this run`;
    return undefined;
  }

  async #withElement(
    action: 'click' | 'type',
    target: Locator,
    use: (handle: ElementHandle) => Promise<Omit<ActionRecord, 'action'>>,
  ): Promise<ActionRecord> {
    if (this.#interactions >= this.#max) return this.#capReached(action);
    this.#interactions++;
    await this.#session.endInitialLoad();
    try {
      const handle = await target.elementHandle({ timeout: this.#timeout });
      try {
        return this.#record({ action, ...(await use(handle)) });
      } finally {
        await handle.dispose();
      }
    } catch (error) {
      return this.#record({ action, outcome: 'failed', reason: errorMessage(error) });
    }
  }

  async #act(
    record: Pick<ActionRecord, 'action' | 'detail'>,
    run: () => Promise<unknown>,
  ): Promise<ActionRecord> {
    if (this.#interactions >= this.#max) return this.#capReached(record.action);
    this.#interactions++;
    await this.#session.endInitialLoad();
    try {
      await run();
      return this.#record({ ...record, outcome: 'done' });
    } catch (error) {
      return this.#record({ ...record, outcome: 'failed', reason: errorMessage(error) });
    }
  }

  #capReached(action: ActionRecord['action']): ActionRecord {
    return this.#record({
      action,
      outcome: 'refused',
      reason: `the scenario reached ${String(this.#max)} interactions`,
    });
  }

  #record(record: ActionRecord): ActionRecord {
    this.#actions.push(record);
    return record;
  }
}
