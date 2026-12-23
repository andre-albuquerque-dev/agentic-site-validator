/**
 * How an agent judges a page across devices (ADR-0018), shared by the
 * responsive and visual agents: one capture per device, all read in parallel
 * within the run's politeness; each check analyzed on every device in its
 * scope; and a defect seen on several devices joined into one finding that
 * names them all.
 *
 * Before calling a defect confirmed it is seen again in a fresh live session,
 * one follow-up per device (ADR-0022): a crashed context is never reported as
 * a defect. What a live session adds beyond seeing the defects again, such as
 * the responsive agent's width scan, is the agent's own: a follow.
 */
import type { Analysis } from '../analyzers/confirm.ts';
import { NOT_REPRODUCED, REPRODUCED } from '../analyzers/confirm.ts';
import { DEVICE_IDS, DEVICES, type DeviceId } from '../browser/devices.ts';
import { unavailableReason, type LiveView } from '../capture/captures.ts';
import type { AgentContext, CheckReport } from '../orchestrator/agent-runner.ts';
import { contextShare } from '../orchestrator/plan.ts';
import type { CaptureData } from '../schemas/capture.ts';
import {
  MAX_MEASUREMENTS,
  TEXT_LIMITS,
  type Confidence,
  type Coverage,
  type Finding,
  type ScenarioRef,
} from '../schemas/contract.ts';
import { guarded } from './checks-on-captures.ts';

export interface DeviceCheck {
  checkId: string;
  devices: readonly DeviceId[];
  analyze: (capture: CaptureData) => Analysis;
}

/** One check's analysis on one device. */
export interface Outcome {
  check: DeviceCheck;
  device: DeviceId;
  analysis: Analysis;
}

export type DeviceCapture = CaptureData | { unavailable: string };

/** What a live session adds to one check beyond seeing its defects again: a measurement, and a sentence for its findings. */
export interface Followed {
  checkId: string;
  measurement: { name: string; value: number; unit: string };
  sentence: string;
}

/** What a re-check in a live session saw on a device. */
export interface Recheck {
  device: DeviceId;
  seen: ReadonlySet<string>;
  followed?: Followed;
}

export interface Sweep {
  /** The checks each scenario of the brief runs. */
  plans: Readonly<Record<string, readonly DeviceCheck[]>>;
  /** Scenarios of the brief the agent runs itself, in live sessions: run, not skipped. */
  own?: readonly string[];
  /** The page measured again in a live session, as a capture measures it, on top of the device's capture. */
  remeasure: (view: LiveView, capture: CaptureData) => Promise<CaptureData>;
  /** The device to re-check first, when the agent has a reason, such as the responsive agent's scan. */
  first?: (outcomes: readonly Outcome[]) => DeviceId | undefined;
  /** What the live session adds on a device once its checks ran again. */
  follow?: (view: LiveView, device: DeviceId, again: CaptureData) => Promise<Followed | undefined>;
}

export interface SweepResult {
  findings: Finding[];
  outcomes: Outcome[];
  /** The device captures that could be had. */
  captures: CaptureData[];
  coverage: Coverage;
}

/** A finding by its check and title: the same defect on every device. */
export const keyOf = (checkId: string, title: string) => `${checkId}\n${title}`;

/** Runs the brief's scenarios on every device in their scope, re-checks, and reports each device's result. */
export async function sweepDevices(ctx: AgentContext, sweep: Sweep): Promise<SweepResult> {
  const planned: DeviceCheck[] = [];
  const scenariosRun: string[] = [];
  const scenariosSkipped: ScenarioRef[] = [];
  for (const { id } of ctx.brief.scenarios) {
    const plan = sweep.plans[id];
    if (plan) {
      planned.push(...plan);
      scenariosRun.push(id);
    } else if (sweep.own?.includes(id)) {
      scenariosRun.push(id);
    } else {
      scenariosSkipped.push({ id, reason: `the ${ctx.brief.agentId} agent does not run it yet` });
    }
  }
  const checks = planned.map((check) => ({ ...check, analyze: guarded(ctx, check) }));
  const captures = await deviceCaptures(ctx, new Set(checks.flatMap((c) => c.devices)));
  const outcomes = analyzeAll(checks, captures);
  const rechecks = await recheckDevices(ctx, { outcomes, captures, sweep });
  const findings = report(ctx, outcomes, rechecks);
  const available = [...captures.values()].flatMap((c) => taken(c) ?? []);
  const capsReached = [...new Set(available.flatMap((c) => c.capsReached))];
  return {
    findings,
    outcomes,
    captures: available,
    coverage: { scenariosRun, scenariosSkipped, capsReached },
  };
}

