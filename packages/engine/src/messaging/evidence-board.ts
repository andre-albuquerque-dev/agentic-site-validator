/**
 * The evidence board (ADR-0008): run-scoped, append-only observations that any
 * agent can publish and read, to correlate evidence across areas. Agents never
 * use it to give each other orders. Observations go through the bus, so they
 * are redacted and logged like every other message.
 */
import { iso } from '../core/clock.ts';
import type { EventBus } from './event-bus.ts';
import type { AgentId, Observation } from '../schemas/contract.ts';

export class EvidenceBoard {
  readonly #bus: EventBus;
  readonly #observations: Observation[] = [];
  /** The same observations by exact type, for the most common read. */
  readonly #byType = new Map<string, Observation[]>();

  constructor(bus: EventBus) {
    this.#bus = bus;
  }

  /** Publishes a typed fact, such as `network.request.failed`. Returns the stored, redacted observation. */
  publish(source: AgentId, type: string, data: unknown): Observation {
    const observation: Observation = {
      id: `obs-${String(this.#observations.length + 1)}`,
      type,
      source,
      data,
      at: iso(this.#bus.clock.now()),
    };
    const event = this.#bus.publish('board.observation', source, { observation });
    const stored = event.payload.observation;
    this.#observations.push(stored);
    const sameType = this.#byType.get(stored.type);
    if (sameType) sameType.push(stored);
    else this.#byType.set(stored.type, [stored]);
    return stored;
  }

  /**
   * Reads observations: all of them, those of one type, or those under a type
   * prefix ending in a dot, such as `network.`.
   */
  read(type?: string): readonly Observation[] {
    if (type === undefined) return [...this.#observations];
    if (type.endsWith('.')) return this.#observations.filter((o) => o.type.startsWith(type));
    return [...(this.#byType.get(type) ?? [])];
  }
}
