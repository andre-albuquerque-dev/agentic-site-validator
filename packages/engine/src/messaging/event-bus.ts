/**
 * The event bus and the run's event log (ADR-0008). Every message is redacted,
 * validated against the schema of its type, numbered and timestamped before it
 * is logged. The log is the run's history: the live UI and the report's
 * timeline both come from it.
 */
import { iso, systemClock, type Clock } from '../core/clock.ts';
import { Redactor } from '../safety/redaction.ts';
import type { AgentId } from '../schemas/contract.ts';
import { payloadSchema, type BusEvent, type MessageType, type Payload } from '../schemas/messages.ts';

export type Listener = (event: BusEvent) => void;

export interface EventBusOptions {
  clock?: Clock;
  redactor?: Redactor;
  /** Called when a listener throws; listeners never break the run. */
  onListenerError?: (error: unknown) => void;
}

export class EventBus {
  readonly runId: string;
  readonly redactor: Redactor;
  /** The run's time source; everything published on this bus is timestamped with it. */
  readonly clock: Clock;
  readonly #log: BusEvent[] = [];
  readonly #listeners = new Set<Listener>();
  readonly #onListenerError: (error: unknown) => void;

  constructor(runId: string, options: EventBusOptions = {}) {
    this.runId = runId;
    this.clock = options.clock ?? systemClock;
    this.redactor = options.redactor ?? new Redactor();
    this.#onListenerError = options.onListenerError ?? (() => undefined);
  }

  /** Redacts, validates and logs a message, then notifies listeners. Returns the logged event. */
  publish<T extends MessageType>(
    type: T,
    sender: AgentId,
    payload: Payload<T>,
  ): Extract<BusEvent, { type: T }> {
    const redacted = this.redactor.deep(payload);
    const parsed = payloadSchema(type).parse(redacted) as Payload<T>;
    const event = deepFreeze({
      runId: this.runId,
      seq: this.#log.length,
      at: iso(this.clock.now()),
      sender,
      type,
      payload: parsed,
    } as Extract<BusEvent, { type: T }>);
    this.#log.push(event);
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

  /** The event log so far, in order. Events are frozen. */
  get log(): readonly BusEvent[] {
    return this.#log;
  }
}

export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
