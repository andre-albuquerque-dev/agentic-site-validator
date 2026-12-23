/**
 * The visual agent's interactive scenarios (agents/visual.md, How you work,
 * 3): one live session on the desktop opens every slide, tab, accordion panel
 * and dialog it may, with the page's own controls and through the safe action
 * executor, and types the search terms. Each state opened is measured as a
 * capture measures the page, without scrolling, and judged against the page
 * before it opened (analyzers/visual-states.ts). One phone types the term
 * that matches nothing, where an empty state most often breaks the layout.
 *
 * Defects are confirmed on a fresh load, at the cost of one follow-up: a
 * second session replays the scenarios that found them. Search terms are not
 * typed again, since the run has four (ADR-0011); a search defect is
 * confirmed when the desktop and the phone both show it.
 */
import { markReproduction, type Analysis } from '../analyzers/confirm.ts';
import {
  analyzeDialogsClose,
  analyzeDialogsFit,
  analyzePanels,
  analyzeSearchStates,
  analyzeSlides,
  STATE_CHECKS,
  type OpenedState,
  type StatesRun,
} from '../analyzers/visual-states.ts';
import { DESKTOP, type DeviceId } from '../browser/devices.ts';
import { unavailableReason, type LiveView } from '../capture/captures.ts';
import {
  carouselShows,
  contentOf,
  findAccordions,
  findCarousels,
  findDialogOpeners,
  findTabs,
  openDialog,
  type Opener,
} from '../capture/in-page-interactive.ts';
import { SEARCH_FIELDS, SETTLE_MS } from '../capture/interact.ts';
import type { AgentContext } from '../orchestrator/agent-runner.ts';
import { contextShare } from '../orchestrator/plan.ts';
import { FEATURES } from '../profile/probes.ts';
import { CLOSE_NAME } from '../scenarios/click-classifier.ts';
import type { SafeActionExecutor } from '../scenarios/executor.ts';
import { NO_MATCH_TERM, searchTerms } from '../scenarios/search-classifier.ts';
import type { CaptureData } from '../schemas/capture.ts';
import { TEXT_LIMITS, type Finding, type PageType } from '../schemas/contract.ts';

/** The phone that types the term matching nothing: the narrowest, where an empty state breaks first. */
export const SEARCH_PHONE: DeviceId = 'galaxy-s25';

export const INTERACTIVE_SCENARIOS = [
  'visual.carousel',
  'visual.tabs-accordions',
  'visual.search',
  'visual.dialogs',
] as const;
type InteractiveScenario = (typeof INTERACTIVE_SCENARIOS)[number];

export const isInteractive = (id: string): id is InteractiveScenario =>
  (INTERACTIVE_SCENARIOS as readonly string[]).includes(id);

/** Carousels read per page, slides per carousel, panels per page and dialogs per page (docs/SCENARIOS.md: three). */
export const MAX_CAROUSELS = 3;
export const MAX_SLIDES = 10;
export const MAX_PANELS = 12;
export const MAX_DIALOGS = 3;
/** A slide's transition: most carousels animate for 300 to 600 ms. */
export const SLIDE_SETTLE_MS = 600;
/** How long a dialog may take to show after its control is clicked, after the first settle. */
export const DIALOG_LATE_MS = 700;

const CAROUSELS = (FEATURES.find((f) => f.name === 'carousels')?.selectors ?? []).join(', ');
const NEXT = String.raw`\b(?:next|pr[oó]xim[oa]|siguiente|avan[cç]ar)\b|^[›→❯>»]$`;

/** The page in its current state, measured as a capture measures it, without scrolling. */
async function measure(view: LiveView, capture: CaptureData): Promise<CaptureData> {
  return {
    ...capture,
    id: `live:${view.device.id}`,
    layout: await view.layout(),
    visual: await view.visual({ cover: false }),
  };
}

/** Why nothing opened: what the executor refused, or that its control changed nothing. */
function finish(
  before: CaptureData,
  states: OpenedState[],
  executor: SafeActionExecutor,
  refused?: string,
): StatesRun {
  const none =
    states.length > 0
      ? {}
      : {
          none: {
            applies: true,
            reason: refused
              ? `the executor did not act: ${refused}`
              : 'its controls did not change what the page shows',
          },
        };
  return { before, states, ...none, ...(executor.exhausted ? { capped: true } : {}) };
}

