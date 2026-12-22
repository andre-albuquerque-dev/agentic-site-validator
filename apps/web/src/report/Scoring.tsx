import type { Report } from '@agentic-site-validator/engine';
import { CONFIDENCE_MULTIPLIER, SEVERITY_WEIGHT } from '@agentic-site-validator/engine/rubric';
import { Chip, Section, Track } from '../components/ui.tsx';
import { STATUS_LABEL } from '../lib/format.ts';
import { STATUS_ORDER } from '../lib/report-views.ts';
import {
  areaViews,
  bands,
  contributions,
  type AreaView,
  type Contribution,
  type Deduction,
} from '../lib/scoring-views.ts';

type Verdict = NonNullable<Report['verdict']>;

const one = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function bandClass(grade: string): string {
  if (grade === 'A' || grade === 'B') return 'band band-good';
  if (grade === 'C') return 'band band-mid';
  return 'band band-bad';
}

/** The score on the scale of grades, each band as wide as its range, the score marked. */
function GradeScale({ verdict }: { verdict: Verdict }) {
  const { score, grade } = verdict;
  const all = bands();
  const at = (n: number) => `${String(Math.min(100, Math.max(0, n)))}%`;
  const label =
    score === null
      ? 'No score, so no place on the scale'
      : `${String(Math.round(score))} of 100 falls in band ${all.find((b) => score >= b.from && score <= b.to)?.grade ?? ''}`;
  return (
    <div className="card" data-testid="grade-scale">
      <h3>From score to grade</h3>
      <div className="scale" role="img" aria-label={label}>
        {all.map((b) => (
          <div
            key={b.grade}
            className={bandClass(b.grade)}
            style={{ flexGrow: Math.min(b.to, 100) - b.from + 1 }}
            data-current={grade === b.grade ? 'true' : undefined}
          >
            <strong>{b.grade}</strong>
          </div>
        ))}
        {score !== null && (
          <span className="scale-marker" style={{ left: at(score) }}>
            <span className="figure">{Math.round(score)}</span>
          </span>
        )}
      </div>
      <div className="scale-ticks" aria-hidden="true">
        {[...all.map((b) => b.from), 100].map((n) => (
          <span key={n} className="figure" style={{ left: at(n) }}>
            {n}
          </span>
        ))}
      </div>
      <p className="note">
        {score === null
          ? verdict.gradeNote
          : `${label}${grade ? `, grade ${grade}` : ''}. ${verdict.gradeNote}`}
      </p>
    </div>
  );
}

/** What one area adds to the score: its share of the weight, filled to its score. */
function ShareCell({ row: r, max }: { row: Contribution; max: number }) {
  return r.points === null || r.share === null ? (
    <span className="note">Left out: its weight goes to the others</span>
  ) : (
    <div className="share">
      <div
        className="share-track"
        style={{ width: `${String((r.share / max) * 100)}%` }}
        role="img"
        aria-label={`${one(r.points)} of a possible ${one(r.share)} points`}
      >
        <span style={{ width: `${String(r.score ?? 0)}%` }} />
      </div>
      <span className="figure small">
        {one(r.points)} of {one(r.share)}
      </span>
    </div>
  );
}

