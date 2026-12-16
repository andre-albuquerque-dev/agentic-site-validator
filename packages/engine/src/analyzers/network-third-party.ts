/**
 * The network agent's third-party budget (docs/CHECKS.md, Network): what other
 * sites' scripts cost the page, per service, as Lighthouse groups them with
 * the Third Party Web dataset. The judged part is the main thread: a script
 * that runs 50 ms or more at once is a long task, which delays the page's
 * answer to input (W3C Long Animation Frames API). Requests and bytes per
 * service are measured, not judged: no published limit fits every page.
 */
import { requireCheck } from '../checks/catalog.ts';
import type { CaptureData } from '../schemas/capture.ts';
import type { Analysis } from './confirm.ts';
import { conclude, inconclusive, note, obstructed, type Problem } from './conclude.ts';
import { partyOf } from './network-shared.ts';
import { thirdPartyOf } from './third-parties.ts';

const check = requireCheck('network.third-party-main-thread');

/** A task this long or longer is a long task (W3C Long Tasks and Long Animation Frames APIs). */
export const LONG_TASK_MS = 50;

/** `network.third-party-main-thread`: third-party scripts that held the main thread for 50 ms or more at once. */
export function analyzeThirdPartyMainThread(capture: CaptureData): Analysis {
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  if (!capture.scripts) {
    return inconclusive(check, capture, 'the browser did not report script time: only Chromium does');
  }
  const party = partyOf(capture);
  const theirs = capture.scripts.filter((s) => party(s.url) === 'third');
  const long = theirs.filter((s) => s.longestMs >= LONG_TASK_MS);
  const byService = new Map<string, typeof long>();
  for (const script of long) {
    const { name } = thirdPartyOf(script.url);
    byService.set(name, [...(byService.get(name) ?? []), script]);
  }
  const problems = [...byService.entries()].map(([name, scripts]): Problem => ({
    title: `Third-party script holds the main thread for 50 ms or more at once: ${name}`,
    description: `${scripts.map((s) => `${s.url} ran for up to ${String(s.longestMs)} ms at once (${String(s.totalMs)} ms in all)`).join('; ')}. While it runs, the page cannot answer a tap, a click or a key. Lab time on the test machine; slower devices take longer.`,
    recommendation: `Load ${name} after the page is interactive, or only when the visitor needs it, or replace it with a lighter version (a facade).`,
    evidence: [note(scripts.map((s) => `${s.url}: longest ${String(s.longestMs)} ms`).join('; '))],
  }));
  return conclude(check, capture, {
    value: long.length,
    problems,
    measurements: [
      { name: 'third-party main-thread time', value: sum(theirs.map((s) => s.totalMs)), unit: 'ms' },
      ...weightOfThirdParties(capture),
    ],
  });
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/** Requests and bytes per third-party service, the heaviest first, as measurements. */
function weightOfThirdParties(capture: CaptureData): { name: string; value: number; unit: string }[] {
  const party = partyOf(capture);
  const byService = new Map<string, { requests: number; bytes: number }>();
  for (const r of capture.requests) {
    if (party(r.url) !== 'third') continue;
    const { name } = thirdPartyOf(r.url);
    const entry = byService.get(name) ?? { requests: 0, bytes: 0 };
    entry.requests++;
    entry.bytes += r.bodyBytes ?? 0;
    byService.set(name, entry);
  }
  const total = [...byService.values()];
  return [
    { name: 'third-party requests', value: sum(total.map((e) => e.requests)), unit: 'count' },
    { name: 'third-party bytes', value: sum(total.map((e) => e.bytes)), unit: 'bytes' },
    { name: 'third-party services', value: byService.size, unit: 'count' },
  ];
}
