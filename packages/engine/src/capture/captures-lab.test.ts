/**
 * Lab runs through the captures store (ADR-0025), without a browser: each run
 * is a load the politeness rules count, a server's refusal slows the next
 * loads down, its text is redacted, and a failure becomes a reason.
 */
import { describe, expect, it } from 'vitest';
import { Redactor } from '../safety/redaction.ts';
import type { LabRun } from '../schemas/lab.ts';
import { Captures } from './captures.ts';
import type { RunLab } from './lab.ts';
import { SLOWED_DOWN, TargetLoads } from './politeness.ts';

const URL_ = 'https://shop.example/';

const labRun = (over: Partial<LabRun> = {}): LabRun => ({
  preset: 'mobile',
  lighthouseVersion: '13.8.0',
  benchmarkIndex: 1500,
  durationMs: 9000,
  metrics: { fcpMs: 900, lcpMs: 1200, tbtMs: 0, cls: 0, speedIndexMs: 1000, score: 100, transferredBytes: 1 },
  chain: [],
  shifts: [],
  longTasks: [],
  savings: [],
  warnings: [],
  ...over,
});

const store = (lab: RunLab | undefined, loads = new TargetLoads({ sleep: () => Promise.resolve() })) =>
  new Captures({ url: URL_, loads, redactor: new Redactor(), lab });

describe('CaptureReader.lab', () => {
  it('runs the preset on the page and counts the run as a load', async () => {
    const asked: string[] = [];
    const loads = new TargetLoads({ sleep: () => Promise.resolve() });
    const outcome = await store(({ url, preset }) => {
      asked.push(`${url} ${preset}`);
      return Promise.resolve(labRun({ preset }));
    }, loads).lab('desktop');
    expect(outcome).toEqual({ run: labRun({ preset: 'desktop' }) });
    expect(asked).toEqual([`${URL_} desktop`]);
    expect(loads.loads).toBe(1);
  });

  it('slows down when Lighthouse reports a refused document, and stops at the second', async () => {
    const loads = new TargetLoads({ sleep: () => Promise.resolve() });
    const refused = () => Promise.resolve(labRun({ error: 'ERRORED_DOCUMENT_REQUEST: Status code: 429.' }));
    await store(refused, loads).lab('mobile');
    await store(refused, loads).lab('mobile');
    expect(loads.stopped).toBe(SLOWED_DOWN);
    expect(await store(refused, loads).lab('mobile')).toEqual({
      unavailable: `no new loads: ${SLOWED_DOWN}`,
    });
  });

  it('redacts what the run carries', async () => {
    const outcome = await store(() =>
      Promise.resolve(
        labRun({ warnings: ['The page at https://shop.example/?email=ana@example.com redirected'] }),
      ),
    ).lab('mobile');
    expect(JSON.stringify(outcome)).not.toContain('ana@example.com');
  });

  it('turns a failure into a reason, and says so when the run has no lab', async () => {
    const broken = await store(() => Promise.reject(new Error('Chrome closed\n at stack'))).lab('mobile');
    expect(broken).toEqual({ unavailable: 'the lab run on mobile failed: Chrome closed' });
    expect(await store(undefined).lab('mobile')).toEqual({
      unavailable: 'this run has no browser for lab runs',
    });
  });

  it('lets a stopped run stop, rather than report it as unavailable', async () => {
    const controller = new AbortController();
    controller.abort();
    const stopped = store(() => Promise.reject(new Error('the lab run stopped'))).lab('mobile', {
      signal: controller.signal,
    });
    await expect(stopped).rejects.toThrow();
  });
});