/** Advances each carousel with its own next control until a slide shows again. */
async function carousels(view: LiveView, before: CaptureData): Promise<StatesRun> {
  const found = await view.read(findCarousels, { selector: CAROUSELS, next: NEXT, max: MAX_CAROUSELS });
  const withNext = found.filter((c) => c.next !== undefined);
  if (withNext.length === 0) {
    const reason = found.length > 0 ? 'no carousel has a control for the next slide' : 'no carousel shows';
    return { before, states: [], none: { applies: false, reason } };
  }
  const executor = view.scenario();
  const states: OpenedState[] = [];
  let refused: string | undefined;
  for (const { selector, path, next = '' } of withNext) {
    const seen = new Set([await view.read(carouselShows, { path })]);
    for (let slide = 2; slide <= MAX_SLIDES; slide++) {
      const action = await executor.click(view.locate(next));
      if (action.outcome !== 'done') {
        refused ??= action.reason;
        break;
      }
      await executor.wait(SLIDE_SETTLE_MS);
      const shows = await view.read(carouselShows, { path });
      // A slide seen before: the carousel went round, or its control does nothing.
      if (seen.has(shows)) break;
      seen.add(shows);
      states.push({ label: `Slide ${String(slide)} of ${selector}`, capture: await measure(view, before) });
    }
  }
  return finish(before, states, executor, refused);
}

/** Opens each tab and accordion section with its control, and reads what it shows. */
async function panels(view: LiveView, before: CaptureData): Promise<StatesRun> {
  const tabs = await view.read(findTabs, { max: MAX_PANELS });
  const sections = await view.read(findAccordions, { max: MAX_PANELS });
  if (tabs.length + sections.length === 0) {
    return {
      before,
      states: [],
      none: { applies: false, reason: 'no tab or closed accordion section shows' },
    };
  }
  const executor = view.scenario();
  const states: OpenedState[] = [];
  let refused: string | undefined;
  const open = async ({ selector, control, opens, name }: Opener, kind: 'tab' | 'section') => {
    const action = await executor.click(view.locate(control));
    if (action.outcome !== 'done') {
      refused ??= action.reason;
      return;
    }
    await executor.wait(SETTLE_MS);
    const content = opens ? await view.read(contentOf, { path: opens }) : undefined;
    states.push({
      label: `The ${kind} "${name || selector}"`,
      capture: await measure(view, before),
      ...(content ? { content } : {}),
    });
  };
  for (const tab of tabs) await open(tab, 'tab');
  for (const section of sections) await open(section, 'section');
  return finish(before, states, executor, refused);
}

const closeName = CLOSE_NAME.source;

/** Opens up to three dialogs, reads each, and closes it with Escape, or else its close button. */
async function dialogs(view: LiveView, before: CaptureData): Promise<StatesRun> {
  const openers = await view.read(findDialogOpeners, { max: MAX_DIALOGS });
  if (openers.length === 0) {
    return { before, states: [], none: { applies: false, reason: 'no control that opens a dialog shows' } };
  }
  const executor = view.scenario();
  const states: OpenedState[] = [];
  let refused: string | undefined;
  for (const { selector, control, name } of openers) {
    const action = await executor.click(view.locate(control));
    if (action.outcome !== 'done') {
      refused ??= action.reason;
      continue;
    }
    await executor.wait(SETTLE_MS);
    let dialog = await view.read(openDialog, { close: closeName });
    if (!dialog) {
      await executor.wait(DIALOG_LATE_MS);
      dialog = await view.read(openDialog, { close: closeName });
    }
    const label = `The dialog of "${name || selector}"`;
    const capture = await measure(view, before);
    if (!dialog) {
      states.push({ label, capture });
      continue;
    }
    const closedBy = await close(view, executor, dialog.path, dialog.close);
    states.push({ label, capture, dialog: { ...dialog, closedBy } });
    // A dialog that cannot be closed keeps the rest of the page out of reach.
    if (closedBy === 'none') break;
  }
  return finish(before, states, executor, refused);
}

async function close(
  view: LiveView,
  executor: SafeActionExecutor,
  path: string,
  button: string | undefined,
): Promise<'escape' | 'button' | 'none'> {
  const stillOpen = async () => (await view.read(openDialog, { close: closeName }))?.path === path;
  await executor.pressEscape();
  await executor.wait(SETTLE_MS);
  if (!(await stillOpen())) return 'escape';
  if (!button) return 'none';
  await executor.click(view.locate(button));
  await executor.wait(SETTLE_MS);
  return (await stillOpen()) ? 'none' : 'button';
}

/** Types each term into the page's search field and reads what it shows meanwhile. */
async function search(view: LiveView, before: CaptureData, terms: readonly string[]): Promise<StatesRun> {
  const field = view.locate(SEARCH_FIELDS);
  if ((await field.count()) === 0) {
    return { before, states: [], none: { applies: false, reason: 'no search field shows on this device' } };
  }
  const executor = view.scenario();
  const states: OpenedState[] = [];
  let refused: string | undefined;
  for (const term of terms) {
    let typed: CaptureData | undefined;
    const action = await executor.typeSearch(field, term, async () => {
      typed = await measure(view, before);
    });
    if (action.outcome !== 'done' || !typed) {
      refused ??= action.reason ?? 'the field could not be read while typed';
      continue;
    }
    states.push({ label: `Searching "${term}"`, capture: typed });
  }
  return finish(before, states, executor, refused);
}

