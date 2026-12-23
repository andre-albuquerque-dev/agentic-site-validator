/**
 * What the safe interactions of captures I and R open (dom.dynamic-content,
 * dom.search): before the first control, the shown interactive elements are
 * marked; after each control opens something, and after the term is typed,
 * the elements that showed for the first time are read with their locators,
 * before the interactions close them again. Nothing is clicked or typed here:
 * interact.ts acts, this only reads.
 *
 * Reading costs about 20 to 80 ms a state, within one budget of reading time
 * for the whole capture, so a page with large menus never slows it down.
 */
import type { Locator, Page } from 'playwright';
import { measure, pristine } from '../browser/natives.ts';
import { CAPTURE_LIMITS, type Capture } from '../schemas/capture.ts';
import {
  DOM_HELPERS,
  forget,
  INTERACTIVE_SELECTOR,
  markShown,
  readSearchState,
  SEARCH_HELPERS,
} from './in-page-dom.ts';
import { runProbeWith } from './in-page-layout.ts';
import { SEARCH_FIELDS } from './interact.ts';
import { testInventory } from './testability.ts';

type Opened = NonNullable<Capture['opened']>;

/** The global key of the elements seen so far. */
const SEEN = 'asv.seen';
/** The reading time of all the states of one capture, the interactions' own time aside. */
export const OPENED_BUDGET_MS = 2_000;

export class OpenedReader {
  readonly #page: Page;
  readonly #now: () => number;
  readonly #states: Opened['states'] = [];
  readonly #caps = new Set<string>();
  #search: Opened['search'];
  /** Reading time spent so far. */
  #spent = 0;
  #ready = false;

  constructor(page: Page, now: () => number = Date.now) {
    this.#page = page;
    this.#now = now;
  }

  /** Marks what shows before any control is used. */
  async start(): Promise<void> {
    this.#ready = await runProbeWith(this.#page, DOM_HELPERS, markShown, {
      interactive: INTERACTIVE_SELECTOR,
      key: SEEN,
    })
      .then(() => true)
      .catch(() => false);
  }

  /** After a control opened something: the elements that showed. */
  async afterControl(control: Locator): Promise<void> {
    const label = await control
      .evaluate(
        pristine((el: Element) =>
          (el.getAttribute('aria-label') ?? el.textContent).replace(/\s+/g, ' ').trim(),
        ),
      )
      .catch(() => '');
    await this.#read(`The control "${label.slice(0, 80) || 'without a name'}"`);
  }

  /** After the term is typed: the suggestions that showed, and what the field tells about them. */
  async afterSearch(term: string): Promise<void> {
    const appeared = await this.#read(`Searching "${term}"`);
    const state = await runProbeWith(this.#page, SEARCH_HELPERS, readSearchState, {
      fields: SEARCH_FIELDS,
      textMax: CAPTURE_LIMITS.text,
    }).catch(() => null);
    if (state) this.#search = { ...state, appeared };
  }

  /** What was read, with the caps reached; removes the marks from the page. */
  async end(): Promise<{ opened?: Opened; capsReached: string[] }> {
    await measure(this.#page, forget, SEEN).catch(() => undefined);
    if (!this.#ready) return { capsReached: [...this.#caps] };
    const search = this.#search ? { search: this.#search } : {};
    return { opened: { states: this.#states, ...search }, capsReached: [...this.#caps] };
  }

  /** Whether one more state may be read; notes which cap says no. */
  #hasRoom(): boolean {
    if (!this.#ready) return false;
    const late = this.#spent >= OPENED_BUDGET_MS;
    const full = this.#states.length >= CAPTURE_LIMITS.openedStates;
    if (late || full) this.#caps.add(late ? 'opened: time' : 'opened: states');
    return !late && !full;
  }

  /** Reads the elements not seen before as one state; returns how many showed. */
  async #read(label: string): Promise<number> {
    if (!this.#hasRoom()) return 0;
    const started = this.#now();
    try {
      const { inventory, elements, checked, timedOut } = await testInventory(this.#page, {
        deadline: started + OPENED_BUDGET_MS - this.#spent,
        now: this.#now,
        seen: SEEN,
        max: CAPTURE_LIMITS.openedElements,
      });
      if (timedOut) this.#caps.add('opened: time');
      if (inventory.total > CAPTURE_LIMITS.openedElements) this.#caps.add('opened: elements');
      if (elements.length > 0 && checked === 0) this.#caps.add('opened: read');
      // A state has no list of its own: an element keeps its item's text, not the index of its list.
      const own = elements.map((el) => {
        const copy = { ...el };
        delete copy.group;
        return copy;
      });
      if (own.length > 0 && checked > 0)
        this.#states.push({ label: label.slice(0, CAPTURE_LIMITS.text), elements: own });
      return inventory.total;
    } catch {
      this.#caps.add('opened: read');
      return 0;
    } finally {
      this.#spent += this.#now() - started;
    }
  }
}
