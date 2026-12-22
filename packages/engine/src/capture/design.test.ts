/**
 * How a page's looks are measured, with a real browser (ADR-0043): a page of
 * today earns full points on every criterion, and one of 1998 falls short on
 * every one it lets be measured, on the computer and on the phone.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { analyzeDesign } from '../analyzers/design.ts';
import { BrowserPool } from '../browser/browser-pool.ts';
import { SHOWCASE } from '../browser/devices.ts';
import { DESIGN_CHECKS, DESIGN_SCORE } from '../checks/design.ts';
import { designGrade } from '../judge/score.ts';
import { Redactor } from '../safety/redaction.ts';
import type { Capture } from '../schemas/capture.ts';
import type { AgentResult } from '../schemas/contract.ts';
import { FixtureSite } from '../testing/fixture-site.ts';
import { IDLE_MACHINE } from '../testing/idle-machine.ts';
import { Captures, createCapturer } from './captures.ts';
import { TargetLoads } from './politeness.ts';

let site: FixtureSite;
let pool: BrowserPool;

beforeAll(async () => {
  site = await FixtureSite.start();
  pool = await BrowserPool.start({ allowLocal: true, machine: IDLE_MACHINE });
  await pool.warmUp('chromium');
});
afterAll(async () => {
  await pool.close();
  await site.close();
});

/** Each page's captures, taken once: the tests read them, they do not load the page again. */
const taken = new Map<string, Promise<Capture[]>>();
const shown = (path: string) => taken.get(path) ?? taken.set(path, take(path)).get(path) ?? take(path);

/** The page on the computer and the phone, with the pictures a designer's review asks for. */
async function take(path: string): Promise<Capture[]> {
  const captures = new Captures({
    url: site.url(path),
    loads: new TargetLoads(),
    redactor: new Redactor(),
    take: createCapturer(pool),
    pictures: true,
  });
  await Promise.all(SHOWCASE.map((id) => captures.device(id)));
  return captures.showcase();
}

const reportsOf = (capture: Capture) => DESIGN_CHECKS.map((check) => analyzeDesign(check, capture).report);
/** Points per criterion, those with nothing to measure left out. */
const pointsOn = (capture: Capture) =>
  Object.fromEntries(
    reportsOf(capture).flatMap(({ checkId, measurements }) => {
      const points = measurements?.find((m) => m.name === DESIGN_SCORE)?.value;
      return points === undefined ? [] : [[checkId, points]];
    }),
  );
const gradeOf = (captures: readonly Capture[]) =>
  designGrade([{ checks: captures.flatMap(reportsOf) } as unknown as AgentResult]);

describe('measuring a design', { timeout: 60_000 }, () => {
  it('gives a page of today full points on every criterion, on both devices', async () => {
    const captures = await shown('/design-current.html');
    expect(captures.map((c) => c.device)).toEqual([...SHOWCASE]);
    for (const capture of captures) {
      const short = Object.entries(pointsOn(capture)).filter(([, points]) => points < 100);
      expect(short, capture.device).toEqual([]);
      expect(reportsOf(capture).every((r) => r.status === 'passed')).toBe(true);
    }
    expect(gradeOf(captures)).toMatchObject({ score: 100, grade: 'A' });
  });

  it('reads the same page inside a web component the same way', async () => {
    const plain = await shown('/design-current.html');
    const component = await shown('/design-component.html');
    expect(component.map((c) => c.design)).toEqual(plain.map((c) => c.design));
  });

  it('sees a button of the opposite color on a colored page, and not one of a close color', async () => {
    const pointsFor = async (path: string) =>
      (await shown(path)).map((capture) => pointsOn(capture)['visual.main-action']);
    expect(await pointsFor('/design-tinted-action.html')).toEqual([100, 100]);
    expect(await pointsFor('/design-tinted-action.html?alike')).toEqual([0, 0]);
  });

  it('finds a page of 1998 short on every criterion, and grades it F', async () => {
    const captures = await shown('/design-dated.html');
    const [desktop, phone] = captures.map(pointsOn);
    expect(Object.keys(desktop ?? {})).toEqual(DESIGN_CHECKS.map((c) => c.id));
    const passing = Object.keys(desktop ?? {}).filter(
      (id) => Math.min(desktop?.[id] ?? 100, phone?.[id] ?? 100) >= 80,
    );
    expect(passing).toEqual([]);
    expect(gradeOf(captures).score).toBeLessThan(5);
  });

  it('says what it measured and why it went to review, and never calls it a defect', async () => {
    const [desktop] = await shown('/design-dated.html');
    if (!desktop) throw new Error('no capture');
    const check = DESIGN_CHECKS.find((c) => c.id === 'visual.typeface');
    if (!check) throw new Error('no such criterion');
    const { report, findings } = analyzeDesign(check, desktop);
    expect(findings).toEqual([]);
    expect(report.status).toBe('review');
    expect(report.reason).toMatch(/^text in the browser's font: \d+(\.\d)? %$/);
    expect(report.measurements?.map((m) => m.unit)).toEqual(['%', 'points']);
  });

  it('names an example of what falls short, by what it says on the page, and none of what is fine', async () => {
    const [desktop] = await shown('/design-dated.html');
    if (!desktop) throw new Error('no capture');
    const named = Object.fromEntries(
      reportsOf(desktop).flatMap(({ checkId, examples }) => (examples ? [[checkId, examples]] : [])),
    );
    expect(Object.keys(named)).toEqual(
      expect.arrayContaining(['visual.link-color', 'visual.legibility', 'visual.text-size']),
    );
    for (const [id, examples] of Object.entries(named)) {
      expect(examples.length, id).toBeLessThanOrEqual(2);
      for (const text of examples) expect(text.length, id).toBeLessThanOrEqual(70);
    }

    const [current] = await shown('/design-current.html');
    // The facts have examples there too, such as the lowest button: they are not problems.
    expect(current?.design?.examples.length).toBeGreaterThan(0);
    expect(current && reportsOf(current).filter((r) => r.examples)).toEqual([]);
  });

  it('takes the first screens as light images when a review asks for them', async () => {
    const [desktop, phone] = await shown('/design-current.html');
    for (const { firstScreen } of [desktop, phone].filter((c) => c !== undefined)) {
      expect(firstScreen?.subarray(8, 12).toString('latin1')).toBe('WEBP');
      expect(firstScreen?.length).toBeLessThan(200_000);
    }
  });
});
