/**
 * The responsive agent's live scenarios (agents/responsive.md, How you work,
 * 4). `responsive.mobile-navigation` opens the menu toggle on one phone of
 * each engine and compares the destinations the phone reaches with the
 * desktop navigation's. `responsive.orientation` turns the loaded page to
 * landscape, as a visitor turns the phone, on those phones and the tablet,
 * and reads the layout again. One session per device does both, so the two
 * scenarios cost at most three loads.
 *
 * Defects are confirmed on a fresh load, one follow-up per device, once the
 * captures' re-checks are settled.
 */
import { markReproduction, type Analysis } from '../analyzers/confirm.ts';
import { analyzeLandscape, analyzeNavigationParity, type NavigationRun } from '../analyzers/responsive.ts';
import { DESKTOP, type DeviceId } from '../browser/devices.ts';
import { unavailableReason, type LiveView } from '../capture/captures.ts';
import { findMenuToggle, navigationControls } from '../capture/in-page-interactive.ts';
import { SETTLE_MS } from '../capture/interact.ts';
import { requireCheck } from '../checks/catalog.ts';
import type { AgentContext } from '../orchestrator/agent-runner.ts';
import { contextShare } from '../orchestrator/plan.ts';
import type { CaptureData } from '../schemas/capture.ts';
import type { Finding } from '../schemas/contract.ts';

/** One phone of each engine: the narrowest Chromium one and the iPhone. */
export const NAVIGATION_PHONES: readonly DeviceId[] = ['galaxy-s25', 'iphone-17'];
/** The same phones and the tablet: landscape changes the most where the viewport is narrowest. */
export const LANDSCAPE_DEVICES: readonly DeviceId[] = ['galaxy-s25', 'iphone-17', 'ipad-air-5'];

const NAVIGATION = 'responsive.mobile-navigation';
const ORIENTATION = 'responsive.orientation';
export const LIVE_SCENARIOS: readonly string[] = [NAVIGATION, ORIENTATION];

type Destinations = NavigationRun['desktop'];
/** Control names read from the phone's navigation, as many as a desktop navigation keeps. */
const MAX_CONTROLS = 100;

/** What one session read: the navigation it reached and the page turned to landscape. Plain data, as it is redacted. */
interface Turned {
  navigation?: NavigationRun;
  landscape?: CaptureData['layout'];
}

/** Opens the menu when the desktop's destinations do not all show, and reads what the phone reaches. */
async function reach(view: LiveView, desktop: Destinations): Promise<NavigationRun> {
  const shown = (layout: CaptureData['layout']) =>
    (layout.navigation ?? []).filter((l) => l.shown).map((l) => l.to);
  const reached = new Set(shown(await view.layout()));
  if (desktop.every((l) => reached.has(l.to))) return { desktop, reached: [...reached] };
  const controls = new Set(await view.read(navigationControls, MAX_CONTROLS));
  const run = () => ({ desktop, reached: [...reached], controls: [...controls] });
  const toggle = await view.read(findMenuToggle, null);
  if (!toggle) return run();
  const executor = view.scenario();
  const action = await executor.click(view.locate(toggle.control));
  if (action.outcome !== 'done') return { ...run(), notOpened: action.reason ?? action.outcome };
  await executor.wait(SETTLE_MS);
  for (const to of shown(await view.layout())) reached.add(to);
  for (const name of await view.read(navigationControls, MAX_CONTROLS)) controls.add(name);
  // Closed again, so the menu does not change what landscape shows.
  await executor.click(view.locate(toggle.control));
  await executor.wait(SETTLE_MS);
  return { ...run(), toggle: toggle.selector };
}

/** Turns the page to landscape: the viewport's sides swapped, on the page as it is loaded. */
async function turn(view: LiveView): Promise<CaptureData['layout']> {
  const { width, height } = view.device.viewport;
  await view.executor.resize(height, width);
  await view.executor.wait(SETTLE_MS);
  return view.layout();
}

interface DeviceJob {
  device: DeviceId;
  navigation: boolean;
  landscape: boolean;
}

function jobsFor(scenarios: readonly string[]): DeviceJob[] {
  const navigation = scenarios.includes(NAVIGATION);
  const landscape = scenarios.includes(ORIENTATION);
  const devices = new Set([
    ...(navigation ? NAVIGATION_PHONES : []),
    ...(landscape ? LANDSCAPE_DEVICES : []),
  ]);
  return [...devices].map((device) => ({
    device,
    navigation: navigation && NAVIGATION_PHONES.includes(device),
    landscape: landscape && LANDSCAPE_DEVICES.includes(device),
  }));
}

/** A device's session, or why it could not be had. */
async function sessionOn(
  ctx: AgentContext,
  job: DeviceJob,
  desktop: Destinations,
  keep: string,
): Promise<Turned | string> {
  const live = await ctx.captures.live(
    job.device,
    async (view): Promise<Turned> => ({
      ...(job.navigation ? { navigation: await reach(view, desktop) } : {}),
      ...(job.landscape ? { landscape: await turn(view) } : {}),
    }),
    { signal: ctx.signal, holder: contextShare(ctx.brief.agentId), keep },
  );
  return 'unavailable' in live ? live.unavailable : live.value;
}

/** Each check's analysis of one session, on the device's capture with the live layout. */
function analyze(capture: CaptureData, turned: Turned): Analysis[] {
  const id = `live:${capture.device}`;
  return [
    ...(turned.navigation ? [analyzeNavigationParity({ ...capture, id }, turned.navigation)] : []),
    ...(turned.landscape ? [analyzeLandscape({ ...capture, id, layout: turned.landscape })] : []),
  ];
}

