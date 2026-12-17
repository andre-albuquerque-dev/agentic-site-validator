/**
 * What the report page shows, derived from the report alone, so the page and
 * its HTML export read the same (ADR-0019, results-communication): checks
 * grouped by ISO/IEC 25010:2023 characteristic, failures first, the device
 * matrix, incidents with their root finding, and the skills each agent used.
 */
import {
  CHECKS,
  type CheckDefinition,
  type QualityCharacteristic,
} from '@agentic-site-validator/engine/catalog';
import type {
  CheckResult,
  CheckStatus,
  Finding,
  Incident,
  Report,
  SkillRef,
} from '@agentic-site-validator/engine';
import { DEVICE_ORDER } from './format.ts';

const CATALOG = new Map(CHECKS.map((c) => [c.id, c]));

/** Failed first, then what needs a person, then what could not be decided. */
export const STATUS_ORDER: readonly CheckStatus[] = [
  'failed',
  'review',
  'inconclusive',
  'passed',
  'not-applicable',
];
const RANK = new Map(STATUS_ORDER.map((s, i) => [s, i]));

export interface CheckRow {
  checkId: string;
  title: string;
  /** The standard, benchmark or rule that decides it. */
  oracle: { label: string; url?: string };
  status: CheckStatus;
  /** What was measured or seen, in one line. */
  measured: string;
  devices: { id: string; status: CheckStatus }[];
  confidence?: string;
  characteristic: QualityCharacteristic | 'other';
}

export interface CharacteristicGroup {
  characteristic: QualityCharacteristic | 'other';
  rows: CheckRow[];
  counts: Record<CheckStatus, number>;
}

export function definition(checkId: string): CheckDefinition | undefined {
  return CATALOG.get(checkId);
}

export function oracleOf(def: CheckDefinition | undefined): CheckRow['oracle'] {
  if (!def) return { label: 'Unlisted check' };
  const { oracle } = def;
  if (oracle.kind === 'standard') {
    const { source, clause, url } = oracle.reference;
    return { label: clause ? `${source}, ${clause}` : source, url };
  }
  if (oracle.kind === 'heuristic') {
    const ref = oracle.reference;
    return ref
      ? { label: `Heuristic: ${ref.source}`, ...(ref.url ? { url: ref.url } : {}) }
      : { label: 'Heuristic' };
  }
  return { label: 'Consistency oracle' };
}

export function worst(statuses: readonly CheckStatus[]): CheckStatus {
  return [...statuses].sort((a, b) => (RANK.get(a) ?? 9) - (RANK.get(b) ?? 9))[0] ?? 'not-applicable';
}

export function findingsById(report: Report): Map<string, Finding> {
  return new Map(report.agents.flatMap((a) => a.findings).map((f) => [f.id, f]));
}

/** One row per check, its devices folded in, failures first. */
export function checkRows(report: Report): CheckRow[] {
  const findings = findingsById(report);
  const byCheck = new Map<string, CheckResult[]>();
  for (const result of report.agents.flatMap((a) => a.checks)) {
    byCheck.set(result.checkId, [...(byCheck.get(result.checkId) ?? []), result]);
  }
  const rows = [...byCheck.entries()].map(([checkId, results]) => rowFor(checkId, results, findings));
  return rows.sort(
    (a, b) => (RANK.get(a.status) ?? 9) - (RANK.get(b.status) ?? 9) || a.checkId.localeCompare(b.checkId),
  );
}

function rowFor(checkId: string, results: CheckResult[], findings: Map<string, Finding>): CheckRow {
  const def = CATALOG.get(checkId);
  const status = worst(results.map((r) => r.status));
  const deciding = results.find((r) => r.status === status) ?? results[0];
  const devices = results
    .filter((r): r is CheckResult & { device: string } => r.device !== undefined)
    .map((r) => ({ id: r.device, status: r.status }))
    .sort((a, b) => DEVICE_ORDER.indexOf(a.id) - DEVICE_ORDER.indexOf(b.id));
  return {
    checkId,
    title: def?.verifies ?? checkId,
    oracle: oracleOf(def),
    status,
    measured: deciding ? measuredOf(deciding, findings) : '',
    devices,
    ...(deciding?.confidence ? { confidence: deciding.confidence } : {}),
    characteristic: def?.quality.characteristic ?? 'other',
  };
}