/** Each area's score times its share of the weight, adding up to the grade's score. */
function Contributions({ verdict }: { verdict: Verdict }) {
  const { rows, counted, total } = contributions(verdict);
  const max = Math.max(...rows.map((r) => r.share ?? 0), 1);
  return (
    <div className="card" data-testid="contributions">
      <h3>How the areas add up</h3>
      <div>
        <table className="table table-stack">
          <thead>
            <tr>
              <th scope="col">Area</th>
              <th scope="col">Score</th>
              <th scope="col">Weight</th>
              <th scope="col">Adds to the grade</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.area}>
                <th scope="row">{r.label}</th>
                <td className="figure" data-label="Score">
                  {r.score === null ? 'none' : Math.round(r.score)}
                </td>
                <td className="figure" data-label="Weight">
                  {r.weight}
                </td>
                <td data-label="Adds">
                  <ShareCell row={r} max={max} />
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Score</th>
              <td colSpan={3}>
                {verdict.score === null
                  ? `No score: the areas with one hold ${String(counted)} of ${String(total)} of the weight`
                  : `${String(Math.round(verdict.score))} of 100, the weighted mean of ${String(counted)} of ${String(total)} weight points`}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

/** The rubric, with the numbers the judge applies. */
function Rules() {
  const severities = Object.entries(SEVERITY_WEIGHT).filter(([, w]) => w > 0);
  return (
    <div className="card" data-testid="rules">
      <h3>The rules</h3>
      <ul className="list">
        <li>
          Each area starts at 100. A check that failed there takes points once, however many places show it.
        </li>
        <li>
          Points taken are the severity times the confidence:{' '}
          {severities.map(([s, w]) => `${s} ${String(w)}`).join(', ')}; times{' '}
          {Object.entries(CONFIDENCE_MULTIPLIER)
            .map(([c, m]) => `${String(m)} when ${c}`)
            .join(', ')}
          .
        </li>
        <li>
          A check for review is listed but takes no points: its oracle is a heuristic, so it never fails.
        </li>
        <li>Performance is the mean of the Lighthouse lab scores, mobile and desktop.</li>
        <li>An area without a verdict is left out. With over half the weight left out, there is no grade.</li>
        <li>One confirmed critical failure caps the grade at C, two at D.</li>
      </ul>
    </div>
  );
}

/** How the grade is computed, from the bands down to each area's part (ADR-0037). */
export function Scoring({ report }: { report: Report }) {
  const { verdict } = report;
  if (!verdict) return null;
  return (
    <Section
      title="How the grade is computed"
      note="Computed by code from this run, never by a model"
      id="scoring"
    >
      <div className="row">
        <GradeScale verdict={verdict} />
        <Rules />
      </div>
      <Contributions verdict={verdict} />
    </Section>
  );
}

function Counts({ view }: { view: AreaView }) {
  const shown = STATUS_ORDER.filter((s) => view.checks[s] > 0);
  const total = shown.reduce((sum, s) => sum + view.checks[s], 0);
  if (total === 0) return <span className="note small">No check ran</span>;
  return (
    <div className="stack">
      <div className="stacked" role="img" aria-label={`${String(total)} checks`}>
        {(['passed', 'failed', 'review', 'inconclusive', 'not-applicable'] as const)
          .filter((s) => view.checks[s] > 0)
          .map((s) => (
            <span
              key={s}
              className={`b-${s}`}
              style={{ width: `${String((view.checks[s] / total) * 100)}%` }}
            />
          ))}
      </div>
      <span className="small">
        {total} checks:{' '}
        {shown.map((s) => `${String(view.checks[s])} ${STATUS_LABEL[s].toLowerCase()}`).join(', ')}
      </span>
    </div>
  );
}

function DeductionLine({ d }: { d: Deduction }) {
  const title = d.anchor ? <a href={`#${d.anchor}`}>{d.title}</a> : <span>{d.title}</span>;
  return (
    <li className="ledger-row">
      <span className="ledger-points figure">−{one(d.points)}</span>
      <span>
        {title}{' '}
        <span className="note small">
          failed, {d.severity}, {d.confidence}
          {d.occurrences > 1 ? `, in ${String(d.occurrences)} places` : ''}
        </span>
      </span>
    </li>
  );
}

function Ledger({ view }: { view: AreaView }) {
  if (view.score === null) return <Chip kind="inconclusive">Left out of the grade</Chip>;
  if (view.area === 'performance') {
    const { mobile, desktop } = view.lighthouse ?? {};
    return (
      <p className="small">
        Lighthouse lab score{mobile === undefined ? '' : `, mobile ${String(mobile)}`}
        {desktop === undefined ? '' : `, desktop ${String(desktop)}`}: the mean is {Math.round(view.score)}.
        Its findings explain the score and take nothing more.
      </p>
    );
  }
  return (
    <ol className="ledger" aria-label={`${view.label}: from 100 to ${String(Math.round(view.score))}`}>
      <li className="ledger-row">
        <span className="ledger-points figure">100</span>
        <span className="note small">Start</span>
      </li>
      {view.deductions.map((d) => (
        <DeductionLine key={d.checkId} d={d} />
      ))}
      <li className="ledger-row ledger-total">
        <span className="ledger-points figure">{Math.round(view.score)}</span>
        <span className="small">{view.deductions.length === 0 ? 'No check failed' : 'Score'}</span>
      </li>
    </ol>
  );
}

function ElsewhereLine({ view }: { view: AreaView }) {
  if (view.elsewhere.length === 0) return null;
  return (
    <ul className="list small">
      {view.elsewhere.map((e) => (
        <li key={e.checkId}>
          Failed here, counted once under {e.area} with the same cause:{' '}
          {e.anchor ? <a href={`#${e.anchor}`}>{e.title}</a> : e.title}
        </li>
      ))}
    </ul>
  );
}

function ReviewLine({ view }: { view: AreaView }) {
  if (view.review.length === 0) return null;
  return (
    <p className="small">
      For review, no points:{' '}
      {view.review.map((r, i) => (
        <span key={r.id}>
          {i > 0 ? ' ' : ''}
          {r.anchor ? (
            <a className="tag" href={`#${r.anchor}`} translate="no">
              {r.id}
            </a>
          ) : (
            <span className="tag" translate="no">
              {r.id}
            </span>
          )}
        </span>
      ))}
    </p>
  );
}

function AreaCard({ view }: { view: AreaView }) {
  return (
    <div className="card area-card" data-testid="area">
      <div className="area-head">
        <div className="stack">
          <strong>{view.label}</strong>
          <span className="small note">{view.characteristic}</span>
        </div>
        <span className="figure area-score">{view.score === null ? 'n/a' : Math.round(view.score)}</span>
      </div>
      <Track
        value={view.score ?? 0}
        label={view.score === null ? 'No score' : `${String(Math.round(view.score))} of 100`}
      />
      <p className="small">{view.tests}.</p>
      <Counts view={view} />
      {view.oracles.length > 0 && (
        <p className="small">
          Judged by{' '}
          {view.oracles.slice(0, 5).map((o, i) => (
            <span key={o}>
              {i > 0 ? ', ' : ''}
              <span className="cite">{o}</span>
            </span>
          ))}
          {view.oracles.length > 5 ? ` and ${String(view.oracles.length - 5)} more` : ''}.
        </p>
      )}
      <Ledger view={view} />
      <ElsewhereLine view={view} />
      <ReviewLine view={view} />
      {view.score === null && <span className="small">{view.reason}</span>}
    </div>
  );
}

/** One card per area: what it tested, against what, and how its score came out (ADR-0037). */
export function Areas({ report }: { report: Report }) {
  const views = areaViews(report);
  if (views.length === 0) return null;
  return (
    <Section
      title="Areas"
      note="Six layers, each an agent with its own checks, mapped to ISO/IEC 25010:2023"
      id="areas"
    >
      <div className="grid-areas">
        {views.map((v) => (
          <AreaCard key={v.area} view={v} />
        ))}
      </div>
    </Section>
  );
}