export interface LiveResult {
  findings: Finding[];
  /** The lowest share of the desktop's destinations a phone reached, in %; absent when none was judged. */
  parityPct?: number;
  /** Devices whose page scrolls sideways in landscape. */
  landscapeOverflow: number;
}

const CHECK_OF: Readonly<Record<string, string>> = {
  [NAVIGATION]: requireCheck('responsive.navigation-parity').id,
  [ORIENTATION]: requireCheck('responsive.landscape-fits').id,
};

/**
 * Runs the live scenarios of the brief, then returns the step that confirms
 * their defects on fresh loads and reports every device's result.
 */
export async function runLive(
  ctx: AgentContext,
  scenarios: readonly string[],
): Promise<() => Promise<LiveResult>> {
  const desktop = await ctx.captures.device(DESKTOP.id);
  const destinations =
    'capture' in desktop ? (desktop.capture.layout.navigation ?? []).filter((l) => l.shown) : [];
  const jobs = jobsFor(scenarios);
  const sessions = await Promise.all(
    jobs.map(async (job) => {
      const captured = await ctx.captures.device(job.device);
      const reason = unavailableReason(captured);
      if (reason !== undefined || !('capture' in captured)) return { job, outcome: reason ?? 'no capture' };
      return { job, capture: captured.capture, outcome: await sessionOn(ctx, job, destinations, 'turn') };
    }),
  );
  return async () => {
    const tally: Tally = { findings: new Map(), parity: [], landscapeOverflow: 0 };
    for (const { job, capture, outcome } of sessions) {
      if (!capture || typeof outcome === 'string') {
        inconclusive(ctx, job, typeof outcome === 'string' ? outcome : 'no capture');
        continue;
      }
      const first = analyze(capture, outcome);
      const analyses = await confirm(ctx, { job, capture, destinations }, first);
      for (const analysis of analyses) report(ctx, job.device, analysis, tally);
    }
    return {
      findings: [...tally.findings.values()],
      ...(tally.parity.length > 0 ? { parityPct: Math.min(...tally.parity) } : {}),
      landscapeOverflow: tally.landscapeOverflow,
    };
  };
}

/** What the devices' results add up to, as they are reported. */
interface Tally {
  findings: Map<string, Finding>;
  parity: number[];
  landscapeOverflow: number;
}

/** Each check the job wanted is inconclusive on its device, with the reason. */
function inconclusive(ctx: AgentContext, job: DeviceJob, reason: string): void {
  const wanted = [
    job.navigation ? CHECK_OF[NAVIGATION] : undefined,
    job.landscape ? CHECK_OF[ORIENTATION] : undefined,
  ];
  for (const checkId of wanted) {
    if (checkId) ctx.check({ checkId, status: 'inconclusive', reason, device: job.device });
  }
}

/** Reports one device's result, its findings joined with the other devices'. */
function report(ctx: AgentContext, device: DeviceId, analysis: Analysis, tally: Tally): void {
  const ids = join(tally.findings, analysis.findings, device);
  const findingIds = (analysis.report.findingIds ?? []).map((id) => ids.get(id) ?? id);
  ctx.check({ ...analysis.report, findingIds }, [...tally.findings.values()]);
  const { checkId, status, measurements } = analysis.report;
  const value = measurements?.[0]?.value;
  if (checkId === CHECK_OF[NAVIGATION] && value !== undefined) tally.parity.push(value);
  if (checkId === CHECK_OF[ORIENTATION] && status === 'failed') tally.landscapeOverflow++;
}

/** Sees a device's defects again on a fresh load, at the cost of one follow-up. */
async function confirm(
  ctx: AgentContext,
  { job, capture, destinations }: { job: DeviceJob; capture: CaptureData; destinations: Destinations },
  analyses: Analysis[],
): Promise<Analysis[]> {
  if (!analyses.some((a) => a.findings.length > 0)) return analyses;
  if (!ctx.followUp(`re-check ${job.device}'s navigation and landscape`, `live:${job.device}:again`)) {
    return analyses;
  }
  const again = await sessionOn(ctx, job, destinations, 'turn-again');
  if (typeof again === 'string') return analyses;
  const later = analyze(capture, again);
  return analyses.map((analysis) => {
    if (analysis.findings.length === 0) return analysis;
    const match = later.find((a) => a.report.checkId === analysis.report.checkId);
    const report = { ...analysis.report, measurements: [] };
    return markReproduction(analysis, { report, findings: match?.findings ?? [] });
  });
}

/**
 * A defect on several devices is one finding that names them all: the first
 * device's text, every device listed, and confirmed when one confirmed it.
 * Returns the joined ID of each of the device's findings.
 */
function join(
  findings: Map<string, Finding>,
  found: readonly Finding[],
  device: DeviceId,
): Map<string, string> {
  const ids = new Map<string, string>();
  for (const finding of found) {
    const key = `${finding.checkId ?? ''}\n${finding.title}`;
    const known = findings.get(key);
    if (!known) {
      const count = [...findings.values()].filter((f) => f.checkId === finding.checkId).length;
      const id = `${finding.checkId ?? 'finding'}#${String(count + 1)}`;
      findings.set(key, { ...finding, id, devices: [device] });
      ids.set(finding.id, id);
      continue;
    }
    known.devices = [...(known.devices ?? []), device];
    if (finding.confidence === 'confirmed') known.confidence = 'confirmed';
    ids.set(finding.id, known.id);
  }
  return ids;
}
