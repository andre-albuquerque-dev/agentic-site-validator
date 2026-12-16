/**
 * The responsive agent (agents/responsive.md): runs the scenarios of its
 * brief over one capture per device (ADR-0018), all eight read in parallel
 * within the run's politeness, and joins what each device shows. A defect on
 * several devices is one finding that names them all.
 *
 * Before calling a defect confirmed it re-checks a device in a fresh live
 * session, at the cost of one follow-up each (ADR-0022): a crashed context is
 * never reported as a defect. When an overflow shows on some devices and not
 * on others, the same session scans the widths between the failing device
 * and the nearest passing one, halving the interval, and reports where it
 * starts (responsive-audit, Width scan).
 */
import type { Analysis } from '../analyzers/confirm.ts';
import { NOT_REPRODUCED, REPRODUCED } from '../analyzers/confirm.ts';
import {
  analyzeLegibleText,
  analyzeOverflow,
  analyzeStickyCoverage,
  analyzeTouchTargets,
  analyzeViewportMeta,
  analyzeZoom,
  overflowPx,
  smallTargets,
  zoomBlockers,
} from '../analyzers/responsive.ts';
import { DEVICE_IDS, DEVICES, type DeviceId } from '../browser/devices.ts';
import { unavailableReason, type LiveView } from '../capture/captures.ts';
import type { AgentContext, CheckReport, SpecialistAgent } from '../orchestrator/agent-runner.ts';
import { contextShare } from '../orchestrator/plan.ts';
import type { CaptureData } from '../schemas/capture.ts';
import {
  MAX_MEASUREMENTS,
  TEXT_LIMITS,
  type AgentOutput,
  type Confidence,
  type Finding,
  type ScenarioRef,
} from '../schemas/contract.ts';

/** The devices with touch: the phones and the tablet, where the viewport meta tag and touch targets apply. */
const TOUCH = DEVICE_IDS.filter((id) => DEVICES[id].hasTouch);
const OVERFLOW = 'responsive.no-horizontal-scroll';

/** The width scan stops after six halvings, or when the interval is under 10 px (responsive-audit). */
export const MAX_SCAN_STEPS = 6;
export const SCAN_RESOLUTION_PX = 10;

interface DeviceCheck {
  checkId: string;
  devices: readonly DeviceId[];
  analyze: (capture: CaptureData) => Analysis;
}

const PLANS: Readonly<Record<string, readonly DeviceCheck[]>> = {
  'responsive.core': [
    { checkId: OVERFLOW, devices: DEVICE_IDS, analyze: analyzeOverflow },
    { checkId: 'responsive.viewport-meta', devices: TOUCH, analyze: analyzeViewportMeta },
    { checkId: 'responsive.zoom-allowed', devices: TOUCH, analyze: analyzeZoom },
    { checkId: 'responsive.touch-targets', devices: TOUCH, analyze: analyzeTouchTargets },
    { checkId: 'responsive.legible-text', devices: TOUCH, analyze: analyzeLegibleText },
  ],
  'responsive.sticky-coverage': [
    { checkId: 'responsive.sticky-coverage', devices: TOUCH, analyze: analyzeStickyCoverage },
  ],
};

/** One check's analysis on one device. */
export interface Outcome {
  check: DeviceCheck;
  device: DeviceId;
  analysis: Analysis;
}

/** A finding by its check and title: the same defect on every device. */
const keyOf = (checkId: string, title: string) => `${checkId}\n${title}`;

/** What a re-check in a live session saw on a device. */
interface Recheck {
  device: DeviceId;
  seen: ReadonlySet<string>;
  /** The width next to the boundary where the overflow still shows, when the session scanned. */
  firstFailingWidth?: number;
}

interface Scan {
  device: DeviceId;
  /** The device's width, where the overflow shows, and the nearest width where it does not. */
  fails: number;
  passes: number;
}

