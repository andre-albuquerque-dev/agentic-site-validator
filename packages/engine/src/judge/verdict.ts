/**
 * The judge's verdict written by code (ADR-0033): the grade and its reason
 * first, then the areas that lost points, the fixes to make first and the
 * limits of the run. Every sentence about a defect cites its incident and
 * finding IDs, so a reader can check it in the report.
 */
import type { AgentResult } from '../schemas/contract.ts';
import type { Incident, JudgeVerdict, VerdictSentence } from '../schemas/report.ts';
import { resultCoverage } from '../report/quality-measures.ts';
import { MIN_COVERAGE } from './rubric.ts';
import {
  gradeOf,
  inconclusiveOf,
  isBelow,
  judgeIncidents,
  reviewedChecks,
  scoreAreas,
  topFixes,
} from './score.ts';

const NAMES: Readonly<Record<JudgeVerdict['areas'][number]['area'], string>> = {
  visual: 'Visual',
  responsive: 'Responsive',
  dom: 'DOM',
  console: 'Console',
  network: 'Network',
  performance: 'Performance',
};

/** What a run of this tool never covers, said in every verdict. */
export const STANDING_LIMITS = [
  'Devices are emulated in Chromium and WebKit, not real phones.',
  'One page was validated; other pages of the site may differ.',
  'Content behind a login was not checked.',
  'A load test, when it ran, is reported on its own and does not enter the grade.',
] as const;

function gradeSentence(
  verdict: Pick<JudgeVerdict, 'score' | 'grade' | 'gradeNote' | 'topFixes'>,
): VerdictSentence {
  const cites = verdict.topFixes.slice(0, 3).map((f) => f.incidentId);
  if (verdict.grade === null || verdict.score === null)
    return { text: `No grade: ${verdict.gradeNote.replace(/^no grade: /, '')}.`, cites: [] };
  const why =
    cites.length === 0
      ? 'no check found a defect'
      : `the score comes from ${String(verdict.topFixes.length)} incidents to fix, led by ${cites.join(', ')}`;
  const capped = verdict.gradeNote ? `, ${verdict.gradeNote}` : '';
  return { text: `Grade ${verdict.grade}, ${String(verdict.score)} of 100: ${why}${capped}.`, cites };
}

function areaSentences(areas: JudgeVerdict['areas']): VerdictSentence[] {
  return areas
    .filter((a) => a.score !== null && a.incidentIds.length > 0)
    .map((a) => {
      const lost = a.deductions.flatMap((d) => d.incidentIds);
      const cites = lost.length > 0 ? lost : a.incidentIds;
      return { text: `${NAMES[a.area]} scores ${String(a.score)}: ${cites.join(', ')}.`, cites };
    });
}

function fixSentences(fixes: JudgeVerdict['topFixes']): VerdictSentence[] {
  return fixes.map((f, i) => ({
    text: `Fix ${String(i + 1)}: ${f.title} (${f.severity}, ${f.confidence}${f.review ? ', for review' : ''}).`,
    cites: [f.incidentId, ...f.findingIds],
  }));
}

/** The verdict on a run's results; null when no agent ran. */
export function judgeRun(
  agents: readonly AgentResult[],
  incidents: readonly Incident[],
): JudgeVerdict | null {
  if (agents.length === 0) return null;
  const judged = judgeIncidents(
    incidents,
    agents.flatMap((a) => a.findings),
    reviewedChecks(agents),
  );
  const areas = scoreAreas(agents, judged);
  const coverage = resultCoverage(agents);
  const grade = gradeOf(areas, judged, coverage);
  const fixes = topFixes(judged);
  const unscored = areas
    .filter((a) => a.score === null)
    .map((a) => `${NAMES[a.area]} has no score: ${a.reason}.`);
  const thin = isBelow(coverage, MIN_COVERAGE)
    ? [`${inconclusiveOf(coverage)}: a problem there would not show in the score.`]
    : [];
  const limits = [...thin, ...unscored, ...STANDING_LIMITS];
  return {
    areas,
    ...grade,
    coverage,
    topFixes: fixes,
    limits,
    sentences: [
      gradeSentence({ ...grade, topFixes: fixes }),
      ...areaSentences(areas),
      ...fixSentences(fixes),
      ...[...thin, ...unscored].map((text) => ({ text, cites: [] })),
    ],
    writtenBy: 'code',
  };
}
