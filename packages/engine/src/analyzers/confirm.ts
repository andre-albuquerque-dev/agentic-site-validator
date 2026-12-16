/**
 * Confirmation by reproduction (agents/shared.md, Evidence and judgment:
 * confidence follows reproduction). When a check finds defects on a capture,
 * the agent does not stop at one load: it analyzes capture B, the same page
 * loaded again, at the cost of one follow-up of its budget. A finding seen in
 * both loads becomes `confirmed`. One seen once stays `possible` and says that
 * it comes and goes: still a defect, but a weaker claim.
 *
 * Findings match by title, which analyzers build from the evidence itself.
 */
import { unavailableReason, type CaptureOutcome } from '../capture/captures.ts';
import type { CheckReport } from '../orchestrator/agent-runner.ts';
import type { CaptureData } from '../schemas/capture.ts';
import { MAX_MEASUREMENTS, TEXT_LIMITS, type Confidence, type Finding } from '../schemas/contract.ts';

export interface Analysis {
  report: CheckReport;
  findings: Finding[];
}

export interface Reproduction {
  /** Capture B (CaptureReader.reproduction). */
  reproduce: () => Promise<CaptureOutcome>;
  /** Spends one follow-up of the agent's budget (AgentContext.followUp). */
  followUp: (what: string) => boolean;
}

export const REPRODUCED = 'It happened again when the page was loaded a second time.';
export const NOT_REPRODUCED = 'It did not happen when the page was loaded a second time: it comes and goes.';

export async function confirmByReproduction(
  first: Analysis,
  analyze: (capture: CaptureData) => Analysis | Promise<Analysis>,
  { reproduce, followUp }: Reproduction,
): Promise<Analysis> {
  if (first.findings.length === 0) return first;
  if (!followUp(`reload the page to confirm ${first.report.checkId}`)) return first;
  const outcome = await reproduce();
  // Without capture B, or on another device, the first analysis stands as it is.
  if (unavailableReason(outcome) !== undefined || !('capture' in outcome)) return first;
  if (outcome.capture.device !== first.report.device) return first;

  return markReproduction(first, await analyze(outcome.capture));
}

/**
 * The first analysis with what a second load saw: each finding seen again is
 * confirmed, and each says whether it came back.
 */
export function markReproduction(first: Analysis, again: Analysis): Analysis {
  const seenAgain = new Set(again.findings.map((f) => f.title));
  const findings = first.findings.map((finding): Finding => {
    const reproduced = seenAgain.has(finding.title);
    return {
      ...finding,
      confidence: reproduced ? 'confirmed' : finding.confidence,
      description: append(finding.description, reproduced ? REPRODUCED : NOT_REPRODUCED),
    };
  });
  const measurements = [...(first.report.measurements ?? []), ...(again.report.measurements ?? [])];
  return {
    report: {
      ...first.report,
      confidence: overall(findings),
      measurements: measurements.slice(0, MAX_MEASUREMENTS),
    },
    findings,
  };
}

/** The check's confidence: confirmed when every finding reproduced, likely when some did. */
function overall(findings: readonly Finding[]): Confidence {
  const confirmed = findings.filter((f) => f.confidence === 'confirmed').length;
  if (confirmed === findings.length) return 'confirmed';
  return confirmed > 0 ? 'likely' : 'possible';
}

/** Adds a sentence when it fits the description's limit; the finding stays valid either way. */
function append(description: string, sentence: string): string {
  const text = `${description} ${sentence}`;
  return text.length <= TEXT_LIMITS.description ? text : description;
}