/** Each device's capture, read in parallel: politeness keeps the loads at two at a time. */
async function deviceCaptures(
  ctx: AgentContext,
  devices: ReadonlySet<DeviceId>,
): Promise<Map<DeviceId, DeviceCapture>> {
  const ids = DEVICE_IDS.filter((id) => devices.has(id));
  const outcomes = await Promise.all(ids.map((id) => ctx.captures.device(id)));
  return new Map(
    ids.map((id, i) => {
      const outcome = outcomes[i] ?? { unavailable: 'no capture' };
      const reason = unavailableReason(outcome);
      return [
        id,
        reason === undefined && 'capture' in outcome ? outcome.capture : { unavailable: reason ?? '' },
      ];
    }),
  );
}

function analyzeAll(
  checks: readonly DeviceCheck[],
  captures: ReadonlyMap<DeviceId, DeviceCapture>,
): Outcome[] {
  return checks.flatMap((check) =>
    check.devices.map((device): Outcome => {
      const capture = captures.get(device) ?? { unavailable: 'no capture' };
      const analysis: Analysis =
        'unavailable' in capture
          ? {
              report: { checkId: check.checkId, status: 'inconclusive', reason: capture.unavailable, device },
              findings: [],
            }
          : check.analyze(capture);
      return { check, device, analysis };
    }),
  );
}

/**
 * When only one engine shows a defect, says so: a WebKit-only defect is worth
 * checking on a real iPhone. Only when a device of the other engine, within
 * the widths that show it, was judged and does not: otherwise the width, not
 * the engine, may explain it.
 */
export function engineNote(showing: readonly DeviceId[], judged: readonly DeviceId[]): string | undefined {
  const engines = new Set(showing.map((d) => DEVICES[d].engine));
  const [engine] = engines;
  if (engines.size !== 1 || !engine) return undefined;
  const widths = showing.map((d) => DEVICES[d].viewport.width);
  const [low, high] = [Math.min(...widths), Math.max(...widths)];
  const contrast = judged.some((d) => {
    const { width } = DEVICES[d].viewport;
    return DEVICES[d].engine !== engine && width >= low && width <= high;
  });
  if (!contrast) return undefined;
  return engine === 'webkit'
    ? 'Only WebKit shows it, on the Apple devices: emulation is close to Safari but not identical, so confirm it on a real iPhone or iPad.'
    : 'Only Chromium shows it: WebKit, at the same widths, does not.';
}

/** Each device's defects, by check and title. */
function defectsByDevice(outcomes: readonly Outcome[]): Map<DeviceId, Set<string>> {
  const keysOn = new Map<DeviceId, Set<string>>();
  for (const { check, device, analysis } of outcomes) {
    const keys = keysOn.get(device) ?? new Set<string>();
    for (const f of analysis.findings) keys.add(keyOf(check.checkId, f.title));
    if (keys.size > 0) keysOn.set(device, keys);
  }
  return keysOn;
}

interface Rechecking {
  outcomes: readonly Outcome[];
  captures: ReadonlyMap<DeviceId, DeviceCapture>;
  sweep: Sweep;
}

/**
 * Re-checks devices in live sessions, one follow-up each, until every defect
 * was seen again on some device or the budget runs out: the agent's first
 * device, then the one with the most defects not yet seen again.
 */
