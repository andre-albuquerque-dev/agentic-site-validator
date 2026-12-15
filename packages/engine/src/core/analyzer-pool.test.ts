/** Tests for analyzers in worker threads (ADR-0020), with real threads. */
import { describe, expect, it } from 'vitest';
import { AdmissionGate } from '../safety/admission-gate.ts';
import { IDLE_MACHINE } from '../testing/idle-machine.ts';
import { AnalyzerPool, analyzerThreads } from './analyzer-pool.ts';

const module = new URL('../testing/analyzers.ts', import.meta.url);

describe('AnalyzerPool', () => {
  it('runs an analyzer off the main thread and returns its result', async () => {
    const pool = new AnalyzerPool();
    await expect(pool.run({ module, name: 'sum' }, [1, 2, 3])).resolves.toEqual({
      total: 6,
      onMainThread: false,
    });
  });

  it('rejects with the analyzer error, or when the export does not exist', async () => {
    const pool = new AnalyzerPool();
    await expect(pool.run({ module, name: 'fail' }, null)).rejects.toThrow('the analyzer broke');
    await expect(pool.run({ module, name: 'missing' }, null)).rejects.toThrow(
      'has no analyzer named missing',
    );
  });

  it('runs at most its threads at once', async () => {
    const pool = new AnalyzerPool({ threads: 1 });
    const started = Date.now();
    let peak = 0;
    const watch = setInterval(() => (peak = Math.max(peak, pool.active)), 5);
    await Promise.all([pool.run({ module, name: 'spin' }, 150), pool.run({ module, name: 'spin' }, 150)]);
    clearInterval(watch);
    expect(peak).toBe(1);
    expect(Date.now() - started).toBeGreaterThanOrEqual(300);
  });

  it('ends a running analysis at once when its signal aborts', async () => {
    const pool = new AnalyzerPool();
    const controller = new AbortController();
    const started = Date.now();
    setTimeout(() => {
      controller.abort(new Error('run cancelled'));
    }, 100);
    await expect(pool.run({ module, name: 'spin' }, 10_000, controller.signal)).rejects.toThrow(
      'run cancelled',
    );
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(pool.active).toBe(0);
  });

  it('waits for the machine through an admission gate', async () => {
    const gate = new AdmissionGate({ ...IDLE_MACHINE, cpuPercent: () => 99, pollMs: 1 });
    const held = await gate.admit();
    const pool = new AnalyzerPool({ gate });
    let done = false;
    const run = pool.run<{ total: number }>({ module, name: 'sum' }, [2]).then((r) => ((done = true), r));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(done).toBe(false);
    held.release();
    await expect(run).resolves.toMatchObject({ total: 2 });
  });

  it('keeps one core for the engine and uses two threads at most', () => {
    expect([1, 2, 3, 12].map((cores) => analyzerThreads(cores))).toEqual([1, 1, 2, 2]);
  });
});
