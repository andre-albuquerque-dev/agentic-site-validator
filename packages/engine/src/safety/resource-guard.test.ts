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

  it('reports when memory is above the ceiling and the machine has no room to raise it', () => {
    let used = 100 * MiB;
    const guard = new ResourceGuard({ memoryCeilingBytes: 512 * MiB }, { used: () => used, free: () => 0 });
    expect(guard.checkMemory()).toEqual({ ok: true });
    used = 600 * MiB;
    expect(guard.checkMemory()).toEqual({
      ok: false,
      reason: 'memory ceiling reached: 600 MiB used, limit 512 MiB',
    });
  });

  it('raises the ceiling by 30% when free memory covers the increase and the reserve (ADR-0017)', () => {
    let used = 600 * MiB;
    const guard = new ResourceGuard(
      { memoryCeilingBytes: 512 * MiB },
      { used: () => used, free: () => 2 * GiB },
    );
    expect(guard.checkMemory()).toEqual({
      ok: true,
      raised: 'memory ceiling raised by 30% to 666 MiB: 600 MiB used, 2048 MiB free on this machine',
    });
    expect(guard.memoryCeilingBytes).toBe(Math.round(512 * MiB * 1.3));
    used = 800 * MiB;
    expect(guard.checkMemory()).toEqual({
      ok: true,
      raised: 'memory ceiling raised by 30% to 865 MiB: 800 MiB used, 2048 MiB free on this machine',
    });
    used = 1_000 * MiB;
    expect(guard.checkMemory()).toEqual({
      ok: false,
      reason: 'memory ceiling reached: 1000 MiB used, limit 865 MiB',
    });
  });

  it('never raises the ceiling into the reserve the machine keeps', () => {
    const guard = new ResourceGuard(
      { memoryCeilingBytes: 512 * MiB },
      { used: () => 600 * MiB, free: () => GiB + 50 * MiB },
    );
    expect(guard.checkMemory()).toMatchObject({ ok: false });
    expect(guard.memoryCeilingBytes).toBe(512 * MiB);
  });

  it('rejects a limit below one', () => {
    expect(() => new ResourceGuard({ maxParallelAgents: 0 })).toThrow(RangeError);
  });
});
