/**
 * Reports on this machine only, one JSON file per run in a folder Git ignores
 * (ADR-0005): deleted after the retention period, the oldest first past the
 * disk quota, and one or all of them on request.
 */
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readStoredReport, type Grade, type Report } from '@agentic-site-validator/engine';
import { onCurrentScales } from '@agentic-site-validator/engine/rubric';

/** Run ids are UUIDs, so a requested id can never name another path. */
export const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const DAY_MS = 86_400_000;

export interface StoreOptions {
  dir: string;
  retentionDays: number;
  quotaBytes: number;
  now?: () => number;
}

export interface ReportSummary {
  runId: string;
  url: string;
  status: Report['status'];
  /** How well it works and how good it looks (ADR-0042, ADR-0043); null without a grade. */
  technical: GradeSummary;
  design: GradeSummary;
  /** The design was measured on earlier scales, so its score does not compare with a new one (ADR-0048). */
  earlierScales?: true;
  startedAt: string;
  finishedAt: string;
  /** When retention deletes it. */
  deletesAt: string;
}

export interface GradeSummary {
  grade: Grade | null;
  score: number | null;
}

interface Entry {
  runId: string;
  path: string;
  size: number;
  savedAt: number;
}

export class ReportStore {
  readonly #dir: string;
  readonly #retentionMs: number;
  readonly #quotaBytes: number;
  readonly #now: () => number;

  constructor({ dir, retentionDays, quotaBytes, now = Date.now }: StoreOptions) {
    this.#dir = dir;
    this.#retentionMs = retentionDays * DAY_MS;
    this.#quotaBytes = quotaBytes;
    this.#now = now;
  }

  async save(report: Report): Promise<void> {
    if (!RUN_ID.test(report.runId)) throw new Error(`not a run id: ${report.runId}`);
    await mkdir(this.#dir, { recursive: true });
    await writeFile(this.#path(report.runId), JSON.stringify(report));
    await this.prune();
  }

  /** The stored report in this version's shape, or undefined when there is none or it does not parse. */
  async get(runId: string): Promise<Report | undefined> {
    if (!RUN_ID.test(runId)) return undefined;
    const text = await readFile(this.#path(runId), 'utf8').catch(() => undefined);
    if (text === undefined) return undefined;
    return readStoredReport(parseJson(text));
  }

  /** Newest first. */
  async list(): Promise<ReportSummary[]> {
    const entries = await this.#entries();
    const summaries = await Promise.all(
      entries.map(async (entry) => {
        const report = await this.get(entry.runId);
        return report ? this.#summary(report, entry) : undefined;
      }),
    );
    return summaries.filter((s) => s !== undefined).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  async delete(runId: string): Promise<boolean> {
    if (!RUN_ID.test(runId)) return false;
    const existed = await stat(this.#path(runId)).then(
      () => true,
      () => false,
    );
    await rm(this.#path(runId), { force: true });
    return existed;
  }

  async deleteAll(): Promise<number> {
    const entries = await this.#entries();
    await Promise.all(entries.map((e) => rm(e.path, { force: true })));
    return entries.length;
  }

  /** Deletes reports past retention, then the oldest until the folder fits the quota. */
  async prune(): Promise<void> {
    const now = this.#now();
    const entries = await this.#entries();
    const kept: Entry[] = [];
    for (const entry of entries) {
      if (now - entry.savedAt >= this.#retentionMs) await rm(entry.path, { force: true });
      else kept.push(entry);
    }
    kept.sort((a, b) => a.savedAt - b.savedAt);
    let total = kept.reduce((sum, e) => sum + e.size, 0);
    for (const entry of kept) {
      if (total <= this.#quotaBytes) break;
      await rm(entry.path, { force: true });
      total -= entry.size;
    }
  }

  #summary(report: Report, entry: Entry): ReportSummary {
    return {
      runId: report.runId,
      url: report.url,
      status: report.status,
      technical: gradeOf(report.verdict?.technical),
      design: gradeOf(report.verdict?.design),
      ...(!onCurrentScales(report) && { earlierScales: true as const }),
      startedAt: report.startedAt,
      finishedAt: report.finishedAt,
      deletesAt: new Date(entry.savedAt + this.#retentionMs).toISOString(),
    };
  }

  async #entries(): Promise<Entry[]> {
    const names = await readdir(this.#dir).catch(() => [] as string[]);
    const entries = await Promise.all(
      names
        .filter((name) => name.endsWith('.json') && RUN_ID.test(name.slice(0, -5)))
        .map(async (name) => {
          const path = join(this.#dir, name);
          const info = await stat(path).catch(() => undefined);
          return info
            ? { runId: name.slice(0, -5), path, size: info.size, savedAt: info.mtimeMs }
            : undefined;
        }),
    );
    return entries.filter((e) => e !== undefined);
  }

  #path(runId: string): string {
    return join(this.#dir, `${runId}.json`);
  }
}

const gradeOf = (graded: GradeSummary | undefined): GradeSummary => ({
  grade: graded?.grade ?? null,
  score: graded?.score ?? null,
});

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
