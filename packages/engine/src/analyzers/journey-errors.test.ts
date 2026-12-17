import { describe, expect, it } from 'vitest';
import type { PageError } from '../capture/captures.ts';
import type { ActionRecord } from '../scenarios/executor.ts';
import type { JourneyRun } from '../scenarios/journey.ts';
import type { Journey } from '../schemas/contract.ts';
import { markReproduction } from './confirm.ts';
import { analyzeJourneys } from './journey-errors.ts';

const source = { id: 'live:desktop-24', device: 'desktop-24' as const };
const journey: Journey = {
  id: 'journey.open-specs',
  reason: 'the Specs tab sits inside the accordion',
  steps: [
    { action: 'click', role: 'button', name: 'Product details' },
    { action: 'click', role: 'tab', name: 'Specs' },
  ],
};
const done: ActionRecord = { action: 'click', outcome: 'done', detail: 'Product details' };
const exception: PageError = {
  kind: 'exception',
  text: "TypeError: Cannot read properties of undefined (reading 'weight')",
};

const run = (errors: JourneyRun['errors'], actions: ActionRecord[] = [done, done]): JourneyRun => ({
  journey,
  actions,
  errors,
});

describe('analyzeJourneys', () => {
  it('passes journeys that raised no error, and counts the steps done', () => {
    const analysis = analyzeJourneys([run([])], source);
    expect(analysis.report.status).toBe('passed');
    expect(analysis.report.measurements).toEqual([
      { name: 'errors', value: 0, unit: 'count', device: 'desktop-24', capture: 'live:desktop-24' },
      {
        name: 'journey-steps-done',
        value: 2,
        unit: 'count',
        device: 'desktop-24',
        capture: 'live:desktop-24',
      },
    ]);
  });

  it('fails on an error, one finding per distinct message, naming the step that raised it', () => {
    const analysis = analyzeJourneys(
      [
        run([
          { step: 2, error: exception },
          { step: 2, error: exception },
        ]),
      ],
      source,
    );
    expect(analysis.report.status).toBe('failed');
    expect(analysis.findings).toHaveLength(1);
    const [finding] = analysis.findings;
    expect(finding?.title).toBe(`Uncaught exception in journey.open-specs: ${exception.text.slice(0, 80)}`);
    expect(finding?.description).toContain('step 2 (click the tab "Specs")');
    expect(finding?.severity).toBe('major');
    expect(finding?.confidence).toBe('possible');
    expect(analysis.report.measurements?.[0]).toMatchObject({ name: 'errors', value: 1 });
  });

  it('names the first step that raised an error, and keeps titles short and stable', () => {
    const long: PageError = { kind: 'console', text: `Error: ${'x'.repeat(200)}` };
    const analysis = analyzeJourneys(
      [
        run([
          { step: 1, error: long },
          { step: 2, error: long },
        ]),
      ],
      source,
    );
    expect(analysis.findings[0]?.title).toBe(
      `Console error in journey.open-specs: ${long.text.slice(0, 80)}`,
    );
    expect(analysis.findings[0]?.description).toContain('at step 1 (click the button "Product details")');
  });

  it("leaves the browser's request messages to the network agent", () => {
    const network: PageError = {
      kind: 'console',
      text: 'Failed to load resource: the server responded with 404',
    };
    expect(analyzeJourneys([run([{ step: 1, error: network }])], source).report.status).toBe('passed');
  });

  it('is inconclusive when no step was done, with the refusals', () => {
    const refused: ActionRecord = { action: 'click', outcome: 'refused', reason: 'name contains "buy"' };
    const analysis = analyzeJourneys([run([], [refused, { action: 'wait', outcome: 'done' }])], source);
    expect(analysis.report).toMatchObject({
      status: 'inconclusive',
      reason: 'no step of the journeys could be done: name contains "buy"; done',
    });
  });

  it('is inconclusive with no journeys', () => {
    expect(analyzeJourneys([], source).report).toMatchObject({
      status: 'inconclusive',
      reason: 'no step of the journeys could be done: none',
    });
  });

  it('confirms an error the second run raised again, by its stable title', () => {
    const first = analyzeJourneys([run([{ step: 2, error: exception }])], source);
    const again = analyzeJourneys([run([{ step: 2, error: exception }])], source);
    const confirmed = markReproduction(first, again);
    expect(confirmed.findings[0]?.confidence).toBe('confirmed');
    expect(markReproduction(first, analyzeJourneys([run([])], source)).findings[0]?.confidence).toBe(
      'possible',
    );
  });
});
