/**
 * Reports analyses of the same checks on several devices or presets as one
 * set of findings: a defect two devices show is one finding with both
 * devices, and every finding's ID is unique in the agent's output (the
 * report looks findings up by ID). Each check result cites its findings by
 * their joined IDs.
 */
import type { Analysis } from '../analyzers/confirm.ts';
import type { AgentContext } from '../orchestrator/agent-runner.ts';
import type { Finding } from '../schemas/contract.ts';

const keyOf = (f: Finding) => `${f.checkId ?? ''}\n${f.title}`;

/** A finding seen confirmed anywhere stays confirmed when another device repeats it. */
function join(known: Finding, again: Finding, device: string): void {
  if (!known.devices?.includes(device)) known.devices = [...(known.devices ?? []), device];
  if (again.confidence === 'confirmed') known.confidence = 'confirmed';
}

/** Joins findings across the analyses it reports, which it reports as they come. */
export class FindingJoiner {
  readonly #joined = new Map<string, Finding>();
  readonly #perCheck = new Map<string, number>();

  /** Reports each analysis now, citing its findings by their joined IDs; returns the new findings. */
  report(ctx: Pick<AgentContext, 'check'>, analyses: readonly Analysis[]): Finding[] {
    const added: Finding[] = [];
    for (const { report, findings } of analyses) {
      const ids = new Map<string, string>();
      for (const finding of findings) {
        const known = this.#joined.get(keyOf(finding));
        if (known) join(known, finding, report.device ?? '');
        const kept = known ?? this.#add(finding, report.checkId, report.device);
        if (!known) added.push(kept);
        ids.set(finding.id, kept.id);
      }
      const findingIds = [...new Set((report.findingIds ?? []).map((id) => ids.get(id) ?? id))];
      ctx.check({ ...report, findingIds }, [...this.#joined.values()]);
    }
    return added;
  }

  #add(finding: Finding, checkId: string, device: string | undefined): Finding {
    const n = (this.#perCheck.get(checkId) ?? 0) + 1;
    this.#perCheck.set(checkId, n);
    const kept = { ...finding, id: `${checkId}#${String(n)}`, ...(device ? { devices: [device] } : {}) };
    this.#joined.set(keyOf(finding), kept);
    return kept;
  }
}
