import type { Report } from '@agentic-site-validator/engine';
import { Section } from '../components/ui.tsx';
import { dateTime, duration, shortUrl } from '../lib/format.ts';
import { Checks, Devices } from './Checks.tsx';
import { AgentSteps, Incidents, ProfileAndPlan, Skills, Timeline } from './Details.tsx';
import { Areas, Scoring } from './Scoring.tsx';
import { LowCoverage, Measures, Summary, VerdictText } from './Summary.tsx';

const STATUS_WORD = {
  completed: 'Completed',
  blocked: 'Blocked',
  failed: 'Failed',
  cancelled: 'Cancelled',
} as const;

/**
 * The test completion report (ISO/IEC/IEEE 29119-3), in the order
 * results-communication sets: the verdict, then what to fix, then the
 * evidence, then how the run went and its limits. Pure, so the page and the
 * HTML export render the same markup.
 */
export function ReportView({ report, deletesAt }: { report: Report; deletesAt?: string }) {
  return (
    <main className="page" id="main" tabIndex={-1}>
      <section className="title">
        <h1>{shortUrl(report.url)}</h1>
        <ul className="meta" aria-label="Run">
          <li>{STATUS_WORD[report.status]}</li>
          <li>{dateTime(report.startedAt)}</li>
          <li>{duration(report.durationMs)}</li>
          {report.profile && <li>{report.profile.pageType} page</li>}
          <li>Claude {report.privacy.claudeUsed ? 'on' : 'off'}</li>
        </ul>
        {report.reason && <p className="note">{report.reason}</p>}
      </section>
      <LowCoverage verdict={report.verdict} />
      <Summary report={report} />
      <Scoring report={report} />
      <Areas report={report} />
      <VerdictText report={report} />
      <Checks report={report} />
      <Devices report={report} />
      <Incidents report={report} />
      <Measures report={report} />
      <Limits report={report} />
      <ProfileAndPlan report={report} />
      <Timeline report={report} />
      <AgentSteps report={report} />
      <Skills report={report} />
      <Privacy report={report} {...(deletesAt ? { deletesAt } : {})} />
      <Environment report={report} />
    </main>
  );
}

function Limits({ report }: { report: Report }) {
  const limits = report.verdict?.limits ?? [];
  return (
    <div className="row">
      <div className="card">
        <h2>What could not be checked</h2>
        {limits.length > 0 ? (
          <ul className="list">
            {limits.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        ) : (
          <p className="note">Every planned area was checked.</p>
        )}
      </div>
      <div className="card">
        <h2>How to read this report</h2>
        <ul className="list">
          <li>A check is a test with a stated oracle: a standard, a benchmark or a consistency rule.</li>
          <li>A failure is confirmed only when it reproduces, as in a second capture.</li>
          <li>Inconclusive checks are left out of the grade, never counted as failures.</li>
          <li>A check for review needs a person's look; it takes no points from the grade.</li>
          <li>
            Areas follow ISO/IEC 25010:2023, and the report follows the test completion report of ISO/IEC/IEEE
            29119-3.
          </li>
        </ul>
      </div>
    </div>
  );
}

function Privacy({ report, deletesAt }: { report: Report; deletesAt?: string }) {
  const redactions = Object.entries(report.privacy.redactions).filter(([, n]) => n > 0);
  return (
    <Section title="Privacy" note="What this run kept, and what it masked (docs/PRIVACY.md)" id="privacy">
      <div className="card">
        <ul className="list">
          <li>
            Redactions:{' '}
            {redactions.length > 0
              ? redactions.map(([kind, n]) => `${n} ${kind}`).join(', ')
              : 'none were needed'}
            .
          </li>
          <li>Screenshots are masked, analysed in memory during the run and never kept.</li>
          <li>
            {report.privacy.claudeUsed
              ? 'Claude was on: redacted findings and short page texts may have been sent to its API.'
              : 'Nothing was sent to Claude.'}
          </li>
          <li>
            {deletesAt
              ? `This report is deleted on ${dateTime(deletesAt)}.`
              : 'Stored reports are deleted after the retention period.'}
          </li>
        </ul>
      </div>
    </Section>
  );
}

function Environment({ report }: { report: Report }) {
  const { environment: e } = report;
  return (
    <Section title="Environment" note="So a result can be reproduced and two runs compared" id="environment">
      <div className="card">
        <dl className="dl">
          <div>
            <dt>Engine</dt>
            <dd className="mono">{e.engine}</dd>
          </div>
          <div>
            <dt>Node.js</dt>
            <dd className="mono">{e.node}</dd>
          </div>
          <div>
            <dt>Playwright</dt>
            <dd className="mono">{e.playwright}</dd>
          </div>
          <div>
            <dt>Browsers</dt>
            <dd className="mono">
              {Object.entries(e.browsers)
                .map(([k, v]) => `${k} ${v}`)
                .join(', ') || 'none opened'}
            </dd>
          </div>
          <div>
            <dt>Operating system</dt>
            <dd className="mono">{e.os}</dd>
          </div>
          <div>
            <dt>Report schema</dt>
            <dd className="mono">v{report.schemaVersion}</dd>
          </div>
        </dl>
      </div>
    </Section>
  );
}
