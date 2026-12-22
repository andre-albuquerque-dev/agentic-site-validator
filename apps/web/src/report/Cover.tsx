/** The answer first, in text: both grades, what weighs the most, what is already good and where the first fixes lead. */
import type { ReactNode } from 'react';
import type { Report } from '@agentic-site-validator/engine';
import { MIN_COVERAGE } from '@agentic-site-validator/engine/rubric';
import { GradeMark } from '../components/pen.tsx';
import { Breaks, Fold, Jump, Notice } from '../components/ui.tsx';
import { useCopy } from '../i18n/copy.tsx';
import type { ReportSummary } from '../lib/api.ts';
import { causeOf } from '../lib/causes.ts';
import { firstSentence, midSentence, shortUrl } from '../lib/format.ts';
import {
  anchorOf,
  citedChecks,
  facetsOf,
  goodOf,
  movedSince,
  outcomesOf,
  prioritiesOf,
  screensReached,
  tally,
  type Verdict,
} from '../lib/report.ts';
import { medalsOf } from '../lib/medals.ts';

function Grade({
  name,
  grade,
  score,
  meaning,
  testId,
}: {
  name: string;
  grade: Verdict['design']['grade'];
  score: number | null;
  meaning: string;
  testId: string;
}) {
  const { ui, format } = useCopy();
  return (
    <div className="cover-grade" data-testid={testId}>
      <GradeMark grade={grade} />
      <div>
        <h2>{name}</h2>
        <p className="cover-score">
          {score === null ? ui.report.noGrade : ui.units.outOf(format.number(score))}
        </p>
        <p>{meaning}</p>
      </div>
    </div>
  );
}

function Grades({ verdict: { design, technical, regraded } }: { verdict: Verdict }) {
  const { report } = useCopy().ui;
  return (
    <div className="cover-grades">
      <Grade
        name={report.design}
        grade={design.grade}
        score={design.score}
        meaning={regraded ? report.designMeaning.notYet : report.designMeaning[design.grade ?? 'none']}
        testId="design-grade"
      />
      <Grade
        name={report.technical}
        grade={technical.grade}
        score={technical.score}
        meaning={report.technicalMeaning[technical.grade ?? 'none']}
        testId="technical-grade"
      />
    </div>
  );
}

/** What weighs the most in each grade and what it does to a visitor; written from the results, by rules. */
function Summary({ report, verdict: { technical } }: { report: Report; verdict: Verdict }) {
  const { ui, check, format } = useCopy();
  const { summary, moved } = ui.report;
  const [costliest] = facetsOf(report)
    .flatMap((f) => f.improve)
    .sort((a, b) => b.points - a.points);
  const heaviest = { design: costliest?.checkId, technical: technical.losses[0]?.checkId };
  const worst = (['design', 'technical'] as const).flatMap((grade) => {
    const words = check(heaviest[grade] ?? '');
    return words ? `${summary.worst[grade](midSentence(words.problem))} ${firstSentence(words.why)}` : [];
  });
  const { characteristics, facets } = goodOf(report);
  const good = [
    ...facets.map((f) => ui.facets[f].good),
    ...characteristics.map((c) => ui.characteristics[c].good),
  ];
  const { steps, totals } = prioritiesOf(report);
  const path = totals.map(({ grade, from, to }) =>
    moved(ui.report[grade], format.number(from), format.number(to)),
  );
  return (
    <>
      {(worst.length > 0 ? worst : [summary.clean]).map((sentence) => (
        <p className="lead" key={sentence}>
          {sentence}
        </p>
      ))}
      {good.length > 0 && <p className="lead">{summary.good(format.list(good))}</p>}
      {steps.length > 0 && (
        <p className="lead">
          {summary.path(steps.length, format.list(path))} <Jump to="start-title">{summary.start}</Jump>
        </p>
      )}
    </>
  );
}

/** Claude's letter, only in the reader's language: in another one, the rules' own summary reads better. */
function Letter({ report, letter }: { report: Report; letter: NonNullable<Verdict['letter']> }) {
  const { ui, check } = useCopy();
  const { summary } = ui.report;
  const cited = citedChecks(
    report,
    letter.sentences.flatMap((s) => s.cites),
  );
  return (
    <>
      {letter.sentences.map(({ text }) => (
        <p className="lead" key={text}>
          {text}
        </p>
      ))}
      <p className="small quiet">{summary.byClaude}</p>
      <Fold summary={summary.citations}>
        <ul className="plain-list">
          {cited.map((checkId) => (
            <li key={checkId}>
              <Jump to={anchorOf(checkId)}>{check(checkId)?.problem ?? checkId}</Jump>
            </li>
          ))}
        </ul>
      </Fold>
    </>
  );
}

