/**
 * Reads a stored report of any version. Version 1 had one grade that only a
 * critical defect could lower: it is graded again from the same evidence
 * (ADR-0042) and says what it showed before. Its design was never measured, so
 * that grade stays empty. The file itself is not changed.
 */
import { z } from 'zod';
import { judgeRun } from '../judge/verdict.ts';
import { Report, REPORT_SCHEMA_VERSION } from '../schemas/report.ts';

/** What a version 1 report holds that this one reads another way. */
const Version1 = z.looseObject({
  schemaVersion: z.literal(1),
  verdict: z.looseObject({ score: z.number().nullable(), grade: z.string().nullable() }).nullable(),
});

function upgraded(stored: z.infer<typeof Version1>): unknown {
  const { verdict: old, ...rest } = stored;
  const draft = Report.safeParse({ ...rest, schemaVersion: REPORT_SCHEMA_VERSION, verdict: null });
  if (!draft.success) return undefined;
  const verdict = old && judgeRun(draft.data.agents, draft.data.incidents);
  return {
    ...draft.data,
    verdict: verdict && { ...verdict, regraded: { score: old.score, grade: old.grade } },
  };
}

/** The report in this version's shape, or undefined when it is not one. */
export function readStoredReport(stored: unknown): Report | undefined {
  const old = Version1.safeParse(stored);
  const parsed = Report.safeParse(old.success ? upgraded(old.data) : stored);
  return parsed.success ? parsed.data : undefined;
}
