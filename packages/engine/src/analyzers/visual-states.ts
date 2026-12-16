/**
 * The visual agent's interactive checks (docs/CHECKS.md, Visual): what a
 * slide, a panel, a dialog or a typed search term shows, judged by the
 * analyzers of `visual.core` against the page as it was before anything
 * opened. Only what a state adds is reported, named by the state, so a defect
 * `visual.core` already reports is never counted twice. Pure, like every
 * analyzer: the agent drives the page and hands each state over as a capture.
 *
 * Cut text and covered controls are left out: an open panel or dialog covers
 * and cuts what is behind it on purpose.
 */
import type { ContentFacts, DialogFacts } from '../capture/in-page-interactive.ts';
import { requireCheck, type CheckDefinition } from '../checks/catalog.ts';
import type { CaptureData } from '../schemas/capture.ts';
import type { PageType } from '../schemas/contract.ts';
import { conclude, inconclusive, note, notApplicable, type Problem } from './conclude.ts';
import type { Analysis } from './confirm.ts';
import { overflowPx, overflowProblems } from './responsive.ts';
import { analyzeErrorMessages, analyzeImages, analyzeTextRenders } from './visual.ts';

export const STATE_CHECKS = {
  carousel: requireCheck('visual.carousel-slides'),
  panels: requireCheck('visual.panels-render'),
  dialogsFit: requireCheck('visual.dialogs-fit'),
  dialogsClose: requireCheck('visual.dialogs-close'),
  search: requireCheck('visual.search-renders'),
};

/** One state a scenario opened, as the page showed it. */
export interface OpenedState {
  /** How a finding names it, such as `Slide 2 of #hero` or `The tab "Specs"`. */
  label: string;
  /** The page in that state, measured as a capture measures it. */
  capture: CaptureData;
  /** What the opened panel holds; absent for slides and search. */
  content?: ContentFacts;
  /** The dialog that opened, and how it closed; absent when none opened. */
  dialog?: DialogFacts & { closedBy: 'escape' | 'button' | 'none' };
}

/** What a scenario did: the page as it found it, the states it opened, or why it opened none. */
export interface StatesRun {
  /** The page before the scenario opened anything, measured as its states are. */
  before: CaptureData;
  states: readonly OpenedState[];
  /** Why no state was opened: nothing to open on the page, or the executor refused every control. */
  none?: { applies: boolean; reason: string };
  /** The scenario stopped at its interaction cap before opening everything. */
  capped?: boolean;
}

type Judge = (capture: CaptureData) => Analysis;

const judges = (pageType?: PageType): Judge[] => [
  analyzeImages,
  (c) => analyzeTextRenders(c, pageType),
  (c) => analyzeErrorMessages(c, pageType),
];

/** Every defect's title a capture shows, including those past a check's findings cap. */
function titles(capture: CaptureData, pageType?: PageType): Set<string> {
  return new Set(
    judges(pageType).flatMap((judge) => {
      const { report, findings } = judge(capture);
      return [...(report.evidence ?? []), ...findings.map((f) => f.title)];
    }),
  );
}

/**
 * Each state's defects that neither the page before nor an earlier state
 * showed, named by the state: a defect belongs to the first state that showed
 * it, since what one state opens, such as an accordion section, can stay open
 * through the next.
 */
export function addedDefects(run: StatesRun, pageType?: PageType): Problem[][] {
  const known = titles(run.before, pageType);
  return run.states.map((state) => {
    const added = judges(pageType)
      .flatMap((judge) => judge(state.capture).findings)
      .filter((f) => !known.has(f.title))
      .map((f): Problem => ({
        title: `${state.label}: ${f.title}`,
        description: f.description,
        recommendation: f.recommendation,
        evidence: f.evidence,
        severity: f.severity,
      }));
    for (const title of titles(state.capture, pageType)) known.add(title);
    return added;
  });
}

function opensEmpty(state: OpenedState): Problem[] {
  const content = state.content ?? state.dialog;
  if (!content) return [];
  if (!content.shown) {
    return [
      {
        title: `${state.label} does not open`,
        description: 'Its control was clicked, and what it controls stayed hidden.',
        recommendation:
          'Make the control show the element it names in aria-controls, and set aria-expanded or aria-selected to match.',
        evidence: [note(state.label)],
      },
    ];
  }
  if (content.chars > 0 || content.media > 0) return [];
  return [
    {
      title: `${state.label} opens empty`,
      description: 'It opened with no text and no image: its content did not load or did not render.',
      recommendation: 'Render the content with the panel, or show a message when there is none.',
      evidence: [note(state.label)],
    },
  ];
}

/** The result when the scenario opened nothing: not applicable, or inconclusive with the reason. */
function nothingOpened(check: CheckDefinition, run: StatesRun): Analysis | undefined {
  if (run.states.length > 0) return undefined;
  const none = run.none ?? { applies: false, reason: 'nothing to open was found' };
  return none.applies
    ? inconclusive(check, run.before, none.reason)
    : notApplicable(check, run.before, none.reason);
}

