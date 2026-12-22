/**
 * The event bus and the run's event log (ADR-0008). Every message is redacted,
 * validated against the schema of its type, numbered and timestamped before it
 * is logged. The log is the run's history: the live UI and the report's
 * timeline both come from it. It stays bounded: past a limit per sender, steps
 * and observations reach listeners but are no longer logged, and the bus
 * counts them. Steps stay in each agent's result, and observations on the board.
 */
import type { z } from 'zod';
import { iso, systemClock, type Clock } from '../core/clock.ts';
import { clip } from '../core/text.ts';
import { Redactor } from '../safety/redaction.ts';
import type { AgentId } from '../schemas/contract.ts';
import { payloadSchema, type BusEvent, type MessageType, type Payload } from '../schemas/messages.ts';

export type Listener = (event: BusEvent) => void;

/** The messages a sender can publish in bulk. Every other type is always logged. */
const DETAIL_TYPES: ReadonlySet<MessageType> = new Set(['agent.step', 'board.observation']);

/** Steps and observations each sender may add to the log: a busy agent cannot grow the log without bound. */
export const MAX_DETAIL_EVENTS = 500;

export interface EventBusOptions {
  clock?: Clock;
  redactor?: Redactor;
  /** Called when a listener throws; listeners never break the run. */
  onListenerError?: (error: unknown) => void;
  /** Steps and observations each sender may add to the log; injectable for tests. */
  maxDetailEvents?: number;
}

export class EventBus {
  readonly runId: string;
  readonly redactor: Redactor;
  /** The run's time source; everything published on this bus is timestamped with it. */
  readonly clock: Clock;
  readonly #log: BusEvent[] = [];
  readonly #listeners = new Set<Listener>();
  readonly #onListenerError: (error: unknown) => void;
  readonly #maxDetailEvents: number;
  readonly #detailEvents = new Map<AgentId, number>();
  #published = 0;
  #dropped = 0;

  constructor(runId: string, options: EventBusOptions = {}) {
    this.runId = runId;
    this.clock = options.clock ?? systemClock;
    this.redactor = options.redactor ?? new Redactor();
    this.#onListenerError = options.onListenerError ?? (() => undefined);
    this.#maxDetailEvents = options.maxDetailEvents ?? MAX_DETAIL_EVENTS;
  }

  /** Redacts, validates and logs a message, then notifies listeners. Returns the event. */
  publish<T extends MessageType>(
    type: T,
    sender: AgentId,
    payload: Payload<T>,
  ): Extract<BusEvent, { type: T }> {
    const parsed = parseRedacted(payloadSchema(type), this.redactor.deep(payload)) as Payload<T>;
    const event = deepFreeze({
      runId: this.runId,
      seq: this.#published++,
      at: iso(this.clock.now()),
      sender,
      type,
      payload: parsed,
    } as Extract<BusEvent, { type: T }>);
    if (this.#logs(type, sender)) this.#log.push(event);
    else this.#dropped++;
    for (const listener of this.#listeners) {
      try {
        listener(event);
      } catch (error) {
        this.#onListenerError(error);
      }
    }
    return event;
  }

  /** Listens to every new event; returns a function that stops listening. */
  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** The event log so far, in order. Events are frozen; `seq` skips the events left out. */
  get log(): readonly BusEvent[] {
    return this.#log;
  }

  /** Steps and observations published past their sender's limit, so left out of the log. */
  get dropped(): number {
    return this.#dropped;
  }

  #logs(type: MessageType, sender: AgentId): boolean {
    if (!DETAIL_TYPES.has(type)) return true;
    const logged = this.#detailEvents.get(sender) ?? 0;
    if (logged >= this.#maxDetailEvents) return false;
    this.#detailEvents.set(sender, logged + 1);
    return true;
  }
}

/**
 * Validates a redacted message. A mask can be longer than what it hides, so a
 * text cut to its limit may pass it once redacted: it is cut again, instead of
 * a long URL in one title ending the run. Any other problem is an error.
 */
function parseRedacted(schema: z.ZodType, redacted: unknown): unknown {
  const first = schema.safeParse(redacted);
  if (first.success) return first.data;
  const { issues } = first.error;
  const long = issues.flatMap((issue) =>
    issue.code === 'too_big' && issue.origin === 'string' ? [{ path: issue.path, limit: issue.maximum }] : [],
  );
  if (long.length < issues.length) throw first.error;
  for (const { path, limit } of long) {
    const parent = path.slice(0, -1).reduce((at, key) => at[key] as Tree, redacted as Tree);
    const key = path.at(-1) ?? '';
    parent[key] = clip(String(parent[key]), Number(limit));
  }
  return schema.parse(redacted);
}

type Tree = Record<PropertyKey, unknown>;

export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