async function recheckDevices(
  ctx: AgentContext,
  { outcomes, captures, sweep }: Rechecking,
): Promise<Recheck[]> {
  const keysOn = defectsByDevice(outcomes);
  const pending = new Set([...keysOn.values()].flatMap((keys) => [...keys]));
  const rechecks: Recheck[] = [];
  const first = sweep.first?.(outcomes);
  let device = first && keysOn.has(first) ? first : mostPending(keysOn, pending);
  for (; device; device = mostPending(keysOn, pending)) {
    keysOn.delete(device);
    const capture = taken(captures.get(device));
    if (!capture) continue;
    if (!ctx.followUp(`re-check ${device} in a fresh session`, `live:${device}`)) break;
    const checks = outcomes.filter((o) => o.device === device).map((o) => o.check);
    const recheck = await recheckOn(ctx, { device, capture, checks, sweep });
    // A live session that cannot be had, as when loads stopped: the next would not be had either.
    if (!recheck) break;
    rechecks.push(recheck);
    for (const key of recheck.seen) pending.delete(key);
  }
  return rechecks;
}

export const taken = (capture: DeviceCapture | undefined) =>
  capture && !('unavailable' in capture) ? capture : undefined;

/** The device whose defects are most often not yet seen again; the widest on a tie. */
function mostPending(
  keysOn: ReadonlyMap<DeviceId, ReadonlySet<string>>,
  pending: ReadonlySet<string>,
): DeviceId | undefined {
  let best: { device: DeviceId; count: number } | undefined;
  for (const [device, keys] of keysOn) {
    const count = [...keys].filter((k) => pending.has(k)).length;
    if (count > 0 && (!best || count >= best.count)) best = { device, count };
  }
  return best?.device;
}

interface RecheckJob {
  device: DeviceId;
  capture: CaptureData;
  checks: readonly DeviceCheck[];
  sweep: Sweep;
}

/** One live session on the device: its checks again on a fresh load, then what the agent follows there. */
async function recheckOn(
  ctx: AgentContext,
  { device, capture, checks, sweep }: RecheckJob,
): Promise<Recheck | undefined> {
  const live = await ctx.captures.live(
    device,
    async (view) => {
      const again = await sweep.remeasure(view, { ...capture, id: `live:${device}` });
      const seen = checks.flatMap((c) => c.analyze(again).findings.map((f) => keyOf(c.checkId, f.title)));
      const followed = sweep.follow ? await sweep.follow(view, device, again) : undefined;
      return { seen, followed };
    },
    { signal: ctx.signal, holder: contextShare(ctx.brief.agentId), keep: 'recheck' },
  );
  if ('unavailable' in live) return undefined;
  const { seen, followed } = live.value;
  return { device, seen: new Set(seen), ...(followed ? { followed } : {}) };
}

/** Each defect once, with every device that showed it; numbered per check. */
function mergeFindings(outcomes: readonly Outcome[]): Map<string, Finding> {
  const merged = new Map<string, Finding>();
  for (const { check, device, analysis } of outcomes) {
    for (const f of analysis.findings) {
      const key = keyOf(check.checkId, f.title);
      const known = merged.get(key);
      const id = `${check.checkId}#${String(countOf(merged, check.checkId) + 1)}`;
      if (known) known.devices = [...(known.devices ?? []), device];
      else merged.set(key, { ...f, id, devices: [device] });
    }
  }
  return merged;
}

/**
 * Joins each defect across devices into one finding, with what the re-checks
 * saw and followed, then reports every device's result.
 */
function report(ctx: AgentContext, outcomes: readonly Outcome[], rechecks: readonly Recheck[]): Finding[] {
  const merged = mergeFindings(outcomes);
  const judgedOn = Map.groupBy(
    outcomes.filter((o) => JUDGED.has(o.analysis.report.status)),
    (o) => o.check.checkId,
  );
  for (const [key, finding] of merged) {
    const judged = (judgedOn.get(finding.checkId ?? '') ?? []).map((o) => o.device);
    describe(finding, key, { rechecks, judged });
  }
  const seenAnywhere = new Set(rechecks.flatMap((r) => [...r.seen]));
  for (const outcome of outcomes) {
    const recheck = rechecks.find((r) => r.device === outcome.device);
    ctx.check(deviceReport(outcome, merged, { recheck, seenAnywhere }), [...merged.values()]);
  }
  return [...merged.values()];
}

