import { describe, expect, it } from 'vitest';
import { abortable } from './abortable.ts';
import { escalate, formatDuration } from './capacity.ts';
import { Semaphore } from './semaphore.ts';
import { clip } from './text.ts';

describe('capacity escalation (ADR-0017)', () => {
  it('raises a limit by 30% per escalation, compounding', () => {
    expect([0, 1, 2].map((level) => escalate(60_000, level))).toEqual([60_000, 78_000, 101_400]);
  });

  it('formats durations for people', () => {
    expect([850, 60_000, 101_400].map(formatDuration)).toEqual(['850 ms', '60 s', '101.4 s']);
  });
});

describe('abortable', () => {
  it('rejects with the given reason when the signal aborts, even if the work never settles', async () => {
    const controller = new AbortController();
    const pending = abortable(new Promise(() => undefined), controller.signal, () => new Error('time is up'));
    controller.abort();
    await expect(pending).rejects.toThrow('time is up');
  });

  it('settles with the work when it finishes first', async () => {
    await expect(
      abortable(Promise.resolve(42), new AbortController().signal, () => new Error('no')),
    ).resolves.toBe(42);
  });
});

describe('Semaphore', () => {
  it('drops a waiter whose signal aborts, and hands the slot to the next one', async () => {
    const slots = new Semaphore(1);
    const gate = Promise.withResolvers<undefined>();
    const holder = slots.run(() => gate.promise);
    const controller = new AbortController();
    const abandoned = slots.run(() => Promise.resolve('abandoned'), controller.signal);
    const next = slots.run(() => Promise.resolve('next'));
    controller.abort(new Error('gave up waiting'));
    await expect(abandoned).rejects.toThrow('gave up waiting');
    gate.resolve(undefined);
    await holder;
    await expect(next).resolves.toBe('next');
    expect(slots.active).toBe(0);
  });

  it('refuses to queue when the signal has already aborted', async () => {
    const slots = new Semaphore(1);
    const holder = slots.run(() => new Promise<void>((resolve) => setTimeout(resolve, 10)));
    await expect(slots.run(() => Promise.resolve(1), AbortSignal.abort(new Error('late')))).rejects.toThrow(
      'late',
    );
    await holder;
    expect(slots.active).toBe(0);
  });
});

describe('clip', () => {
  it('returns text that fits as it is', () => {
    expect(clip('short title', 20)).toBe('short title');
  });

  it('cuts at the last word that fits, with an ellipsis, within the limit', () => {
    const cut = clip('Hydration failed because the initial UI does not match', 30);
    expect(cut).toBe('Hydration failed because the…');
    expect(cut.length).toBeLessThanOrEqual(30);
  });

  it('cuts inside a word longer than half the limit', () => {
    expect(clip('Uncaught https://cdn.example/a/very/long/path/to/a/script.js', 24)).toBe(
      'Uncaught https://cdn.ex…',
    );
  });
});
