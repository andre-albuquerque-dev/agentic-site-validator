/**
 * The evidence board (ADR-0008): run-scoped, append-only observations that any
 * agent can publish and read, to correlate evidence across areas. Agents never
 * use it to give each other orders. Observations go through the bus, so they
 * are redacted and logged like every other message.
 */
import { iso, systemClock, type Clock } from '../clock.ts';
import type { EventBus } from '../bus/event-bus.ts';
import type { AgentId, Observation } from '../schemas/contract.ts';

export class EvidenceBoard {
  readonly #bus: EventBus;
  readonly #clock: Clock;
  readonly #observations: Observation[] = [];

  constructor(bus: EventBus, clock: Clock = systemClock) {
    this.#bus = bus;
    this.#clock = clock;
  }

  /** Publishes a typed fact, such as `network.request.failed`. Returns the stored, redacted observation. */
  publish(source: AgentId, type: string, data: unknown): Observation {
    const observation: Observation = {
      id: `obs-${String(this.#observations.length + 1)}`,
      type,
      source,
      data,
      at: iso(this.#clock.now()),
    };
    const event = this.#bus.publish('board.observation', source, { observation });
    const stored = (event.payload as { observation: Observation }).observation;
    this.#observations.push(stored);
    return stored;
  }

  /**
   * Reads observations: all of them, those of one type, or those under a type
   * prefix ending in a dot, such as `network.`.
   */
  read(type?: string): readonly Observation[] {
    if (type === undefined) return [...this.#observations];
    return this.#observations.filter((o) => (type.endsWith('.') ? o.type.startsWith(type) : o.type === type));
  }
}