interface Rechecked {
  /** The device's own re-check, if it had one. */
  recheck: Recheck | undefined;
  /** Every defect some re-check saw again, on any device. */
  seenAnywhere: ReadonlySet<string>;
}

/**
 * A device's result: its findings by their joined IDs, the confidence its
 * re-check supports, and what its live session followed. A device not
 * re-checked whose every defect was seen again on another device is likely:
 * the same defect, not this device's load.
 */
function deviceReport(
  { device, analysis }: Outcome,
  merged: ReadonlyMap<string, Finding>,
  { recheck, seenAnywhere }: Rechecked,
): CheckReport {
  const keys = analysis.findings.map((f) => keyOf(analysis.report.checkId, f.title));
  const followed = recheck?.followed?.checkId === analysis.report.checkId ? recheck.followed : undefined;
  return {
    ...analysis.report,
    measurements: [
      ...(followed ? [{ ...followed.measurement, device, capture: `live:${device}` }] : []),
      ...(analysis.report.measurements ?? []),
    ].slice(0, MAX_MEASUREMENTS),
    findingIds: keys.map((k) => merged.get(k)?.id ?? ''),
    ...confidenceOn(keys, recheck, seenAnywhere),
  };
}

const countOf = (merged: ReadonlyMap<string, Finding>, checkId: string) =>
  [...merged.values()].filter((f) => f.checkId === checkId).length;

/** The statuses where a check judged its device, as opposed to could not. */
const JUDGED = new Set(['passed', 'failed', 'review']);

interface Described {
  rechecks: readonly Recheck[];
  /** The devices where the finding's check judged the page. */
  judged: readonly DeviceId[];
}

/**
 * A finding's confidence follows the re-checks of the devices that showed it,
 * and its text says whether it came back, which engine alone shows it, and
 * what a live session followed. Each sentence is added while it fits.
 */
function describe(finding: Finding, key: string, { rechecks, judged }: Described): void {
  // The agent names devices by their ID: every one is a DeviceId.
  const showing = (finding.devices ?? []) as DeviceId[];
  const tried = rechecks.filter((r) => showing.includes(r.device));
  const followed = tried.find((r) => r.followed?.checkId === finding.checkId)?.followed;
  const sentences = [reproduction(finding, key, tried), engineNote(showing, judged), followed?.sentence];
  for (const sentence of sentences) {
    const text = sentence === undefined ? '' : `${finding.description} ${sentence}`;
    if (text && text.length <= TEXT_LIMITS.description) finding.description = text;
  }
}

/** Confirms the finding when a re-check saw it again, and says whether it came back. */
function reproduction(finding: Finding, key: string, tried: readonly Recheck[]): string | undefined {
  if (tried.length === 0) return undefined;
  if (!tried.some((r) => r.seen.has(key))) return NOT_REPRODUCED;
  finding.confidence = 'confirmed';
  return REPRODUCED;
}

/** A device's confidence, when its defects were re-checked here or elsewhere. */
function confidenceOn(
  keys: readonly string[],
  recheck: Recheck | undefined,
  seenAnywhere: ReadonlySet<string>,
): { confidence?: Confidence } {
  if (keys.length === 0) return {};
  if (recheck) return { confidence: confidenceOf(keys, recheck.seen) };
  return keys.every((k) => seenAnywhere.has(k)) ? { confidence: 'likely' } : {};
}

/** A device's result: confirmed when everything it showed was seen again, likely when some was. */
function confidenceOf(keys: readonly string[], seen: ReadonlySet<string>): Confidence {
  const again = keys.filter((k) => seen.has(k)).length;
  if (again === keys.length) return 'confirmed';
  return again > 0 ? 'likely' : 'possible';
}
