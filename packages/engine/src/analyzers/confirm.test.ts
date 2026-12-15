/** Confirmation by reproduction, on stored captures: no browser needed (ADR-0018). */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { CaptureOutcome } from '../capture/captures.ts';
import { Capture } from '../schemas/capture.ts';
import { confirmByReproduction, NOT_REPRODUCED, REPRODUCED } from './confirm.ts';
import { analyzeConsoleErrors } from './console-errors.ts';

const stored = (name: string) =>
  Capture.parse(
    JSON.parse(readFileSync(new URL(`../../../../fixtures/captures/${name}.json`, import.meta.url), 'utf8')),
  );

const defects = stored('defects-desktop');
const first = analyzeConsoleErrors(defects);
const asB = (capture: Capture): CaptureOutcome => ({ capture: { ...capture, id: 'B' } });

function confirm(outcome: CaptureOutcome, budget = 1) {
  let left = budget;
  const reproduce = vi.fn(() => Promise.resolve(outcome));
  const followUp = vi.fn(() => left-- > 0);
  const result = confirmByReproduction(first, analyzeConsoleErrors, { reproduce, followUp });
  return { result, reproduce, followUp };
}

describe('confirmByReproduction', () => {
  it('confirms every finding seen again on capture B, and keeps both loads measured', async () => {
    const { result } = confirm(asB(defects));
    const { report, findings } = await result;

    expect(report.confidence).toBe('confirmed');
    expect(findings.every((f) => f.confidence === 'confirmed' && f.description.endsWith(REPRODUCED))).toBe(
      true,
    );
    expect(report.measurements?.map((m) => m.capture)).toEqual(['A', 'B']);
  });

  it('keeps a finding that did not happen again possible, says it comes and goes, and rates the check likely', async () => {
    const once = { ...defects, pageErrors: [] };
    const { report, findings } = await confirm(asB(once)).result;

    expect(report.confidence).toBe('likely');
    expect(findings.map((f) => [f.confidence, f.description.endsWith(NOT_REPRODUCED)])).toEqual([
      ['possible', true],
      ['confirmed', false],
    ]);
  });

  it('takes no capture B when the follow-up budget is spent, and changes nothing', async () => {
    const { result, reproduce, followUp } = confirm(asB(defects), 0);

    await expect(result).resolves.toEqual(first);
    expect(followUp).toHaveBeenCalledOnce();
    expect(reproduce).not.toHaveBeenCalled();
  });

  it('spends no follow-up on a check without findings', async () => {
    const clean = analyzeConsoleErrors(stored('clean-desktop'));
    const followUp = vi.fn(() => true);
    const reproduce = vi.fn(() => Promise.resolve(asB(defects)));

    await expect(confirmByReproduction(clean, analyzeConsoleErrors, { reproduce, followUp })).resolves.toBe(
      clean,
    );
    expect(followUp).not.toHaveBeenCalled();
  });

  it.each([
    ['capture B is unavailable', { unavailable: 'no new loads: the site answered 429 twice' }],
    [
      'capture B met an obstacle',
      asB({ ...defects, blocked: { kind: 'bot-challenge', reason: 'a challenge' } }),
    ],
    ['capture B is of another device', asB({ ...defects, device: 'iphone-15' })],
  ] satisfies [string, CaptureOutcome][])(
    'leaves the first analysis as it is when %s',
    async (_, outcome) => {
      await expect(confirm(outcome).result).resolves.toEqual(first);
    },
  );
});