/** What kept the technical grade from seeing the whole page, and what that did to it. */
function useShortfalls({ grade, missing, coverage, held }: Verdict['technical']): string[] {
  const { ui, format } = useCopy();
  const { warnings } = ui.report;
  const limit = (why: typeof held, limited: string) =>
    held === why ? [grade === null ? warnings.withheld : limited] : [];
  const areas =
    missing.length > 0
      ? [
          warnings.missing(format.list(missing.map((id) => ui.agents[id].name)), missing.length === 1),
          ...limit('agents', warnings.heldAgents),
        ]
      : [];
  const unseen =
    (coverage.value ?? 1) < MIN_COVERAGE
      ? [
          warnings.coverage(format.number(coverage.numerator), format.number(coverage.denominator)),
          ...limit('coverage', warnings.heldCoverage),
        ]
      : [];
  const lines = [...areas, ...unseen];
  return lines.length > 0 ? [...lines, warnings.again] : [];
}

function Warnings({ verdict: { technical, regraded } }: { verdict: Verdict }) {
  const { ui, format } = useCopy();
  const { warnings, grade, noGrade } = ui.report;
  const shortfalls = useShortfalls(technical);
  if (shortfalls.length === 0 && !regraded) return null;
  const old =
    regraded && regraded.grade !== null && regraded.score !== null
      ? grade(regraded.grade, format.number(regraded.score))
      : noGrade.toLowerCase();
  return (
    <div className="cover-warning" data-testid="low-coverage">
      {shortfalls.length > 0 && <p>{shortfalls.join(' ')}</p>}
      {regraded && <p>{warnings.regraded(old)}</p>}
    </div>
  );
}

function MedalCount({ report, previous }: { report: Report; previous?: ReportSummary | undefined }) {
  const { medals } = useCopy().ui.report;
  const all = medalsOf(report, previous);
  return (
    <p className="lead">
      {medals.count(all.filter((m) => m.earned).length, all.length)}{' '}
      <Jump to="medals-title">{medals.see}</Jump>
    </p>
  );
}

function RunLine({ report, previous }: { report: Report; previous?: ReportSummary | undefined }) {
  const { ui, format } = useCopy();
  const { run, since } = ui.report;
  const outcomes = outcomesOf(report);
  const moved = previous ? movedSince(previous, report.verdict) : [];
  return (
    <div className="cover-run small quiet">
      <p>
        {run(
          format.dateTime(report.startedAt),
          tally(outcomes).evaluated,
          screensReached(report).reached.length,
          format.duration(report.durationMs),
        )}
      </p>
      {previous && moved.length > 0 && (
        <p>
          {since(
            format.date(previous.startedAt),
            format.list(
              moved.map(({ grade, then, now }) =>
                ui.report.moved(ui.report[grade], format.number(then), format.number(now)),
              ),
            ),
          )}
        </p>
      )}
    </div>
  );
}

/** A run without a verdict: what happened, what to do, and the engine's own words for whoever looks into it. */
function NoVerdict({ report }: { report: Report }) {
  const { ended, causes } = useCopy().ui.report;
  return (
    <Notice
      tone="marker"
      title={ended[report.status]}
      detail={causes[causeOf(report.reason)]}
      raw={report.reason}
    />
  );
}

export function Cover({
  report,
  previous,
  actions,
}: {
  report: Report;
  previous?: ReportSummary | undefined;
  actions?: ReactNode;
}) {
  const { language } = useCopy();
  const { verdict } = report;
  const letter = verdict?.letter?.language === language ? verdict.letter : undefined;
  return (
    <header className="cover wrap" data-testid="cover">
      <h1>
        <Breaks>{shortUrl(report.url)}</Breaks>
      </h1>
      {verdict ? (
        <>
          <Grades verdict={verdict} />
          <Warnings verdict={verdict} />
          <div className="cover-letter">
            {letter ? (
              <Letter report={report} letter={letter} />
            ) : (
              <Summary report={report} verdict={verdict} />
            )}
            <MedalCount report={report} previous={previous} />
          </div>
        </>
      ) : (
        <NoVerdict report={report} />
      )}
      {actions && <div className="actions">{actions}</div>}
      <RunLine report={report} previous={previous} />
    </header>
  );
}
