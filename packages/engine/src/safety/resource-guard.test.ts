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

  it('frees the slot when a task fails', async () => {
    const guard = new ResourceGuard({ maxParallelAgents: 1 });
    await expect(guard.run(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    await expect(guard.run(() => Promise.resolve('next'))).resolves.toBe('next');
  });

  it('reports when memory is above the ceiling', () => {
    let used = 100 * 1024 ** 2;
    const guard = new ResourceGuard({ memoryCeilingBytes: 512 * 1024 ** 2 }, () => used);
    expect(guard.checkMemory()).toEqual({ ok: true });
    used = 600 * 1024 ** 2;
    expect(guard.checkMemory()).toEqual({
      ok: false,
      reason: 'memory ceiling reached: 600 MiB used, limit 512 MiB',
    });
  });

  it('rejects a limit below one', () => {
    expect(() => new ResourceGuard({ maxParallelAgents: 0 })).toThrow(RangeError);
  });
});
