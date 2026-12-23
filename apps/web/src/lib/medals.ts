/**
 * The medals of a report (ADR-0045): prizes for results it already proves, so
 * none can be won without the page being better. No words here.
 */
import { BANDS } from '@agentic-site-validator/engine/rubric';
import type { Report, SpecialistId } from '@agentic-site-validator/engine';
import type { ReportSummary } from './api.ts';
import { movedSince, outcomesOf, problemsOf, type Problems } from './report.ts';

export type Tier = 'gold' | 'silver' | 'bronze';
export type MedalId = 'design' | 'technical' | 'progress' | SpecialistId;

export interface Medal {
  id: MedalId;
  earned: boolean;
  /** The metal of a grade's medal. */
  tier?: Tier;
  /** The next metal of a grade's medal and the points to it. */
  next?: { tier: Tier; points: number };
  /** How many problems stand between a specialist's medal and the page. */
  problems?: number;
  /** What it rewards could not be evaluated. */
  unknown?: boolean;
}

const TIERS: readonly (readonly [Tier, string])[] = [
  ['bronze', 'C'],
  ['silver', 'B'],
  ['gold', 'A'],
];
const lowest = (grade: string) => BANDS.find(([, g]) => g === grade)?.[0] ?? 100;

function gradeMedal(id: 'design' | 'technical', grade: string | null, score: number | null): Medal {
  if (grade === null || score === null) return { id, earned: false, unknown: true };
  const tier = TIERS.find(([, g]) => g === grade)?.[0];
  const above = TIERS.find(([, g]) => lowest(g) > score);
  return {
    id,
    earned: tier !== undefined,
    ...(tier ? { tier } : {}),
    ...(above ? { next: { tier: above[0], points: lowest(above[1]) - score } } : {}),
  };
}

export const SPECIALIST_MEDALS: readonly SpecialistId[] = [
  'visual',
  'responsive',
  'dom',
  'console',
  'network',
  'performance',
];

/** Won when every criterion of the specialist that reached a result passed, and it did finish its work. */
function specialistMedal(report: Report, { failed, toCheck }: Problems, id: SpecialistId): Medal {
  const own = outcomesOf(report).filter((o) => o.agentId === id);
  const mine = new Set(own.map((o) => o.checkId));
  const problems = [...failed, ...toCheck].filter((p) => mine.has(p.checkId)).length;
  const missing = report.verdict?.technical.missing.includes(id) ?? true;
  const unknown = missing || !own.some((o) => o.status === 'passed');
  if (problems === 0 && unknown) return { id, earned: false, unknown };
  return { id, earned: problems === 0, problems };
}

/** Won when one grade went up since the last evaluation of the page and the other did not go down. */
function progressMedal(report: Report, previous: ReportSummary | undefined): Medal {
  const moved = previous ? movedSince(previous, report.verdict) : [];
  if (moved.length === 0) return { id: 'progress', earned: false, unknown: true };
  const earned = moved.some((m) => m.now > m.then) && moved.every((m) => m.now >= m.then);
  return { id: 'progress', earned };
}

export function medalsOf(report: Report, previous?: ReportSummary): Medal[] {
  const { verdict } = report;
  if (!verdict) return [];
  const problems = problemsOf(report);
  return [
    gradeMedal('design', verdict.design.grade, verdict.design.score),
    gradeMedal('technical', verdict.technical.grade, verdict.technical.score),
    ...SPECIALIST_MEDALS.map((id) => specialistMedal(report, problems, id)),
    progressMedal(report, previous),
  ];
}
