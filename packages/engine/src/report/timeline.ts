/**
 * Rebuilds the report's timeline from the event log alone (ADR-0008): one
 * entry per agent, from its brief to its result. Because the report uses this
 * same function, the timeline always matches what the user saw live.
 */
import type { AgentId } from '../schemas/contract.ts';
import type { BusEvent } from '../schemas/messages.ts';
import type { TimelineEntry } from '../schemas/report.ts';

export function timelineFromLog(events: readonly BusEvent[]): TimelineEntry[] {
  const started = new Map<AgentId, string>();
  const entries: TimelineEntry[] = [];
  for (const event of events) {
    if (event.type === 'agent.brief') {
      started.set(event.payload.brief.agentId, event.at);
    } else if (event.type === 'agent.result') {
      const { result } = event.payload;
      const startedAt = started.get(result.agentId);
      if (startedAt === undefined) continue;
      entries.push({
        agentId: result.agentId,
        startedAt,
        endedAt: event.at,
        durationMs: result.durationMs,
        attempts: result.attempts,
        status: result.status,
      });
    }
  }
  return entries;
}