/**
 * What one session did: the device's capture its readings build on, and each
 * scenario's run. Plain data, since what a live session returns is redacted.
 */
interface Session {
  capture: CaptureData;
  runs: Partial<Record<InteractiveScenario, StatesRun>>;
}

async function runSession(
  view: LiveView,
  capture: CaptureData,
  scenarios: readonly InteractiveScenario[],
  terms: readonly string[],
): Promise<Session> {
  const runs: Session['runs'] = {};
  // In the catalog's order, with dialogs last: one that cannot be closed covers the page.
  for (const id of INTERACTIVE_SCENARIOS.filter((s) => scenarios.includes(s))) {
    // Each scenario starts from the page as the one before left it.
    const before = await measure(view, capture);
    if (id === 'visual.carousel') runs[id] = await carousels(view, before);
    if (id === 'visual.tabs-accordions') runs[id] = await panels(view, before);
    if (id === 'visual.search') runs[id] = await search(view, before, terms);
    if (id === 'visual.dialogs') runs[id] = await dialogs(view, before);
  }
  return { capture, runs };
}

/** Each scenario's checks on one session. */
function analyze(session: Session, pageType: PageType): Map<InteractiveScenario, Analysis[]> {
  const { runs } = session;
  const out = new Map<InteractiveScenario, Analysis[]>();
  for (const [id, run] of Object.entries(runs) as [InteractiveScenario, StatesRun][]) {
    if (id === 'visual.carousel') out.set(id, [analyzeSlides(run, pageType)]);
    if (id === 'visual.tabs-accordions') out.set(id, [analyzePanels(run, pageType)]);
    if (id === 'visual.search') out.set(id, [analyzeSearchStates(run, pageType)]);
    if (id === 'visual.dialogs') {
      out.set(id, [analyzeDialogsFit(run, pageType), analyzeDialogsClose(run)]);
    }
  }
  return out;
}

export interface InteractiveResult {
  findings: Finding[];
  /** Slides, panels, dialogs and typed terms checked, on every device. */
  states: number;
  capsReached: string[];
}

const INCONCLUSIVE_CHECKS: Readonly<Record<InteractiveScenario, readonly string[]>> = {
  'visual.carousel': [STATE_CHECKS.carousel.id],
  'visual.tabs-accordions': [STATE_CHECKS.panels.id],
  'visual.search': [STATE_CHECKS.search.id],
  'visual.dialogs': [STATE_CHECKS.dialogsFit.id, STATE_CHECKS.dialogsClose.id],
};

/** A session on a device, or why it could not be had. */
async function sessionOn(
  ctx: AgentContext,
  device: DeviceId,
  scenarios: readonly InteractiveScenario[],
  terms: (capture: CaptureData) => readonly string[],
): Promise<Session | string> {
  const captured = await ctx.captures.device(device);
  const reason = unavailableReason(captured);
  if (reason !== undefined || !('capture' in captured)) return reason ?? 'no capture';
  const { capture } = captured;
  const live = await ctx.captures.live(
    device,
    (view) => runSession(view, capture, scenarios, terms(capture)),
    { signal: ctx.signal, holder: contextShare(ctx.brief.agentId), keep: 'interactive' },
  );
  return 'unavailable' in live ? live.unavailable : live.value;
}

/**
 * Runs the interactive scenarios of the brief, then returns a step that
 * confirms their defects on a fresh load: the agent calls it once its other
 * follow-ups are settled, so the budget is shared in a fixed order.
 */
export async function runInteractive(
  ctx: AgentContext,
  scenarios: readonly InteractiveScenario[],
): Promise<() => Promise<InteractiveResult>> {
  const { pageType } = ctx.brief.profile;
  const pageTerms = (capture: CaptureData) =>
    searchTerms(
      (capture.layout.navigation ?? []).filter((l) => l.shown).map((l) => l.name),
      capture.visual?.lang,
    );
  const [desktop, phone] = await Promise.all([
    sessionOn(ctx, DESKTOP.id, scenarios, pageTerms),
    scenarios.includes('visual.search')
      ? sessionOn(ctx, SEARCH_PHONE, ['visual.search'], () => [NO_MATCH_TERM])
      : Promise.resolve(undefined),
  ]);
  return async () => {
    const results =
      typeof desktop === 'string'
        ? undefined
        : await confirm(ctx, analyze(desktop, pageType), desktop, pageType);
    const findings: Finding[] = [];
    for (const id of scenarios) {
      const analyses = results?.get(id);
      if (!analyses) {
        const reason = typeof desktop === 'string' ? desktop : 'the scenario did not run';
        for (const checkId of INCONCLUSIVE_CHECKS[id]) {
          ctx.check({ checkId, status: 'inconclusive', reason, device: DESKTOP.id });
        }
        continue;
      }
      const all = id === 'visual.search' ? joinSearch(analyses, phone, pageType) : analyses;
      for (const analysis of all) {
        ctx.check(analysis.report, analysis.findings);
        findings.push(...analysis.findings);
      }
    }
    const sessions = [desktop, phone].filter((s): s is Session => s !== undefined && typeof s !== 'string');
    const runs = sessions.flatMap((s) => Object.values(s.runs));
    return {
      findings,
      states: runs.reduce((n, run) => n + run.states.length, 0),
      capsReached: runs.some((r) => r.capped) ? ['interactions'] : [],
    };
  };
}

