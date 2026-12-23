/** Everything the run logged, folded, for whoever checks or repeats it. */
import type { ReactNode } from 'react';
import type { Report } from '@agentic-site-validator/engine';
import { Status } from '../components/pen.tsx';
import { Fold, Jump, TableBox } from '../components/ui.tsx';
import { useCopy } from '../i18n/copy.tsx';
import { exportLinks } from '../lib/api.ts';
import {
  anchorOf,
  claudeCost,
  definition,
  findingsById,
  type Outcome,
  outcomesOf,
  screensReached,
  skillsOf,
  sourcesOf,
  tally,
} from '../lib/report.ts';
import { Source } from './Explained.tsx';

/** Names a specialist, or the lead and the judge by the engine's own word. */
function useAgentName() {
  const { agents } = useCopy().ui;
  return (id: string) => (id in agents ? agents[id as keyof typeof agents].name : id);
}

export function Checks({ outcomes }: { outcomes: readonly Outcome[] }) {
  const { ui, format, check } = useCopy();
  const { record } = ui.report;
  /** What set the status: the criterion's own measure, or the reason and measures in the engine's words. */
  const seen = ({ checkId, status, results }: Outcome) => {
    const [telling] = results.filter((r) => r.status === status);
    const { threshold, design } = definition(checkId) ?? {};
    const label = check(checkId)?.measure;
    const own = telling?.measurements.find((m) => m.name === (threshold?.metric ?? design?.label));
    if (own && label) return `${label}: ${format.measure(own.value, own.unit)}`;
    const measures = (telling?.measurements ?? []).slice(0, 2);
    return (
      <span lang="en">
        {telling?.reason ?? measures.map((m) => `${m.name}: ${format.measure(m.value, m.unit)}`).join(', ')}
      </span>
    );
  };
  return (
    <TableBox label={record.checks}>
      <table className="table checks">
        <thead>
          <tr>
            <th scope="col">{record.criterion}</th>
            <th scope="col">{record.result}</th>
            <th scope="col">{record.detail}</th>
            <th scope="col">{record.source}</th>
          </tr>
        </thead>
        <tbody>
          {outcomes.map((outcome) => (
            <tr key={outcome.checkId}>
              <th scope="row">
                {check(outcome.checkId)?.name ?? outcome.checkId}
                <code translate="no">{outcome.checkId}</code>
              </th>
              <td>
                <Status status={outcome.status} />
              </td>
              <td>{seen(outcome)}</td>
              <td className="small">
                <Source checkId={outcome.checkId} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableBox>
  );
}

/** Findings that share their proof, counted once (ADR-0008). */
function Incidents({ report }: { report: Report }) {
  const { ui, check } = useCopy();
  const { record } = ui.report;
  const findings = findingsById(report);
  const shared = report.incidents.filter((i) => i.findingIds.length > 1);
  if (shared.length === 0) return null;
  return (
    <Fold summary={record.incidents}>
      <p className="quiet">{record.incidentsNote}</p>
      <ul className="proof">
        {shared.map(({ id, findingIds, sharedEvidence }) => {
          const ids = [...new Set(findingIds.flatMap((f) => findings.get(f)?.checkId ?? []))];
          return (
            <li key={id}>
              <ul className="plain-list">
                {ids.map((checkId) => (
                  <li key={checkId}>
                    <Jump to={anchorOf(checkId)}>{check(checkId)?.problem ?? checkId}</Jump>
                  </li>
                ))}
              </ul>
              {sharedEvidence.length > 0 && <pre translate="no">{sharedEvidence.join('\n')}</pre>}
            </li>
          );
        })}
      </ul>
    </Fold>
  );
}

function Pairs({ pairs }: { pairs: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="facts-list">
      {pairs.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ProfileAndPlan({ report: { profile, plan } }: { report: Report }) {
  const { ui } = useCopy();
  const { record } = ui.report;
  const nameOf = useAgentName();
  if (!profile && !plan) return null;
  return (
    <Fold summary={record.profile}>
      {profile && (
        <Pairs
          pairs={[
            [record.pageType, ui.pageTypes[profile.pageType]],
            [record.rendering, profile.rendering],
            [record.language, profile.language.declared ?? profile.language.text ?? record.undeclared],
            [record.technologies, profile.technologies.join(', ') || record.notFound],
            [record.features, profile.features.join(', ') || record.notFound],
          ]}
        />
      )}
      {plan && (
        <ul className="bullets" lang="en">
          {plan.agents.map((a) => (
            <li key={a.agentId}>
              <strong>{nameOf(a.agentId)}</strong>: {a.reason}. {a.scenarios.map((s) => s.id).join(', ')}
              {a.skippedScenarios.length > 0 &&
                `. Skipped: ${a.skippedScenarios.map((s) => `${s.id} (${s.reason})`).join(', ')}`}
            </li>
          ))}
          {plan.skipped.map((s) => (
            <li key={s.agentId}>
              <strong>{nameOf(s.agentId)}</strong>: {s.reason}
            </li>
          ))}
        </ul>
      )}
    </Fold>
  );
}

/** One bar per agent, on the run's own clock (report/timeline.ts). */
function Timeline({ report }: { report: Report }) {
  const { ui, format } = useCopy();
  const { record } = ui.report;
  const nameOf = useAgentName();
  if (report.timeline.length === 0) return null;
  const start = Date.parse(report.startedAt);
  const span = Math.max(1, report.durationMs);
  const share = (ms: number) => `${String(Math.min(100, Math.max(0.5, (ms / span) * 100)))}%`;
  return (
    <Fold summary={record.timeline}>
      <ul className="timeline">
        {report.timeline.map((t) => (
          <li key={t.agentId}>
            <span>{nameOf(t.agentId)}</span>
            <span className="timeline-lane" aria-hidden="true">
              <span style={{ left: share(Date.parse(t.startedAt) - start), width: share(t.durationMs) }} />
            </span>
            <span>
              {format.duration(t.durationMs)}
              {t.attempts > 1 && `, ${record.attempts(t.attempts)}`}
            </span>
          </li>
        ))}
      </ul>
    </Fold>
  );
}

function Steps({ report }: { report: Report }) {
  const { ui, format } = useCopy();
  const { record } = ui.report;
  const nameOf = useAgentName();
  if (report.agents.length === 0) return null;
  return (
    <Fold summary={record.steps}>
      {report.agents.map((a) => (
        <Fold
          key={a.agentId}
          summary={`${nameOf(a.agentId)}: ${record.stepCount(a.steps.length)}, ${format.duration(a.durationMs)}`}
        >
          <div lang="en">
            {a.reason && <p>{a.reason}</p>}
            <ul className="bullets small">
              {a.steps.map((s, i) => (
                <li key={`${s.name}-${String(i)}`}>
                  {s.name}: {s.status}, {format.duration(s.durationMs)}
                  {s.attempt > 1 && `, attempt ${String(s.attempt)}`}
                  {s.note && `. ${s.note}`}
                </li>
              ))}
              {a.coverage.capsReached.length > 0 && (
                <li>Limits reached: {a.coverage.capsReached.join(', ')}</li>
              )}
            </ul>
          </div>
        </Fold>
      ))}
    </Fold>
  );
}

function Skills({ report }: { report: Report }) {
  const { record } = useCopy().ui.report;
  const nameOf = useAgentName();
  const skills = skillsOf(report);
  if (skills.length === 0) return null;
  return (
    <Fold summary={record.skills}>
      <ul className="bullets small" lang="en">
        {skills.map(({ agentId, name, note }) => (
          <li key={`${agentId}-${name}`}>
            <strong>{nameOf(agentId)}</strong>: <code translate="no">{name}</code>, {note}
          </li>
        ))}
      </ul>
    </Fold>
  );
}

function Environment({ report: { environment, schemaVersion, runId } }: { report: Report }) {
  const { record } = useCopy().ui.report;
  const browsers = Object.entries(environment.browsers).map(([name, version]) => `${name} ${version}`);
  return (
    <Fold summary={record.environment}>
      <Pairs
        pairs={[
          [record.engine, `${environment.engine}, Playwright ${environment.playwright}`],
          [record.browsers, browsers.join(', ') || record.notFound],
          [record.system, `${environment.os}, Node ${environment.node}`],
          [record.schema, String(schemaVersion)],
          ['ID', <code key="id">{runId}</code>],
        ]}
      />
    </Fold>
  );
}

/** The five stages of ISO/IEC 25040, each with this run's numbers. */
function Stages({ report }: { report: Report }) {
  const { ui, format } = useCopy();
  const { stagesTitle, stages } = ui.report.record;
  const outcomes = outcomesOf(report);
  const { passed, failed, review, evaluated, all } = tally(outcomes);
  const results = outcomes.flatMap((o) => o.results);
  const screens = screensReached(report).reached.length;
  const ran = report.agents.filter((a) => a.checks.length > 0).length;
  if (!report.verdict) return null;
  return (
    <Fold summary={stagesTitle}>
      <ol className="bullets">
        <li>{stages.establish(ui.pageTypes[report.profile?.pageType ?? 'unknown'])}</li>
        <li>{stages.specify(all)}</li>
        <li>{stages.design(ran, screens)}</li>
        <li>{stages.execute(format.number(results.length), format.duration(report.durationMs))}</li>
        <li>{stages.conclude(passed, failed, review, all - evaluated)}</li>
      </ol>
    </Fold>
  );
}

/** Who evaluated what, and on whose word. */
function Agents({ report }: { report: Report }) {
  const { ui, format } = useCopy();
  const { record } = ui.report;
  const outcomes = outcomesOf(report);
  const missing = report.verdict?.technical.missing ?? [];
  const rows = [
    ...report.agents.map(({ agentId }) => agentId),
    ...missing.filter((id) => !report.agents.some((a) => a.agentId === id)),
  ];
  if (rows.length === 0) return null;
  return (
    <Fold summary={record.agentsTitle}>
      <TableBox label={record.agentsTitle}>
        <table className="table agents">
          <thead>
            <tr>
              <th scope="col">{record.agent}</th>
              <th scope="col" className="number">
                {record.criteria}
              </th>
              <th scope="col">{record.sources}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((agentId) => {
              const own = outcomes.filter((o) => o.agentId === agentId).map((o) => o.checkId);
              const sources = format.list(sourcesOf(own).map((s) => s.source));
              return (
                <tr key={agentId}>
                  <th scope="row">{ui.agents[agentId].name}</th>
                  <td className="number">{format.number(own.length)}</td>
                  <td>{missing.includes(agentId) ? record.notRun : sources || record.ownRules}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableBox>
    </Fold>
  );
}

/** The kinds of data the engine covers (safety/redaction.ts), as a reader knows them; the others are credentials. */
const COVERED = {
  email: 'email',
  cpf: 'cpf',
  cnpj: 'cnpj',
  phone: 'phone',
  card: 'card',
  ip: 'ip',
  'url-param': 'parameter',
} as const;

/** What was covered, by kind, the most frequent first; empty when nothing was. */
function useCovered({ redactions }: Report['privacy']): string {
  const { ui, format } = useCopy();
  const { kinds } = ui.report.record;
  const totals = new Map<keyof typeof kinds, number>();
  for (const [type, n] of Object.entries(redactions)) {
    const kind = type in COVERED ? COVERED[type as keyof typeof COVERED] : 'credential';
    if (n > 0) totals.set(kind, (totals.get(kind) ?? 0) + n);
  }
  const counted = [...totals].sort(([, a], [, b]) => b - a);
  return format.list(counted.map(([kind, n]) => `${format.number(n)} ${kinds[kind][n === 1 ? 0 : 1]}`));
}

/** What was covered, what left the machine and how long the report is kept. */
export function Privacy({ report, deletesAt }: { report: Report; deletesAt?: string | undefined }) {
  const { ui, format } = useCopy();
  const { record } = ui.report;
  const { privacy, verdict } = report;
  const covered = useCovered(privacy);
  const cost = claudeCost(report);
  const sentences = [
    record.textOnly,
    covered ? record.covered(covered) : record.nothingCovered,
    privacy.claudeUsed ? record.claudeOn : record.claudeOff,
    verdict?.design.review && record.claudeImages,
    cost !== undefined && record.claudeCost(format.dollars(cost)),
    deletesAt && record.deletes(format.dateTime(deletesAt)),
  ].filter((s) => typeof s === 'string');
  return (
    <div className="block privacy" data-testid="privacy">
      <h3>{record.privacy}</h3>
      <p>{sentences.join(' ')}</p>
    </div>
  );
}

export function Exports({ runId }: { runId: string }) {
  const { record } = useCopy().ui.report;
  const links = exportLinks(runId);
  return (
    <Fold summary={record.exports}>
      <p>{record.exportsNote}</p>
      <div className="actions">
        <a className="btn" href={links.json} download>
          {record.json}
        </a>
        <a className="btn" href={links.junit} download>
          {record.junit}
        </a>
      </div>
    </Fold>
  );
}

/** What the run did, step by step. */
export function Record({ report }: { report: Report }) {
  return (
    <>
      <Stages report={report} />
      <Agents report={report} />
      <Incidents report={report} />
      <ProfileAndPlan report={report} />
      <Timeline report={report} />
      <Steps report={report} />
      <Skills report={report} />
      <Environment report={report} />
    </>
  );
}
