/**
 * Golden tests: the interactive checks of the visual agent on captures,
 * without a browser (ADR-0018). Each state is the stored capture with the
 * texts it shows replaced, so the rules are checked at their edges: a defect
 * belongs to the first state that showed it, a panel that stays hidden is not
 * one that opens empty, a dialog may pass the viewport by a rounding pixel,
 * and each way a dialog closes has its result.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Capture, type CaptureData } from '../schemas/capture.ts';
import {
  addedDefects,
  analyzeDialogsClose,
  analyzeDialogsFit,
  analyzePanels,
  analyzeSearchStates,
  analyzeSlides,
  DIALOG_TOLERANCE_PX,
  type OpenedState,
  type StatesRun,
} from './visual-states.ts';

const stored = Capture.parse(
  JSON.parse(
    readFileSync(new URL('../../../../fixtures/captures/clean-desktop.json', import.meta.url), 'utf8'),
  ),
);

type Text = NonNullable<CaptureData['visual']>['texts'][number];

/** The stored page showing these texts, and as wide as given. */
const page = (texts: Text[] = [], documentWidth = stored.layout.viewportWidth): CaptureData => ({
  ...stored,
  id: 'live:desktop-24',
  layout: { ...stored.layout, images: [], overflow: [], documentWidth },
  visual: { media: [], mediaTotal: 0, texts, clipped: [], covered: [], coveredTested: 0, prices: [] },
});
const text = (selector: string, shown: string): Text => ({
  text: shown,
  selector,
  context: 'other',
  blockChars: shown.length,
});
const state = (label: string, extra: Partial<OpenedState> = {}, texts: Text[] = []): OpenedState => ({
  label,
  capture: page(texts),
  ...extra,
});
const run = (states: OpenedState[], before = page()): StatesRun => ({ before, states });
const titles = (analysis: { findings: { title: string; severity: string }[] }) =>
  analysis.findings.map((f) => `${f.severity}: ${f.title}`);

const UNDEFINED = text('#price', 'Price: undefined');
const DIALOG = { selector: '#d', path: '#d', shown: true, chars: 20, media: 0, outsidePx: 0, fixed: true };

describe('what an opened state adds', () => {
  it('belongs to the first state that showed it, never to the page before', () => {
    const before = page([text('#old', 'Total: NaN')]);
    const added = addedDefects(
      run(
        [
          state('The section "A"', {}, [text('#old', 'Total: NaN'), UNDEFINED]),
          state('The section "B"', {}, [text('#old', 'Total: NaN'), UNDEFINED]),
        ],
        before,
      ),
    );
    expect(added.map((problems) => problems.map((p) => p.title))).toEqual([
      ['The section "A": #price shows a value the code never rendered'],
      [],
    ]);
  });

  it('judges slides by what they add, and counts the slides checked', () => {
    const analysis = analyzeSlides(
      run([state('Slide 2 of #hero', {}, [UNDEFINED]), state('Slide 3 of #hero')]),
    );
    expect(analysis.report.status).toBe('failed');
    expect(titles(analysis)).toEqual([
      'major: Slide 2 of #hero: #price shows a value the code never rendered',
    ]);
    expect(analysis.report.measurements?.[0]).toMatchObject({ name: 'slides checked', value: 2 });
  });
});

describe('panels', () => {
  it('tells a panel that stays hidden from one that opens empty, and passes one with only an image', () => {
    const analysis = analyzePanels(
      run([
        state('The tab "A"', { content: { shown: false, chars: 0, media: 0 } }),
        state('The tab "B"', { content: { shown: true, chars: 0, media: 0 } }),
        state('The tab "C"', { content: { shown: true, chars: 0, media: 1 } }),
        state('The tab "D"'),
      ]),
    );
    expect(titles(analysis)).toEqual(['major: The tab "A" does not open', 'major: The tab "B" opens empty']);
  });

  it('is not applicable when nothing shows to open, and inconclusive when the executor opened nothing', () => {
    const none = { applies: false, reason: 'no tab or closed accordion section shows' };
    expect(analyzePanels({ ...run([]), none }).report).toMatchObject({
      status: 'not-applicable',
      reason: none.reason,
    });
    const refused = { applies: true, reason: 'the executor did not act: inside a form' };
    expect(analyzePanels({ ...run([]), none: refused }).report).toMatchObject({
      status: 'inconclusive',
      reason: refused.reason,
    });
  });
});

describe('dialogs', () => {
  const opened = (
    label: string,
    dialog: Partial<typeof DIALOG> & { closedBy?: 'escape' | 'button' | 'none' },
  ) => state(label, { dialog: { ...DIALOG, closedBy: 'escape', ...dialog } });

  it('lets a fixed dialog pass the viewport by a rounding pixel, not more, and a dialog that scrolls by any amount', () => {
    const analysis = analyzeDialogsFit(
      run([
        opened('The dialog of "A"', { outsidePx: DIALOG_TOLERANCE_PX }),
        opened('The dialog of "B"', { outsidePx: DIALOG_TOLERANCE_PX + 1 }),
        opened('The dialog of "C"', { outsidePx: 400, fixed: false }),
      ]),
    );
    expect(titles(analysis)).toEqual(['major: The dialog of "B": the dialog #d does not fit the viewport']);
  });

  it('reports a control that opens no dialog, and a dialog with nothing in it', () => {
    const analysis = analyzeDialogsFit(
      run([state('The dialog of "A"'), opened('The dialog of "B"', { chars: 0, media: 0 })]),
    );
    expect(titles(analysis)).toEqual([
      'major: The dialog of "A" opens no dialog',
      'major: The dialog of "B" opens empty',
    ]);
  });

  it('passes Escape, flags a dialog only its button closes, and one nothing closes as major', () => {
    const analysis = analyzeDialogsClose(
      run([
        opened('The dialog of "A"', { closedBy: 'escape' }),
        opened('The dialog of "B"', { closedBy: 'button' }),
        opened('The dialog of "C"', { closedBy: 'none' }),
      ]),
    );
    expect(titles(analysis)).toEqual([
      'minor: The dialog of "B": Escape does not close the dialog',
      'major: The dialog of "C": the dialog cannot be closed',
    ]);
    expect(analysis.report.measurements?.[0]).toMatchObject({ name: 'dialogs opened', value: 3 });
  });

  it('keeps the reason when the page has no control that opens a dialog', () => {
    const none = { applies: false, reason: 'no control that opens a dialog shows' };
    expect(analyzeDialogsClose({ ...run([]), none }).report).toMatchObject({
      status: 'not-applicable',
      reason: none.reason,
    });
  });

  it('does not judge closing when no dialog opened', () => {
    expect(analyzeDialogsClose(run([state('The dialog of "A"')])).report).toMatchObject({
      status: 'not-applicable',
      reason: 'no dialog opened, so none could be closed',
    });
  });
});

describe('search', () => {
  it('reports the sideways scroll a typed term causes, and not one the page had before', () => {
    const wide = (label: string): OpenedState => ({
      label,
      capture: page([], stored.layout.viewportWidth + 80),
    });
    const caused = analyzeSearchStates(run([wide('Searching "home"')]));
    expect(titles(caused)).toEqual(['major: Searching "home": The page scrolls sideways']);
    const already = analyzeSearchStates(
      run([wide('Searching "home"')], page([], stored.layout.viewportWidth + 80)),
    );
    expect(already.report.status).toBe('passed');
  });
});
