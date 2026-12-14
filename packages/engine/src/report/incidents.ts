/**
 * Consolidation (ADR-0008): findings that share evidence (the same request,
 * selector or console entry) become one incident, so the judge does not count
 * one root cause twice. Every finding belongs to exactly one incident.
 */
import type { AgentId, Evidence, Finding, Severity } from '../schemas/contract.ts';
import type { Incident } from '../schemas/report.ts';

const SEVERITY_ORDER: readonly Severity[] = ['critical', 'major', 'minor', 'info'];

/** The key two findings must share to describe the same thing, or undefined if the evidence is not shareable. */
export function evidenceKey(evidence: Evidence): string | undefined {
  switch (evidence.kind) {
    case 'request':
      return `request:${evidence.method.toUpperCase()} ${evidence.url}`;
    case 'selector':
      return `selector:${evidence.selector}`;
    case 'console':
      return `console:${evidence.level} ${evidence.text}`;
    case 'screenshot':
    case 'note':
      return undefined;
  }
}

export function consolidate(findings: readonly Finding[]): Incident[] {
  // Union-find over finding indexes, joined through shared evidence keys.
  const parent = findings.map((_, i) => i);
  const root = (i: number): number => {
    let r = i;
    for (let up = parent[r] ?? r; up !== r; up = parent[r] ?? r) {
      // Path halving: each step points the node at its grandparent, so later lookups stay short.
      const grand = parent[up] ?? up;
      parent[r] = grand;
      r = grand;
    }
    return r;
  };
  const owner = new Map<string, number>();
  const keysOf = findings.map((f) => [
    ...new Set(f.evidence.map(evidenceKey).filter((k) => k !== undefined)),
  ]);
  keysOf.forEach((keys, i) => {
    for (const key of keys) {
      const first = owner.get(key);
      if (first === undefined) owner.set(key, i);
      else parent[root(i)] = root(first);
    }
  });

  const groups = new Map<number, number[]>();
  findings.forEach((_, i) => {
    const r = root(i);
    const members = groups.get(r);
    if (members) members.push(i);
    else groups.set(r, [i]);
  });

  return [...groups.values()].map((members, n) => {
    const keyCounts = new Map<string, number>();
    for (const i of members)
      for (const key of keysOf[i] ?? []) keyCounts.set(key, (keyCounts.get(key) ?? 0) + 1);
    const memberFindings = members.map((i) => findings[i]).filter((f) => f !== undefined);
    return {
      id: `incident-${String(n + 1)}`,
      severity: SEVERITY_ORDER.find((s) => memberFindings.some((f) => f.severity === s)) ?? 'info',
      findingIds: memberFindings.map((f) => f.id),
      agents: [...new Set<AgentId>(memberFindings.map((f) => f.agentId))],
      sharedEvidence: [...keyCounts].filter(([, count]) => count > 1).map(([key]) => key),
    };
  });
}