/** Replays the scenarios that found defects on a fresh load, and marks what came back. */
async function confirm(
  ctx: AgentContext,
  analyses: Map<InteractiveScenario, Analysis[]>,
  first: Session,
  pageType: PageType,
): Promise<Map<InteractiveScenario, Analysis[]>> {
  const replay = [...analyses]
    .filter(([id, list]) => id !== 'visual.search' && list.some((a) => a.findings.length > 0))
    .map(([id]) => id);
  if (replay.length === 0) return analyses;
  if (!ctx.followUp('replay the interactive scenarios on a fresh load', 'live:interactive')) return analyses;
  const again = await ctx.captures.live(DESKTOP.id, (view) => runSession(view, first.capture, replay, []), {
    signal: ctx.signal,
    holder: contextShare(ctx.brief.agentId),
    keep: 'interactive-replay',
  });
  if ('unavailable' in again) return analyses;
  const seen = analyze(again.value, pageType);
  const out = new Map(analyses);
  for (const id of replay) {
    const later = seen.get(id) ?? [];
    const marked = (analyses.get(id) ?? []).map((analysis) => {
      if (analysis.findings.length === 0) return analysis;
      const match = later.find((a) => a.report.checkId === analysis.report.checkId);
      // The replay's own measurements repeat the first session's: only its findings count.
      const report = { ...analysis.report, measurements: [] };
      return markReproduction(analysis, { report, findings: match?.findings ?? [] });
    });
    out.set(id, marked);
  }
  return out;
}

const BOTH_DEVICES = 'It happened on the desktop and on a phone, each on its own load.';
const PHONE_ONLY = 'The desktop did not show it.';

function sentence(description: string, text: string): string {
  const joined = `${description} ${text}`;
  return joined.length <= TEXT_LIMITS.description ? joined : description;
}

/**
 * The search check on the desktop and on the phone: each device reports its
 * own result, and a defect both show is one finding, confirmed, since each
 * device saw it on its own load. The phone's other findings are numbered
 * after the desktop's.
 */
function joinSearch(
  desktop: readonly Analysis[],
  phone: Session | string | undefined,
  pageType: PageType,
): Analysis[] {
  if (phone === undefined) return [...desktop];
  if (typeof phone === 'string') {
    const report = {
      checkId: STATE_CHECKS.search.id,
      status: 'inconclusive' as const,
      reason: phone,
      device: SEARCH_PHONE,
    };
    return [...desktop, { report, findings: [] }];
  }
  const onPhone = analyze(phone, pageType).get('visual.search') ?? [];
  const phoneTitles = new Set(onPhone.flatMap((a) => a.findings.map((f) => f.title)));
  const joined = desktop.map((analysis) => ({
    ...analysis,
    findings: analysis.findings.map((f) =>
      phoneTitles.has(f.title)
        ? {
            ...f,
            confidence: 'confirmed' as const,
            devices: [...(f.devices ?? []), SEARCH_PHONE],
            description: sentence(f.description, BOTH_DEVICES),
          }
        : f,
    ),
  }));
  const byTitle = new Map(joined.flatMap((a) => a.findings.map((f) => [f.title, f.id] as const)));
  let next = byTitle.size;
  const renumbered = onPhone.map((analysis) => {
    const ids = new Map<string, string>();
    const findings = analysis.findings.flatMap((f) => {
      const shared = byTitle.get(f.title);
      if (shared) {
        ids.set(f.id, shared);
        return [];
      }
      const id = `${STATE_CHECKS.search.id}#${String(++next)}`;
      ids.set(f.id, id);
      return [{ ...f, id, description: sentence(f.description, PHONE_ONLY) }];
    });
    const findingIds = (analysis.report.findingIds ?? []).map((id) => ids.get(id) ?? id);
    const confidence =
      findings.length === 0 && findingIds.length > 0 ? ({ confidence: 'confirmed' } as const) : {};
    return { report: { ...analysis.report, findingIds, ...confidence }, findings };
  });
  return [...joined, ...renumbered];
}
