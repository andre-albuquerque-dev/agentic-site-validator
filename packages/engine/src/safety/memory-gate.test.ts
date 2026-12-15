/** Unit tests for admission by the machine's free memory. */
import { describe, expect, it } from 'vitest';
import { MemoryGate } from './memory-gate.ts';

const GiB = 1024 ** 3;
const MiB = 1024 ** 2;

describe('MemoryGate', () => {
  it('admits at once while the reserve is free', async () => {
    const gate = new MemoryGate({ free: () => 2 * GiB, pollMs: 1 });
    await gate.admit();
    await expect(gate.admit()).resolves.toEqual(
      expect.objectContaining({ waitedMs: 0, freeBytes: 2 * GiB, belowReserve: false }),
    );
    expect(gate.admitted).toBe(2);
  });

  it('admits the first piece of work below the reserve, and makes the next wait for memory', async () => {
    let free = 100 * MiB;
    let reads = 0;
    const gate = new MemoryGate({ free: () => (++reads >= 5 ? (free = 2 * GiB) : free), pollMs: 1 });
    await expect(gate.admit()).resolves.toMatchObject({ belowReserve: true });
    const next = await gate.admit();
    expect(reads).toBe(5);
    expect(next).toMatchObject({ freeBytes: 2 * GiB, belowReserve: false });
  });

  it('lets the next piece of work start below the reserve once the running one is released', async () => {
    const gate = new MemoryGate({ free: () => 0, pollMs: 1 });
    const first = await gate.admit();
    setTimeout(first.release, 5);
    await expect(gate.admit()).resolves.toMatchObject({ freeBytes: 0, belowReserve: true });
    expect(gate.admitted).toBe(1);
  });

  it('never lets waiting work block itself: tasks waiting together take turns', async () => {
    const gate = new MemoryGate({ free: () => 0, pollMs: 1 });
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
    const gate = new MemoryGate({ free: () => 2 * GiB });
    await expect(gate.run(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    const { release } = await gate.admit();
    release();
    release();
    expect(gate.admitted).toBe(0);
  });

  it('stops waiting when the signal aborts', async () => {
    const gate = new MemoryGate({ free: () => 0, pollMs: 1 });
    await gate.admit();
    const controller = new AbortController();
    setTimeout(() => {
      controller.abort(new Error('run cancelled'));
    }, 5);
    await expect(gate.admit(controller.signal)).rejects.toThrow('run cancelled');
    expect(gate.admitted).toBe(1);
  });

  it('notes a wait or a start below the reserve, and stays quiet otherwise', () => {
    const gate = new MemoryGate({ reserveBytes: GiB });
    expect(gate.describe({ waitedMs: 0, freeBytes: 2 * GiB, belowReserve: false }, 'agent')).toBeUndefined();
    expect(gate.describe({ waitedMs: 4200, freeBytes: 1.5 * GiB, belowReserve: false }, 'agent')).toBe(
      'waited 4.2 s for free memory: 1536 MiB free, keeps 1024 MiB',
    );
    expect(gate.describe({ waitedMs: 0, freeBytes: 600 * MiB, belowReserve: true }, 'agent')).toBe(
      'started with 600 MiB free, below the reserve (keeps 1024 MiB), because no other agent was running',
    );
  });
});
