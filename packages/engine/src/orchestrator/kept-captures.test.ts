import { describe, expect, it, vi } from 'vitest';
import type { CaptureReader, LabOutcome } from '../capture/captures.ts';
import { KeptCaptures } from './kept-captures.ts';

const none = () => Promise.resolve({ unavailable: 'none' });

function setup() {
  const lab = vi.fn<CaptureReader['lab']>(none);
  const live = vi.fn<(id: string) => Promise<unknown>>();
  const base = {
    a: undefined,
    device: none,
    reproduction: none,
    interaction: none,
    interactionReplay: none,
    lab,
    live: live as unknown as CaptureReader['live'],
  };
  return { lab, live, kept: new KeptCaptures(base) };
}

const run = (n: number) => ({ run: { durationMs: n } }) as unknown as LabOutcome;

describe('KeptCaptures', () => {
  it('gives the next attempt the lab runs that finished, in order, and measures only the rest', async () => {
    const { lab, kept } = setup();
    lab.mockResolvedValueOnce(run(1)).mockResolvedValueOnce(run(2)).mockResolvedValueOnce(run(3));
    const first = kept.attempt();
    await first.lab('mobile');
    await first.lab('mobile');
    const second = kept.attempt();
    expect(await second.lab('mobile')).toEqual(run(1));
    expect(await second.lab('mobile')).toEqual(run(2));
    expect(lab).toHaveBeenCalledTimes(2);
    expect(await second.lab('desktop')).toEqual(run(3));
  });

  it('waits for a lab run still going instead of starting another beside it', async () => {
    const { lab, kept } = setup();
    let finish: (outcome: LabOutcome) => void = () => undefined;
    lab.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const [before, after] = [kept.attempt().lab('mobile'), kept.attempt().lab('mobile')];
    finish(run(1));
    expect(await before).toEqual(await after);
    expect(lab).toHaveBeenCalledTimes(1);
  });

  it('measures again what could not be had', async () => {
    const { lab, kept } = setup();
    lab.mockResolvedValueOnce({ unavailable: 'slow' }).mockRejectedValueOnce(new Error('closed'));
    await kept.attempt().lab('mobile');
    await expect(kept.attempt().lab('mobile')).rejects.toThrow('closed');
    lab.mockResolvedValueOnce(run(1));
    expect(await kept.attempt().lab('mobile')).toEqual(run(1));
  });

  it('keeps a finished live session by its name, and never one without a name or a value', async () => {
    const { live, kept } = setup();
    live.mockResolvedValueOnce({ unavailable: 'x' }).mockResolvedValue({ value: 7 });
    const use = () => Promise.resolve(7);
    const ask = (keep?: string) => kept.attempt().live('iphone-17', use, keep ? { keep } : {});
    expect(await ask('recheck')).toEqual({ unavailable: 'x' });
    expect(await ask('recheck')).toEqual({ value: 7 });
    expect(await ask('recheck')).toEqual({ value: 7 });
    expect(live).toHaveBeenCalledTimes(2);
    await ask();
    await ask();
    expect(live).toHaveBeenCalledTimes(4);
  });
});
