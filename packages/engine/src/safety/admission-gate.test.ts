/** Unit tests for admission by what the machine can take (ADR-0020), with injected measurements. */
import { describe, expect, it } from 'vitest';
import { AdmissionGate, type Admission, type AdmissionGateOptions } from './admission-gate.ts';
import { cpuPercentBetween } from './machine-load.ts';

const GiB = 1024 ** 3;
const MiB = 1024 ** 2;

/** A machine with room to spare, unless a test says otherwise. */
const gateWith = (options: AdmissionGateOptions = {}) =>
  new AdmissionGate({
    free: () => 2 * GiB,
    cpuPercent: () => 10,
    eventLoopP99Ms: () => 5,
    pollMs: 1,
    ...options,
  });

/** A reading that is busy until the `n`th read, then idle. */
const busyUntil = (n: number, busy: number, idle: number) => {
  let reads = 0;
  return () => (++reads >= n ? idle : busy);
};

const quiet: Admission = {
  waitedMs: 0,
  readings: { freeBytes: 2 * GiB, cpuPercent: 10, eventLoopP99Ms: 5 },
  waitedFor: [],
  over: [],
};

describe('AdmissionGate', () => {
  it('admits at once while every gate has room', async () => {
    const gate = gateWith();
    await gate.admit();
    await expect(gate.admit()).resolves.toEqual(
      expect.objectContaining({ waitedMs: 0, waitedFor: [], over: [] }),
    );
    expect(gate.admitted).toBe(2);
  });

  it.each([
    ['memory', { free: busyUntil(5, 100 * MiB, 2 * GiB) }],
    ['cpu', { cpuPercent: busyUntil(5, 97, 40) }],
    ['event-loop', { eventLoopP99Ms: busyUntil(5, 250, 20) }],
  ] as const)('makes new work wait while the %s gate is past its threshold', async (gateId, probe) => {
    const gate = gateWith(probe);
    await expect(gate.admit()).resolves.toMatchObject({ over: [gateId] });
    const next = await gate.admit();
    expect(next).toMatchObject({ waitedFor: [gateId], over: [] });
    expect(gate.admitted).toBe(2);
  });

  it('admits while a measurement is not taken yet, so the first work of a run never waits for it', async () => {
    const gate = gateWith({ cpuPercent: () => undefined, eventLoopP99Ms: () => undefined });
    await gate.admit();
    await expect(gate.admit()).resolves.toMatchObject({ waitedMs: 0, over: [] });
  });

  it('lets the next piece of work start past the thresholds once the running one is released', async () => {
    const gate = gateWith({ free: () => 0, cpuPercent: () => 100 });
    const first = await gate.admit();
    setTimeout(first.release, 5);
    await expect(gate.admit()).resolves.toMatchObject({ over: ['memory', 'cpu'] });
    expect(gate.admitted).toBe(1);
  });

  it('never lets waiting work block itself: tasks waiting together take turns', async () => {
    const gate = gateWith({ cpuPercent: () => 100 });
    let running = 0;
    let peak = 0;
    const task = () =>
      gate.run(async () => {
        peak = Math.max(peak, ++running);
        await new Promise((resolve) => setTimeout(resolve, 3));
        running--;
      });
    await Promise.all([task(), task(), task()]);
    expect(peak).toBe(1);
    expect(gate.admitted).toBe(0);
  });

  it('releases an admission when its task fails, and once only', async () => {
    const gate = gateWith();
    await expect(gate.run(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    const { release } = await gate.admit();
    release();
    release();
    expect(gate.admitted).toBe(0);
  });

  it('stops waiting when the signal aborts, and the work never starts', async () => {
    const gate = gateWith({ eventLoopP99Ms: () => 500 });
    await gate.admit();
    const controller = new AbortController();
    setTimeout(() => {
      controller.abort(new Error('run cancelled'));
    }, 5);
    await expect(gate.admit(controller.signal)).rejects.toThrow('run cancelled');
    expect(gate.admitted).toBe(1);
  });

  it('notes each gate that cost a wait or a start past its threshold, and stays quiet otherwise', () => {
    const gate = gateWith({ reserveBytes: GiB });
    expect(gate.describe(quiet, 'agent')).toEqual([]);
    expect(
      gate.describe(
        {
          ...quiet,
          waitedMs: 4200,
          readings: { ...quiet.readings, freeBytes: 1.5 * GiB, cpuPercent: 72 },
          waitedFor: ['memory', 'cpu'],
        },
        'agent',
      ),
    ).toEqual([
      { gate: 'memory', note: 'waited 4.2 s for free memory: 1536 MiB free, keeps 1024 MiB' },
      { gate: 'cpu', note: 'waited 4.2 s for the CPU: 72% used over the last 2 s, limit 90%' },
    ]);
    expect(
      gate.describe(
        {
          ...quiet,
          readings: { freeBytes: 600 * MiB, cpuPercent: 10, eventLoopP99Ms: 180 },
          over: ['memory', 'event-loop'],
        },
        'browser context',
      ),
    ).toEqual([
      {
        gate: 'memory',
        note: 'started with 600 MiB free, below the reserve (keeps 1024 MiB), because no other browser context was running',
      },
      {
        gate: 'event-loop',
        note: "started with the engine's event loop at a p99 delay of 180 ms, above the limit of 100 ms, because no other browser context was running",
      },
    ]);
  });
});

describe('cpuPercentBetween', () => {
  it('measures the busy share of the CPU time that passed', () => {
    expect(cpuPercentBetween({ busy: 100, total: 400 }, { busy: 400, total: 800 })).toBe(75);
  });

  it('is unknown when no CPU time passed', () => {
    expect(cpuPercentBetween({ busy: 5, total: 10 }, { busy: 5, total: 10 })).toBeUndefined();
  });
});
