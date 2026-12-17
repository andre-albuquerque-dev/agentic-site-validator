import type { Report } from '@agentic-site-validator/engine';
import { Chip, Section, StatusBar, Track } from '../components/ui.tsx';
import { AREA_LABEL, percent } from '../lib/format.ts';
import { anchorsOf, definition } from '../lib/report-views.ts';

const RELEASE_LABEL = {
  ready: 'Ready',
  'ready-with-risks': 'Ready, with risks',
  'not-ready': 'Not ready',
  'not-assessed': 'Not assessed',
} as const;

function gradeClass(grade: string | null): string {
  if (grade === null) return 'grade grade-none';
  if (grade === 'A' || grade === 'B') return 'grade grade-good';
  if (grade === 'C') return 'grade grade-mid';
  return 'grade grade-bad';
}

function Release({ release }: { release: Report['quality']['release'] }) {
  return (
    <div className="stack">
      <strong>Release: {RELEASE_LABEL[release.recommendation]}</strong>
      <span className="small note">
        {release.reasons.length === 1
          ? release.reasons[0]
          : `${release.reasons.length} reasons, under Quality measures`}
      </span>
    </div>
  );
}

function GradeCard({ report }: { report: Report }) {
  const grade = report.verdict?.grade ?? null;
  const score = report.verdict?.score ?? null;
  const note = report.verdict ? report.verdict.gradeNote : 'No agent ran, so there is no grade.';
  return (
    <div className="card" data-testid="grade">
      <div className="score">
        <div className={gradeClass(grade)} aria-label={grade ? `Grade ${grade}` : 'No grade'}>
          {grade ?? 'None'}
        </div>
        <div className="stack">
          <strong className="figure">{score === null ? 'No score' : `${Math.round(score)} / 100`}</strong>
          {note && <span className="note">{note}</span>}
        </div>
      </div>
      <Release release={report.quality.release} />
    </div>
  );
}

function FixFirst({ verdict }: { verdict: Report['verdict'] }) {
  const fixes = verdict?.topFixes ?? [];
  return (
    <div className="card" data-testid="fix-first">
      <h2>Fix first</h2>
      {fixes.length > 0 ? (
        <ol className="list">
          {fixes.map((fix) => (
            <li key={fix.incidentId}>
              <a href={`#${fix.incidentId}`}>{fix.title}</a>{' '}
              <span className="note">
                ({fix.severity}, {fix.confidence})
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="note">Nothing to fix: no incident above info.</p>
      )}
    </div>
  );
}

/** The verdict first: grade, checks and what to fix (results-communication). */
export function Summary({ report }: { report: Report }) {
  const { verdict, quality } = report;
  const findings = report.agents.reduce((n, a) => n + a.findings.length, 0);
  const total = Object.values(quality.checks).reduce((a, b) => a + b, 0);
  return (
    <div className="row">
      <GradeCard report={report} />
      <div className="card" data-testid="checks">
        <div className="section-head">
          <h2>{total} checks</h2>
          <span className="note">
            {findings} findings in {report.incidents.length} incidents
          </span>
        </div>
        <StatusBar counts={quality.checks} />
      </div>
      <FixFirst verdict={verdict} />
    </div>
  );
}

/** Release recommendation and the measures behind it, each ratio with its numerator and denominator (QUALITY-MODEL.md). */
export function Measures({ report }: { report: Report }) {
  const { quality } = report;
  const ratios = [
    ['Pass rate', quality.passRate, 'passed of concluded checks'],
    ['Evaluation coverage', quality.evaluationCoverage, 'checks concluded of checks that applied'],
    ['Scenario coverage', quality.scenarioCoverage, 'scenarios run of scenarios planned'],
    ['Confirmation rate', quality.confirmationRate, 'findings confirmed by reproduction'],
  ] as const;
  return (
    <Section title="Quality measures" note="ISO/IEC 25023 measures, computed from this run" id="measures">
      <div className="row">
        <div className="card">
          <h2>Release: {RELEASE_LABEL[quality.release.recommendation]}</h2>
          <ul className="list">
            {quality.release.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
        <div className="card">
          <dl className="dl">
            {ratios.map(([name, ratio, what]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>
                  <strong className="figure">{percent(ratio.value)}</strong>{' '}
                  <span className="note">
                    {ratio.numerator} of {ratio.denominator} {what}
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </Section>
  );
}

const AREA_CHARACTERISTIC: Record<string, string> = {
  visual: 'Interaction capability',
  responsive: 'Flexibility: adaptability',
  dom: 'Maintainability: testability',
  console: 'Reliability: faultlessness',
  network: 'Reliability and security',
  performance: 'Performance efficiency',
};

export function Areas({ report }: { report: Report }) {
  const areas = report.verdict?.areas ?? [];
  if (areas.length === 0) return null;
  return (
    <Section title="Areas" note="Each area maps to a quality characteristic of ISO/IEC 25010:2023" id="areas">
      <div className="grid-areas">
        {areas.map((a) => (
          <div className="card" key={a.area} data-testid="area">
            <strong>{AREA_LABEL[a.area]}</strong>
            <span className="figure area-score">{a.score === null ? 'n/a' : Math.round(a.score)}</span>
            <Track
              value={a.score ?? 0}
              label={a.score === null ? 'No score' : `${Math.round(a.score)} of 100`}
            />
            <span className="small note">{AREA_CHARACTERISTIC[a.area]}</span>
            <span className="small">{a.reason}</span>
            {a.score === null && <Chip kind="inconclusive">Left out of the grade</Chip>}
          </div>
        ))}
      </div>
    </Section>
  );
}

/** The judge's text, each sentence with the report IDs it cites (ADR-0033). */
export function VerdictText({ report }: { report: Report }) {
  const { verdict } = report;
  const anchor = anchorsOf(report);
  if (!verdict) return null;
  return (
    <Section
      title="Verdict"
      note={verdict.writtenBy === 'claude' ? 'Written by Claude, checked by code' : 'Written by code'}
      id="verdict"
    >
      <div className="card">
        <ul className="list">
          {verdict.sentences.map((s) => (
            <li key={s.text}>
              {s.text}{' '}
              {s.cites.slice(0, 4).map((c) => {
                const target = anchor(c);
                return target ? (
                  <a key={c} className="tag" href={`#${target}`} translate="no">
                    {c}
                  </a>
                ) : (
                  <span key={c} className="tag" translate="no">
                    {c}
                  </span>
                );
              })}
            </li>
          ))}
        </ul>
        {verdict.claudeNote && <p className="note">{verdict.claudeNote}</p>}
      </div>
    </Section>
  );
}

export function checkTitle(checkId: string): string {
  return definition(checkId)?.verifies ?? checkId;
}
