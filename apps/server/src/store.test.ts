import { mkdtemp, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ReportStore } from './store.ts';
import { reportFor } from './testing.ts';

const DAY = 86_400_000;
const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;

let dir: string;
let now: number;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'asv-store-'));
  now = Date.now();
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const store = (quotaBytes = 10 * 2 ** 20) =>
  new ReportStore({ dir, retentionDays: 30, quotaBytes, now: () => now });

/** Saves a report as if written `ageDays` ago. */
async function saved(s: ReportStore, n: number, ageDays = 0): Promise<void> {
  await s.save(reportFor(id(n)));
  const at = (now - ageDays * DAY) / 1000;
  await utimes(join(dir, `${id(n)}.json`), at, at);
}

describe('ReportStore', () => {
  it('reads back what it saved, with the date retention deletes it', async () => {
    const s = store();
    await saved(s, 1);
    expect((await s.get(id(1)))?.runId).toBe(id(1));
    const [summary] = await s.list();
    expect(summary).toMatchObject({ runId: id(1), url: 'https://shop.example/', status: 'completed' });
    expect(Date.parse(summary?.deletesAt ?? '') - now).toBeGreaterThan(29 * DAY);
  });

  it('lists both grades, and grades a report of version 1 again without changing its file', async () => {
    const s = store();
    const old = JSON.parse(JSON.stringify(reportFor(id(1)))) as Record<string, unknown>;
    delete old.images;
    const agent = {
      agentId: 'dom',
      status: 'passed',
      findings: [],
      metrics: {},
      coverage: { scenariosRun: [], scenariosSkipped: [], capsReached: [] },
      startedAt: old.startedAt,
      durationMs: 1,
      attempts: 1,
      steps: [],
      checks: [],
    };
    const text = JSON.stringify({
      ...old,
      schemaVersion: 1,
      agents: ['visual', 'responsive', 'dom', 'console', 'network', 'performance'].map((agentId) => ({
        ...agent,
        agentId,
      })),
      verdict: { score: 92, grade: 'A' },
    });
    const path = join(dir, `${id(1)}.json`);
    await writeFile(path, text);
    expect(await s.list()).toMatchObject([
      { technical: { grade: 'A', score: 100 }, design: { grade: null, score: null } },
    ]);
    expect(await readFile(path, 'utf8')).toBe(text);
  });

  it('deletes reports past the retention period', async () => {
    const s = store();
    await saved(s, 1, 31);
    await saved(s, 2, 29);
    await s.prune();
    expect((await s.list()).map((r) => r.runId)).toEqual([id(2)]);
  });

  it('deletes the oldest reports until the folder fits the quota', async () => {
    const size = JSON.stringify(reportFor(id(1))).length;
    const s = store(size * 2);
    await saved(s, 1, 3);
    await saved(s, 2, 2);
    await saved(s, 3, 1);
    await s.prune();
    expect((await readdir(dir)).sort()).toEqual([`${id(2)}.json`, `${id(3)}.json`]);
  });

  it('never reads or deletes outside its folder', async () => {
    const s = store();
    for (const bad of ['../secret', '..\\secret', 'not-a-uuid', '']) {
      expect(await s.get(bad)).toBeUndefined();
      expect(await s.delete(bad)).toBe(false);
    }
    await expect(s.save({ ...reportFor(id(1)), runId: '../x' })).rejects.toThrow(/not a run id/);
    const inner = join(dir, 'inner');
    await writeFile(join(dir, 'outside.json'), JSON.stringify(reportFor(id(9))));
    const nested = new ReportStore({ dir: inner, retentionDays: 30, quotaBytes: 2 ** 20 });
    expect(await nested.get('../outside')).toBeUndefined();
  });

  it('skips files that are not reports, and a report that does not parse', async () => {
    const s = store();
    await saved(s, 1);
    await writeFile(join(dir, 'notes.txt'), 'x');
    await writeFile(join(dir, `${id(2)}.json`), '{ broken');
    await writeFile(join(dir, `${id(3)}.json`), '{"runId":"x"}');
    expect((await s.list()).map((r) => r.runId)).toEqual([id(1)]);
    expect(await s.get(id(2))).toBeUndefined();
  });

  it('deletes one report, or all of them, and lists nothing in a missing folder', async () => {
    const s = store();
    await saved(s, 1);
    await saved(s, 2);
    expect(await s.delete(id(1))).toBe(true);
    expect(await s.deleteAll()).toBe(1);
    await rm(dir, { recursive: true });
    expect(await s.list()).toEqual([]);
  });
});