function measuredOf(result: CheckResult, findings: Map<string, Finding>): string {
  if (result.reason?.trim()) return result.reason;
  const titles = result.findingIds.map((id) => findings.get(id)?.title).filter((t) => t !== undefined);
  if (titles.length > 0) return titles.join('; ');
  const m = result.measurements[0];
  return m ? `${m.name}: ${m.value} ${m.unit}` : '';
}

export function byCharacteristic(rows: readonly CheckRow[]): CharacteristicGroup[] {
  const groups = new Map<CharacteristicGroup['characteristic'], CheckRow[]>();
  for (const row of rows) groups.set(row.characteristic, [...(groups.get(row.characteristic) ?? []), row]);
  return [...groups.entries()]
    .map(([characteristic, list]) => ({
      characteristic,
      rows: list,
      counts: countStatuses(list.map((r) => r.status)),
    }))
    .sort((a, b) => b.counts.failed - a.counts.failed || b.counts.review - a.counts.review);
}

export function countStatuses(statuses: readonly CheckStatus[]): Record<CheckStatus, number> {
  const counts: Record<CheckStatus, number> = {
    passed: 0,
    failed: 0,
    review: 0,
    inconclusive: 0,
    'not-applicable': 0,
  };
  for (const s of statuses) counts[s] += 1;
  return counts;
}

export interface DeviceMatrix {
  devices: string[];
  rows: { checkId: string; title: string; cells: (CheckStatus | undefined)[] }[];
}

/** The checks that ran per device, one column per device in the matrix's order (docs/DEVICES.md). */
export function deviceMatrix(rows: readonly CheckRow[]): DeviceMatrix {
  const withDevices = rows.filter((r) => r.devices.length > 1);
  const seen = new Set(withDevices.flatMap((r) => r.devices.map((d) => d.id)));
  const devices = DEVICE_ORDER.filter((d) => seen.has(d));
  return {
    devices,
    rows: withDevices.map((r) => ({
      checkId: r.checkId,
      title: r.title,
      cells: devices.map((d) => r.devices.find((x) => x.id === d)?.status),
    })),
  };
}

export interface IncidentView {
  incident: Incident;
  root: Finding | undefined;
  findings: Finding[];
}

export function incidentViews(report: Report): IncidentView[] {
  const findings = findingsById(report);
  return report.incidents.map((incident) => {
    const list = incident.findingIds.map((id) => findings.get(id)).filter((f) => f !== undefined);
    return { incident, root: list[0], findings: list };
  });
}

export interface SkillUse {
  agentId: string;
  skill: SkillRef;
}

/** Skills as the lead assigned them, from the event log, and drafts with their outcome (ADR-0012). */
export function skillsUsed(report: Report): {
  assigned: SkillUse[];
  drafts: { name: string; agentId: string; accepted: boolean; note: string }[];
} {
  const assigned: SkillUse[] = [];
  const drafts: { name: string; agentId: string; accepted: boolean; note: string }[] = [];
  for (const event of report.events) {
    if (event.type === 'skill.assigned')
      assigned.push({ agentId: event.payload.agentId, skill: event.payload.skill });
    if (event.type === 'skill.drafted') {
      const { draft } = event.payload;
      drafts.push({ name: draft.name, agentId: draft.agentId, accepted: true, note: draft.reason });
    }
    if (event.type === 'skill.rejected') {
      const { name, agentId, problems } = event.payload;
      drafts.push({ name, agentId, accepted: false, note: problems.join('; ') });
    }
  }
  return { assigned, drafts };
}

/**
 * Where a report ID points on the page: an incident or a check is its own
 * anchor, and a finding points to the incident that holds it. An ID with no
 * element on the page gets no link (the report's own dom.fragment-targets check).
 */
export function anchorsOf(report: Report): (id: string) => string | undefined {
  const targets = new Map<string, string>();
  for (const incident of report.incidents) {
    targets.set(incident.id, incident.id);
    for (const findingId of incident.findingIds) targets.set(findingId, incident.id);
  }
  for (const check of report.agents.flatMap((a) => a.checks)) targets.set(check.checkId, check.checkId);
  return (id) => targets.get(id);
}
