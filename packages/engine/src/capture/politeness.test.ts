/** Unit tests for politeness toward the target (ADR-0018, sections 3 and 4), on a fake clock. */
import { describe, expect, it } from 'vitest';
import { LoadsStoppedError, retryAfterMs, SLOWED_DOWN, TargetLoads, type LoadOutcome } from './politeness.ts';

/** A clock that only moves when the gate sleeps, so waits are exact. */
function fakeTime() {
  let now = 1_000_000;
  const slept: number[] = [];
  return {
    now: () => now,
    sleep: (ms: number) => {
      slept.push(ms);
      now += ms;
      return Promise.resolve();
    },
    slept,
  };
}

const ok: LoadOutcome = { status: 200 };

describe('TargetLoads', () => {
  it('keeps at least 250 ms between the starts of two loads', async () => {
    const time = fakeTime();
    const loads = new TargetLoads(time);
    await loads.run(() => Promise.resolve(ok));
    await loads.run(() => Promise.resolve(ok));
    await loads.run(() => Promise.resolve(ok));
    expect(time.slept).toEqual([250, 250]);
    expect(loads.loads).toBe(3);
  });

  it('runs at most two loads at once', async () => {
    const loads = new TargetLoads({ sleep: () => Promise.resolve() });
    let running = 0;
    let peak = 0;
    const load = async () => {
      peak = Math.max(peak, ++running);
      await new Promise((resolve) => setTimeout(resolve, 10));
      running--;
      return ok;
    };
    await Promise.all([load, load, load, load].map((l) => loads.run(l)));
    expect(peak).toBe(2);
  });

  it('gives the turn to the next load once a page settled, while its reading goes on', async () => {
    const loads = new TargetLoads({ sleep: () => Promise.resolve() });
    const order: string[] = [];
    let read: () => void = () => undefined;
    const reading = new Promise<void>((resolve) => (read = resolve));
    const long = (name: string) =>
      loads.run(async (settled) => {
        order.push(`${name} loads`);
        settled(ok);
        await reading;
        order.push(`${name} read`);
        return ok;
      });
    const first = [long('a'), long('b')];
    await loads.run(() => {
      order.push('c loads');
      return Promise.resolve(ok);
    });
    read();
    await Promise.all(first);
    expect(order).toEqual(['a loads', 'b loads', 'c loads', 'a read', 'b read']);
    expect(loads.loads).toBe(3);
  });

  it('counts an answer once, and passes on an error that comes after the page settled', async () => {
    const loads = new TargetLoads({ sleep: () => Promise.resolve() });
    const slow = { status: 429 };
    await loads.run((settled) => {
      settled(slow);
      return Promise.resolve(slow);
    });
    expect(loads.stopped).toBeUndefined();
    const failed = loads.run((settled) => {
      settled(ok);
      return Promise.reject(new Error('the page closed'));
    });
    await expect(failed).rejects.toThrow('the page closed');
  });

  it("waits for a 429's Retry-After before the next load, and stops new loads at the second", async () => {
    const time = fakeTime();
    const loads = new TargetLoads(time);
    await loads.run(() => Promise.resolve({ status: 429, retryAfter: '7' }));
    await loads.run(() => Promise.resolve({ status: 503 }));
    expect(time.slept).toEqual([7_000]);
    expect(loads.stopped).toBe(SLOWED_DOWN);
    await expect(loads.run(() => Promise.resolve(ok))).rejects.toThrow(LoadsStoppedError);
    expect(loads.loads).toBe(2);
  });

  it("counts reconnaissance's own load and its answer", async () => {
    const time = fakeTime();
    const loads = new TargetLoads(time);
    loads.record({ status: 429 });
    await loads.run(() => Promise.resolve(ok));
    expect(time.slept).toEqual([5_000]);
    expect(loads.loads).toBe(2);
  });

  it('stops new loads after two blocked loads in a row, but not after two apart', async () => {
    const loads = new TargetLoads({ sleep: () => Promise.resolve() });
    const blocked = { status: 200, blocked: { kind: 'bot-challenge', reason: 'a challenge page' } };
    await loads.run(() => Promise.resolve(blocked));
    await loads.run(() => Promise.resolve(ok));
    await loads.run(() => Promise.resolve(blocked));
    expect(loads.stopped).toBeUndefined();
    await loads.run(() => Promise.resolve(blocked));
    expect(loads.stopped).toBe('two loads in a row met an obstacle (bot-challenge: a challenge page)');
  });

  it('stops waiting when the run is cancelled', async () => {
    const loads = new TargetLoads();
    loads.record({ status: 429, retryAfter: '30' });
    const controller = new AbortController();
    setTimeout(() => {
      controller.abort(new Error('run cancelled'));
    }, 5);
    await expect(loads.run(() => Promise.resolve(ok), controller.signal)).rejects.toThrow('run cancelled');
  });
});

describe('retryAfterMs', () => {
  const now = Date.parse('2026-12-15T12:00:00Z');

  it('reads delay-seconds and HTTP dates, within 0 to 30 s', () => {
    expect(retryAfterMs('12', now)).toBe(12_000);
    expect(retryAfterMs('Tue, 15 Dec 2026 12:00:20 GMT', now)).toBe(20_000);
    expect(retryAfterMs('3600', now)).toBe(30_000);
    expect(retryAfterMs('Tue, 15 Dec 2026 11:00:00 GMT', now)).toBe(0);
  });

  it('waits 5 s without a usable header', () => {
    expect(retryAfterMs(undefined, now)).toBe(5_000);
    expect(retryAfterMs('soon', now)).toBe(5_000);
  });
});