type ProblemsOf = (state: OpenedState, added: readonly Problem[]) => Problem[];

function judgeStates(
  check: CheckDefinition,
  run: StatesRun,
  pageType: PageType | undefined,
  { measured, problemsOf }: { measured: string; problemsOf: ProblemsOf },
): Analysis {
  const added = addedDefects(run, pageType);
  return (
    nothingOpened(check, run) ??
    conclude(check, run.before, {
      problems: run.states.flatMap((state, i) => problemsOf(state, added[i] ?? [])),
      measurements: [{ name: measured, value: run.states.length, unit: 'count' }],
    })
  );
}

/** `visual.carousel-slides`: each slide its controls reached. */
export function analyzeSlides(run: StatesRun, pageType?: PageType): Analysis {
  return judgeStates(STATE_CHECKS.carousel, run, pageType, {
    measured: 'slides checked',
    problemsOf: (_, added) => [...added],
  });
}

/** `visual.panels-render`: each tab and accordion panel opens, with content and without defects. */
export function analyzePanels(run: StatesRun, pageType?: PageType): Analysis {
  return judgeStates(STATE_CHECKS.panels, run, pageType, {
    measured: 'panels checked',
    problemsOf: (state, added) => [...opensEmpty(state), ...added],
  });
}

/** A fixed dialog that passes the viewport by more than rounding hides part of itself. */
export const DIALOG_TOLERANCE_PX = 1;

function dialogProblems(state: OpenedState): Problem[] {
  const { dialog } = state;
  if (!dialog) {
    return [
      {
        title: `${state.label} opens no dialog`,
        description: 'The control says it opens a dialog, and no dialog showed after it was clicked.',
        recommendation:
          'Show the dialog when its control is clicked, or remove aria-haspopup="dialog" from the control.',
        evidence: [note(state.label)],
      },
    ];
  }
  if (!dialog.fixed || dialog.outsidePx <= DIALOG_TOLERANCE_PX) return opensEmpty(state);
  return [
    ...opensEmpty(state),
    {
      title: `${state.label}: the dialog ${dialog.selector} does not fit the viewport`,
      description: `It is fixed in place and passes the ${String(state.capture.layout.viewportWidth)} px viewport by ${String(dialog.outsidePx)} px, so part of it cannot be reached.`,
      recommendation:
        'Limit the dialog to the viewport with max-width and max-height, and let its content scroll.',
      evidence: [note(`${dialog.selector}: ${String(dialog.outsidePx)} px outside`)],
    },
  ];
}

/** `visual.dialogs-fit`: each dialog opens, with content, within the viewport, without defects. */
export function analyzeDialogsFit(run: StatesRun, pageType?: PageType): Analysis {
  return judgeStates(STATE_CHECKS.dialogsFit, run, pageType, {
    measured: 'dialogs checked',
    problemsOf: (state, added) => [...dialogProblems(state), ...added],
  });
}

/** `visual.dialogs-close`: Escape closes each dialog (WAI-ARIA APG, Dialog (Modal) Pattern). */
export function analyzeDialogsClose(run: StatesRun): Analysis {
  const states = run.states.filter((s) => s.dialog);
  const none =
    states.length === 0 && run.states.length > 0
      ? { none: { applies: false, reason: 'no dialog opened, so none could be closed' } }
      : {};
  const opened = { ...run, states, ...none };
  return judgeStates(STATE_CHECKS.dialogsClose, opened, undefined, {
    measured: 'dialogs opened',
    problemsOf: (state) => {
      const closedBy = state.dialog?.closedBy;
      if (closedBy === 'escape' || closedBy === undefined) return [];
      const stuck = closedBy === 'none';
      return [
        {
          title: stuck
            ? `${state.label}: the dialog cannot be closed`
            : `${state.label}: Escape does not close the dialog`,
          description: stuck
            ? 'Neither Escape nor a close button inside it closed the dialog, so it keeps the page out of reach.'
            : 'Escape left the dialog open; only its close button closed it.',
          recommendation: 'Close the dialog on Escape, and return focus to the control that opened it.',
          evidence: [note(state.dialog?.selector ?? state.label)],
          ...(stuck ? { severity: 'major' as const } : {}),
        },
      ];
    },
  });
}

/** `visual.search-renders`: what typing shows, and whether it makes the page scroll sideways. */
export function analyzeSearchStates(run: StatesRun, pageType?: PageType): Analysis {
  return judgeStates(STATE_CHECKS.search, run, pageType, {
    measured: 'terms checked',
    problemsOf: (state, added) => {
      const wider = overflowPx(state.capture.layout) > overflowPx(run.before.layout);
      const overflow = wider
        ? overflowProblems(state.capture.layout).map((p) => ({ ...p, title: `${state.label}: ${p.title}` }))
        : [];
      return [...added, ...overflow];
    },
  });
}
