/**
 * The judge's verdict by code (ADR-0033, ADR-0042): the technical grade and the
 * design grade, with what each is made of. The report page puts it in words, in
 * the reader's language; with Claude on, Claude writes the letter
 * (judge/claude-verdict.ts).
 */
import type { AgentResult } from '../schemas/contract.ts';
import { compact } from '../core/compact.ts';
import type { DesignReviewOutcome } from './design-review.ts';
import type { Incident, JudgeVerdict } from '../schemas/report.ts';
import { designGrade, technicalGrade } from './score.ts';

/** The verdict on a run's results, with Claude's design review when the user asked for it; null when no agent ran. */
export function judgeRun(
  agents: readonly AgentResult[],
  incidents: readonly Incident[],
  reviewed?: DesignReviewOutcome,
): JudgeVerdict | null {
  if (agents.length === 0) return null;
  return {
    technical: technicalGrade(agents, incidents),
    design: compact({
      ...designGrade(agents, reviewed?.review),
      reviewNote: reviewed && 'note' in reviewed ? reviewed.note : undefined,
      llm: reviewed?.llm,
    }),
  };
}
