/**
 * The responsive agent (agents/responsive.md): runs the scenarios of its
 * brief over one capture per device and joins what each device shows, a
 * defect on several devices being one finding that names them all
 * (across-devices.ts).
 *
 * When an overflow shows on some devices and not on others, the live session
 * that re-checks the failing device next to the boundary also scans the
 * widths between it and the nearest passing device, halving the interval,
 * and reports where the overflow starts (responsive-audit, Width scan).
 */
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
import type { LiveView } from '../capture/captures.ts';
import type { AgentContext, SpecialistAgent } from '../orchestrator/agent-runner.ts';
import type { CaptureData } from '../schemas/capture.ts';
import type { AgentOutput } from '../schemas/contract.ts';
import { sweepDevices, type DeviceCheck, type Followed, type Outcome } from './across-devices.ts';
import { LIVE_SCENARIOS, runLive, type LiveResult } from './responsive-live.ts';

const NOTHING_LIVE: LiveResult = { findings: [], landscapeOverflow: 0 };

/** The devices with touch: the phones and the tablet, where the viewport meta tag and touch targets apply. */
const TOUCH = DEVICE_IDS.filter((id) => DEVICES[id].hasTouch);
const OVERFLOW = 'responsive.no-horizontal-scroll';

/** The width scan stops after six halvings, or when the interval is under 10 px (responsive-audit). */
export const MAX_SCAN_STEPS = 6;
export const SCAN_RESOLUTION_PX = 10;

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

interface Scan {
  device: DeviceId;
  /** The device's width, where the overflow shows, and the nearest width where it does not. */
  fails: number;
  passes: number;
}

export const responsiveAgent: SpecialistAgent = {
  id: 'responsive',
  async run(ctx: AgentContext): Promise<AgentOutput> {
    let scan: Scan | undefined;
    const live = ctx.brief.scenarios.map((s) => s.id).filter((id) => LIVE_SCENARIOS.includes(id));
    const [swept, confirmLive] = await Promise.all([
      sweepDevices(ctx, {
        plans: PLANS,
        own: live,
        remeasure: async (view, capture) => ({
          ...capture,
          layout: await view.layout({ sweep: view.device.hasTouch }),
        }),
        first: (judged) => (scan = scanOf(judged))?.device,
        follow: (view, device, again) => followScan(view, scan?.device === device ? scan : undefined, again),
      }),
      live.length > 0 ? runLive(ctx, live) : undefined,
    ]);
    const turned = confirmLive ? await confirmLive() : NOTHING_LIVE;
    const findings = [...swept.findings, ...turned.findings];
    return {
      status: findings.length > 0 ? 'issues' : 'passed',
      findings,
      metrics: {
        ...metricsOf(swept.captures, swept.outcomes),
        ...(turned.parityPct === undefined ? {} : { 'responsive.navigation-parity-pct': turned.parityPct }),
        ...(live.includes('responsive.orientation')
          ? { 'responsive.landscape-overflow-devices': turned.landscapeOverflow }
          : {}),
      },
      coverage: swept.coverage,
    };
  },
};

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

/** On the scan's device, while the overflow still shows: where it starts, for the overflow check and its findings. */
async function followScan(
  view: LiveView,
  scan: Scan | undefined,
  again: CaptureData,
): Promise<Followed | undefined> {
  if (!scan || overflowPx(again.layout) === 0) return undefined;
  const width = await scanWidths(view, scan);
  const narrower = DEVICES[scan.device].viewport.width <= width;
  return {
    checkId: OVERFLOW,
    measurement: { name: 'first failing width', value: width, unit: 'px' },
    sentence: `It starts at ${String(width)} px wide and ${narrower ? 'narrower' : 'wider'}.`,
  };
}

/**
 * Halves the interval between a failing and a passing width, resizing the
 * page through the executor: the width next to the boundary where the
 * overflow still shows.
 */
export async function scanWidths(
  view: Pick<LiveView, 'device' | 'executor' | 'layout'>,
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
