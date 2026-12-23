/**
 * The performance agent's stage 8b scenarios:
 *
 * - performance.media-weight reads captures: A on the desktop, confirmed on
 *   B, and the phone's capture, which other agents take. No load of its own.
 * - performance.interaction opens one live session on the phone, with its
 *   CPU slowed as Lighthouse's mobile preset simulates, and makes the same
 *   safe interactions as capture I, without a search. The slowest control is
 *   tapped again in the same session to confirm it.
 * - performance.infinite-scroll opens one live session on the desktop and
 *   scrolls to the end of the page a few times, measuring the DOM and the
 *   heap after each step.
 */
import {
  analyzeImageFormat,
  analyzeImageSize,
  analyzeOffscreenImages,
} from '../analyzers/performance-media.ts';
import {
  analyzeInteractions,
  analyzeScroll,
  CPU_SLOWDOWN,
  interactionsOf,
  isSlow,
  SCROLL_STEPS,
  type Interaction,
  type InteractionRun,
  type ScrollStep,
} from '../analyzers/performance-live.ts';
import type { Analysis } from '../analyzers/confirm.ts';
import type { DeviceId } from '../browser/devices.ts';
import type { LiveView } from '../capture/captures.ts';
import {
  observeAdditions,
  observeInteractions,
  pageHeight,
  readAdditions,
  readInteractions,
} from '../capture/in-page-performance.ts';
import { SETTLE_MS } from '../capture/interact.ts';
import { contextShare } from '../orchestrator/plan.ts';
import type { AgentContext } from '../orchestrator/agent-runner.ts';
import type { Finding } from '../schemas/contract.ts';
import { guarded, ON_LOAD, runChecks, type CheckRun } from './checks-on-captures.ts';
import { FindingJoiner } from './joined-findings.ts';

/** The phone the agent measures on: the matrix's smallest Android, a mid-range screen. */
export const PHONE: DeviceId = 'galaxy-s25';
/** The desktop the infinite scroll runs on: the mouse wheel scrolls it as a visitor would. */
export const DESKTOP_ID: DeviceId = 'desktop-24';
/** How long a feed gets to add its next items after a scroll. */
export const SCROLL_SETTLE_MS = 800;

const MEDIA: readonly CheckRun[] = [
  { checkId: 'performance.image-size', analyze: analyzeImageSize },
  { checkId: 'performance.image-format', analyze: analyzeImageFormat },
  { checkId: 'performance.offscreen-images', analyze: analyzeOffscreenImages },
];

export interface ScenarioResult {
  findings: Finding[];
  metrics: Record<string, number>;
}

/** Reports one analysis and returns its findings. */
function report(ctx: AgentContext, analysis: Analysis): Finding[] {
  ctx.check(analysis.report, analysis.findings);
  return analysis.findings;
}

/** The desktop's results, confirmed on capture B, then the phone's: an image both show is one finding. */
export async function mediaWeight(ctx: AgentContext): Promise<ScenarioResult> {
  const joiner = new FindingJoiner();
  const findings = await runChecks(ctx, ON_LOAD, MEDIA, (analysis) => joiner.report(ctx, [analysis]));
  const phone = await ctx.captures.device(PHONE);
  if (!('capture' in phone)) {
    for (const { checkId } of MEDIA) {
      ctx.check({ checkId, status: 'inconclusive', reason: phone.unavailable, device: PHONE });
    }
    return { findings, metrics: {} };
  }
  findings.push(
    ...joiner.report(
      ctx,
      MEDIA.map((check) => guarded(ctx, check)(phone.capture)),
    ),
  );
  return { findings, metrics: {} };
}

/** Taps the slowest control again and measures it, when it was slow and can still be found. */
async function tapAgain(view: LiveView, slowest: Interaction | undefined): Promise<Interaction | undefined> {
  if (!slowest?.path || !isSlow(slowest)) return undefined;
  await view.read(observeInteractions, null);
  const { outcome } = await view.executor.click(view.locate(slowest.path));
  await view.executor.wait(SETTLE_MS);
  const [again] = interactionsOf(await view.read(readInteractions, null));
  await view.executor.pressEscape();
  return outcome === 'done' ? again : undefined;
}

async function measureInteractions(view: LiveView): Promise<InteractionRun | string> {
  if (!view.chromium) return 'the phone session is not in Chromium, which alone can slow its CPU';
  await view.chromium.slowCpu(CPU_SLOWDOWN);
  await view.read(observeInteractions, null);
  const actions = await view.interactions();
  const interactions = interactionsOf(await view.read(readInteractions, null));
  const again = await tapAgain(view, interactions[0]);
  const clicks = actions.filter((a) => a.action === 'click' && a.outcome === 'done').length;
  return { actions: clicks, interactions, ...(again ? { again } : {}) };
}

export async function interaction(ctx: AgentContext): Promise<ScenarioResult> {
  const live = await ctx.captures.live(PHONE, measureInteractions, {
    signal: ctx.signal,
    holder: contextShare(ctx.brief.agentId),
    keep: 'interaction',
  });
  const run = 'unavailable' in live ? live.unavailable : live.value;
  if (typeof run === 'string') {
    ctx.check({ checkId: 'performance.inp', status: 'inconclusive', reason: run, device: PHONE });
    return { findings: [], metrics: {} };
  }
  const findings = report(ctx, analyzeInteractions(run, { id: `live:${PHONE}`, device: PHONE }));
  const [slowest] = run.interactions;
  return {
    findings,
    metrics: {
      'performance.interactions': run.interactions.length,
      ...(slowest ? { 'performance.inp-ms': slowest.durationMs } : {}),
    },
  };
}

async function scrollSteps(view: LiveView): Promise<ScrollStep[] | string> {
  if (!view.chromium) return 'the session is not in Chromium, which alone reports the heap';
  const { chromium } = view;
  const step = async (stop = false): Promise<ScrollStep> => ({
    ...(await chromium.memory()),
    added: await view.read(readAdditions, stop),
  });
  await view.read(observeAdditions, null);
  const steps = [await step()];
  for (let i = 0; i < SCROLL_STEPS; i++) {
    const { outcome } = await view.executor.scroll(await view.read(pageHeight, null));
    if (outcome !== 'done') break;
    await view.executor.wait(SCROLL_SETTLE_MS);
    steps.push(await step(i === SCROLL_STEPS - 1));
  }
  return steps;
}

export async function infiniteScroll(ctx: AgentContext): Promise<ScenarioResult> {
  const live = await ctx.captures.live(DESKTOP_ID, scrollSteps, {
    signal: ctx.signal,
    holder: contextShare(ctx.brief.agentId),
    keep: 'scroll',
  });
  const steps = 'unavailable' in live ? live.unavailable : live.value;
  if (typeof steps === 'string') {
    ctx.check({
      checkId: 'performance.scroll-growth',
      status: 'inconclusive',
      reason: steps,
      device: DESKTOP_ID,
    });
    return { findings: [], metrics: {} };
  }
  const findings = report(ctx, analyzeScroll(steps, { id: `live:${DESKTOP_ID}`, device: DESKTOP_ID }));
  const last = steps.at(-1);
  return {
    findings,
    metrics: last ? { 'performance.scroll-dom-nodes': last.domNodes } : {},
  };
}
