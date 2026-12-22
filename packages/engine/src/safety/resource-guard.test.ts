import { describe, expect, it } from 'vitest';
import { ResourceGuard } from './resource-guard.ts';

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
};

describe('ResourceGuard', () => {
  it('never runs more tasks at once than the limit', async () => {
    const guard = new ResourceGuard({ maxParallelAgents: 2 });
    let running = 0;
    let peak = 0;
    const gates = Array.from({ length: 5 }, deferred);
    const tasks = gates.map((gate) =>
      guard.run(async () => {
        running++;
        peak = Math.max(peak, running);
        await gate.promise;
        running--;
      }),
    );
    for (const gate of gates) {
      await Promise.resolve();
      gate.resolve();
    }
    await Promise.all(tasks);
    expect(peak).toBe(2);
    expect(guard.active).toBe(0);
  });

  it('hands a freed slot to a waiting task, not to a newcomer', async () => {
    const guard = new ResourceGuard({ maxParallelAgents: 1 });
    let running = 0;
    let peak = 0;
    const track = async () => {
      running++;
      peak = Math.max(peak, running);
      await Promise.resolve();
      running--;
    };
    const first = guard.run(track);
    const waiter = guard.run(track);
    await first;
    // The first task has finished and the waiter has not resumed yet: a new task arrives now.
    const newcomer = guard.run(track);
    await Promise.all([waiter, newcomer]);
    expect(peak).toBe(1);
  });

  it('frees the slot when a task fails', async () => {
    const guard = new ResourceGuard({ maxParallelAgents: 1 });
    await expect(guard.run(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    await expect(guard.run(() => Promise.resolve('next'))).resolves.toBe('next');
  });

  const MiB = 1024 ** 2;
  const GiB = 1024 ** 3;

  /** A guard whose process holds what `used` says, on a machine with this much free and nothing else busy. */
  const holding = (used: () => number, free: number) =>
    new ResourceGuard(
      { memoryCeilingBytes: 512 * MiB },
      { used, free: () => free, cpuPercent: () => 10, eventLoopP99Ms: () => 5, pollMs: 1 },
    );

  it('starts an agent under the ceiling with nothing to note', async () => {
    const { notes } = await holding(() => 100 * MiB, 2 * GiB).admit();
    expect(notes).toEqual([]);
  });

  it('raises the ceiling by 30% when free memory covers the increase and the reserve (ADR-0017)', async () => {
    let used = 600 * MiB;
    const guard = holding(() => used, 2 * GiB);
    expect((await guard.admit()).notes).toEqual([
      {
        gate: 'ceiling',
        note: 'memory ceiling raised by 30% to 666 MiB: 600 MiB used, 2048 MiB free on this machine',
      },
    ]);
    expect(guard.memoryCeilingBytes).toBe(Math.round(512 * MiB * 1.3));
    used = 800 * MiB;
    expect((await guard.admit()).notes).toEqual([
      {
        gate: 'ceiling',
        note: 'memory ceiling raised by 30% to 865 MiB: 800 MiB used, 2048 MiB free on this machine',
      },
    ]);
  });

  it('never raises the ceiling into the reserve the machine keeps, and starts the last agent all the same', async () => {
    const guard = holding(() => 600 * MiB, GiB + 50 * MiB);
    expect((await guard.admit()).notes).toEqual([
      {
        gate: 'ceiling',
        note: 'started above the memory ceiling (600 MiB used, limit 512 MiB), because no other agent was running',
      },
    ]);
    expect(guard.memoryCeilingBytes).toBe(512 * MiB);
    expect(guard.refusal()).toBeUndefined();
  });

  it('makes an agent wait above the ceiling while another runs, until memory is given back', async () => {
    let used = 100 * MiB;
    const guard = holding(() => used, GiB + 50 * MiB);
    await guard.admit();
    used = 600 * MiB;
    let admitted = false;
    const next = guard.admit().then((admission) => {
      admitted = true;
      return admission;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(admitted).toBe(false);
    used = 300 * MiB;
    expect((await next).notes).toMatchObject([
      {
        gate: 'ceiling',
        note: expect.stringMatching(/^waited .+ for this process to release memory$/) as string,
      },
    ]);
  });

  it('refuses every agent past the highest ceiling it may ever have', () => {
    expect(holding(() => 865 * MiB, 0).refusal()).toBeUndefined();
    expect(holding(() => 900 * MiB, 8 * GiB).refusal()).toBe(
      'memory ceiling reached: 900 MiB used, limit 865 MiB',
    );
  });

  it('rejects a limit below one', () => {
    expect(() => new ResourceGuard({ maxParallelAgents: 0 })).toThrow(RangeError);
  });
});