export const responsiveAgent: SpecialistAgent = {
  id: 'responsive',
  async run(ctx: AgentContext): Promise<AgentOutput> {
    const checks: DeviceCheck[] = [];
    const scenariosRun: string[] = [];
    const scenariosSkipped: ScenarioRef[] = [];
    for (const { id } of ctx.brief.scenarios) {
      const plan = PLANS[id];
      if (plan) {
        checks.push(...plan);
        scenariosRun.push(id);
      } else {
        scenariosSkipped.push({ id, reason: 'the responsive agent does not run it yet' });
      }
    }
    const captures = await deviceCaptures(ctx, new Set(checks.flatMap((c) => c.devices)));
    const outcomes = analyzeAll(checks, captures);
    const rechecks = await recheckDevices(ctx, outcomes, captures);
    const findings = report(ctx, outcomes, rechecks);
    const available = [...captures.values()].flatMap((c) => taken(c) ?? []);
    return {
      status: findings.length > 0 ? 'issues' : 'passed',
      findings,
      metrics: metricsOf(available, outcomes),
      coverage: {
        scenariosRun,
        scenariosSkipped,
        capsReached: [...new Set(available.flatMap((c) => c.capsReached))],
      },
    };
  },
};

/** Each device's capture, read in parallel: politeness keeps the loads at two at a time. */
async function deviceCaptures(
  ctx: AgentContext,
  devices: ReadonlySet<DeviceId>,
): Promise<Map<DeviceId, CaptureData | { unavailable: string }>> {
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
  captures: ReadonlyMap<DeviceId, CaptureData | { unavailable: string }>,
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

interface Judged {
  device: DeviceId;
  width: number;
  fails: boolean;
}

/**
 * Where an overflow starts: for each engine, the first pair of its devices,
 * by width, where one shows it and the next does not; the narrowest of those
 * intervals. The live session runs on the failing device's engine, so the
 * passing width must be one that engine passes. None when no engine has both.
 */
export function scanOf(outcomes: readonly Outcome[]): Scan | undefined {
  const judged = outcomes
    .filter((o) => o.check.checkId === OVERFLOW)
    .filter((o) => o.analysis.report.status === 'failed' || o.analysis.report.status === 'passed')
    .map((o): Judged => ({
      device: o.device,
      width: DEVICES[o.device].viewport.width,
      fails: o.analysis.report.status === 'failed',
    }));
  const engines = new Set(judged.map((j) => DEVICES[j.device].engine));
  const scans = [...engines].flatMap(
    (engine) => boundaryOf(judged.filter((j) => DEVICES[j.device].engine === engine)) ?? [],
  );
  return scans.sort((a, b) => Math.abs(a.fails - a.passes) - Math.abs(b.fails - b.passes))[0];
}

/** The first pair of devices, by width, where one fails and the next passes. */
function boundaryOf(line: readonly Judged[]): Scan | undefined {
  const sorted = [...line].sort((a, b) => a.width - b.width);
  for (let i = 1; i < sorted.length; i++) {
    const [a, b] = [sorted[i - 1], sorted[i]];
    if (!a || !b || a.fails === b.fails) continue;
    const [failing, passing] = a.fails ? [a, b] : [b, a];
    return { device: failing.device, fails: failing.width, passes: passing.width };
  }
  return undefined;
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

/**
 * Re-checks devices in live sessions, one follow-up each, until every defect
 * was seen again on some device or the budget runs out: the scan's device
 * first, then the one with the most defects not yet re-checked.
 */
async function recheckDevices(
  ctx: AgentContext,
  outcomes: readonly Outcome[],
  captures: ReadonlyMap<DeviceId, CaptureData | { unavailable: string }>,
): Promise<Recheck[]> {
  const scan = scanOf(outcomes);
  const keysOn = defectsByDevice(outcomes);
  const pending = new Set([...keysOn.values()].flatMap((keys) => [...keys]));
  const rechecks: Recheck[] = [];
  const scanOn = (device: DeviceId) => (scan?.device === device ? scan : undefined);
  let device = scan?.device ?? mostPending(keysOn, pending);
  for (; device; device = mostPending(keysOn, pending)) {
    keysOn.delete(device);
    const capture = taken(captures.get(device));
    if (!capture) continue;
    if (!ctx.followUp(`re-check ${device} in a fresh session`, `live:${device}`)) break;
    const checks = outcomes.filter((o) => o.device === device).map((o) => o.check);
    const recheck = await recheckOn(ctx, { device, capture, checks, scan: scanOn(device) });
    // A live session that cannot be had, as when loads stopped: the next would not be had either.
    if (!recheck) break;
    rechecks.push(recheck);
    for (const key of recheck.seen) pending.delete(key);
  }
  return rechecks;
}

const taken = (capture: CaptureData | { unavailable: string } | undefined) =>
  capture && !('unavailable' in capture) ? capture : undefined;

/** The device whose defects are most often not yet re-checked; the widest on a tie. */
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
  scan: Scan | undefined;
}

/** One live session on the device: its checks again on a fresh load, then the width scan if it is the scan's device. */
async function recheckOn(
  ctx: AgentContext,
  { device, capture, checks, scan }: RecheckJob,
): Promise<Recheck | undefined> {
  const live = await ctx.captures.live(
    device,
    async (view) => {
      const layout = await view.layout({ sweep: DEVICES[device].hasTouch });
      const again: CaptureData = { ...capture, id: `live:${device}`, layout };
      const seen = checks.flatMap((c) => c.analyze(again).findings.map((f) => keyOf(c.checkId, f.title)));
      const failsAt = scan && overflowPx(layout) > 0 ? await scanWidths(view, scan) : undefined;
      return { seen, failsAt };
    },
    { signal: ctx.signal, holder: contextShare('responsive') },
  );
  if ('unavailable' in live) return undefined;
  const { seen, failsAt } = live.value;
  return { device, seen: new Set(seen), ...(failsAt === undefined ? {} : { firstFailingWidth: failsAt }) };
}

/**
 * Halves the interval between a failing and a passing width, resizing the
 * page through the executor: the width next to the boundary where the
 * overflow still shows.
 */
export async function scanWidths(
  view: LiveView,
  { fails, passes }: Pick<Scan, 'fails' | 'passes'>,
): Promise<number> {
  let [fail, pass] = [fails, passes];
  for (let step = 0; step < MAX_SCAN_STEPS && Math.abs(pass - fail) >= SCAN_RESOLUTION_PX; step++) {
    const middle = Math.round((fail + pass) / 2);
    await view.executor.resize(middle, view.device.viewport.height);
    if (overflowPx(await view.layout()) > 0) fail = middle;
    else pass = middle;
  }
  return fail;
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
 * saw and where the overflow starts, then reports every device's result.
 */
function report(ctx: AgentContext, outcomes: readonly Outcome[], rechecks: readonly Recheck[]): Finding[] {
  const merged = mergeFindings(outcomes);
  const scanned = rechecks.find((r) => r.firstFailingWidth !== undefined);
  const judgedOn = Map.groupBy(
    outcomes.filter((o) => JUDGED.has(o.analysis.report.status)),
    (o) => o.check.checkId,
  );
  for (const [key, finding] of merged) {
    const judged = (judgedOn.get(finding.checkId ?? '') ?? []).map((o) => o.device);
    describe(finding, key, { rechecks, scanned, judged });
  }
  const seenAnywhere = new Set(rechecks.flatMap((r) => [...r.seen]));
  for (const outcome of outcomes) {
    const recheck = rechecks.find((r) => r.device === outcome.device);
    ctx.check(deviceReport(outcome, merged, { recheck, seenAnywhere, scanned }));
  }
  return [...merged.values()];
}

interface Rechecked {
  /** The device's own re-check, if it had one. */
  recheck: Recheck | undefined;
  /** Every defect some re-check saw again, on any device. */
  seenAnywhere: ReadonlySet<string>;
  /** The re-check that scanned the widths, if any. */
  scanned: Recheck | undefined;
}

/**
 * A device's result: its findings by their joined IDs, the confidence its
 * re-check supports, and the scanned width. A device not re-checked whose
 * every defect was seen again on another device is likely: the same defect,
 * not this device's load.
 */
function deviceReport(
  { device, analysis }: Outcome,
  merged: ReadonlyMap<string, Finding>,
  { recheck, seenAnywhere, scanned }: Rechecked,
): CheckReport {
  const keys = analysis.findings.map((f) => keyOf(analysis.report.checkId, f.title));
  const scannedHere = scanned?.device === device && analysis.report.checkId === OVERFLOW;
  const width = { name: 'first failing width', value: scanned?.firstFailingWidth ?? 0, unit: 'px', device };
  return {
    ...analysis.report,
    measurements: [
      ...(scannedHere ? [{ ...width, capture: `live:${device}` }] : []),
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
  scanned: Recheck | undefined;
  /** The devices where the finding's check judged the page. */
  judged: readonly DeviceId[];
}

/**
 * A finding's confidence follows the re-checks of the devices that showed it,
 * and its text says whether it came back, which engine alone shows it, and
 * where it starts. Each sentence is added while it fits.
 */
function describe(finding: Finding, key: string, { rechecks, scanned, judged }: Described): void {
  // The agent names devices by their ID: every one is a DeviceId.
  const showing = (finding.devices ?? []) as DeviceId[];
  const tried = rechecks.filter((r) => showing.includes(r.device));
  if (tried.some((r) => r.seen.has(key))) finding.confidence = 'confirmed';
  const sentences = [
    tried.length === 0 ? undefined : finding.confidence === 'confirmed' ? REPRODUCED : NOT_REPRODUCED,
    engineNote(showing, judged),
    whereItStarts(finding, scanned),
  ];
  for (const sentence of sentences) {
    const text = sentence === undefined ? '' : `${finding.description} ${sentence}`;
    if (text && text.length <= TEXT_LIMITS.description) finding.description = text;
  }
}

/** Where the overflow the scan followed starts; another overflow may start elsewhere. */
function whereItStarts(finding: Finding, scanned: Recheck | undefined): string | undefined {
  const width = scanned?.firstFailingWidth;
  if (!scanned || width === undefined) return undefined;
  if (finding.checkId !== OVERFLOW || !finding.devices?.includes(scanned.device)) return undefined;
  const narrower = DEVICES[scanned.device].viewport.width <= width;
  return `It starts at ${String(width)} px wide and ${narrower ? 'narrower' : 'wider'}.`;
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

/** The run's totals across devices, for the judge and the report. */
function metricsOf(captures: readonly CaptureData[], outcomes: readonly Outcome[]): Record<string, number> {
  const touch = captures.filter((c) => TOUCH.includes(c.device as DeviceId));
  const reviewed = (checkId: string) =>
    outcomes.filter((o) => o.check.checkId === checkId && o.analysis.findings.length > 0).length;
  return {
    'responsive.devices-checked': captures.filter((c) => !c.blocked).length,
    'responsive.devices-with-overflow': captures.filter((c) => !c.blocked && overflowPx(c.layout) > 0).length,
    'responsive.zoom-blocked': touch.some((c) => zoomBlockers(c.layout.viewportMeta ?? '').length > 0)
      ? 1
      : 0,
    'responsive.small-touch-targets': Math.max(0, ...touch.map((c) => smallTargets(c.layout).length)),
    'responsive.illegible-text-devices': reviewed('responsive.legible-text'),
    'responsive.max-sticky-coverage-pct': Math.max(
      0,
      ...touch.map((c) => c.layout.sticky?.maxCoveragePct ?? 0),
    ),
  };
}
