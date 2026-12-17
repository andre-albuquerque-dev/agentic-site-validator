import type { Evidence, Report } from '@agentic-site-validator/engine';
import { Chip, Section } from '../components/ui.tsx';
import { AREA_LABEL, CONCURRENCY_LABEL, duration } from '../lib/format.ts';
import { incidentViews, skillsUsed } from '../lib/report-views.ts';

function evidenceLine(e: Evidence): string | undefined {
  switch (e.kind) {
    case 'selector':
      return e.snippet ? `${e.selector}\n${e.snippet}` : e.selector;
    case 'request':
      return `${e.method} ${e.url}${e.status === undefined ? '' : ` → ${e.status}`}`;
    case 'console':
      return `${e.level}: ${e.text}${e.source ? ` (${e.source})` : ''}`;
    case 'note':
      return e.text;
    case 'screenshot':
      return undefined;
  }
}

export function languageOf(language: { declared?: string | undefined; text?: string | undefined }): string {
  return language.declared ?? language.text ?? 'not declared';
}

/** Findings that share evidence, counted once, most severe first (ADR-0008). */
export function Incidents({ report }: { report: Report }) {
  const views = incidentViews(report);
  if (views.length === 0) return null;
  return (
    <Section
      title="Incidents"
      note={`${views.length} incidents; findings that share evidence count once`}
      id="incidents"
    >
      <div className="row">
        {views.map(({ incident, root, findings }) => {
          const lines = findings.flatMap((f) => f.evidence.map(evidenceLine)).filter((l) => l !== undefined);
          return (
            <article className="card" id={incident.id} key={incident.id} style={{ flexBasis: 380 }}>
              <div className="chips">
                <Chip kind={incident.severity === 'info' ? 'plain' : 'failed'}>{incident.severity}</Chip>
                <Chip kind="plain">{root?.confidence ?? 'n/a'}</Chip>
                <span className="tag">{incident.id}</span>
              </div>
              <h3>{root?.title ?? incident.id}</h3>
              {root && <p className="note">{root.description}</p>}
              {lines.length > 0 && (
                <pre className="evidence">{[...new Set(lines)].slice(0, 6).join('\n')}</pre>
              )}
              {root && (
                <p>
                  <strong>Fix:</strong> {root.recommendation}
                </p>
              )}
              <div className="chips">
                {findings
                  .flatMap((f) => f.references)
                  .slice(0, 4)
                  .map((r) => (
                    <a
                      key={`${r.source}${r.clause ?? ''}`}
                      className="cite"
                      href={r.url}
                      rel="noreferrer noopener"
                      target="_blank"
                    >
                      {r.clause ? `${r.source}, ${r.clause}` : r.source}
                    </a>
                  ))}
              </div>
              <span className="small note">
                Seen by{' '}
                {incident.agents
                  .map((a) => (a in AREA_LABEL ? AREA_LABEL[a as keyof typeof AREA_LABEL] : a))
                  .join(', ')}
                : {findings.map((f) => f.id).join(', ')}
              </span>
            </article>
          );
        })}
      </div>
    </Section>
  );
}

function ProfileCard({ profile }: { profile: NonNullable<Report['profile']> }) {
  return (
    <div className="card">
      <h2>Site profile</h2>
      <dl className="dl">
        <div>
          <dt>Page type</dt>
          <dd>{profile.pageType}</dd>
        </div>
        <div>
          <dt>Rendering</dt>
          <dd>{profile.rendering}</dd>
        </div>
        <div>
          <dt>Language</dt>
          <dd>{languageOf(profile.language)}</dd>
        </div>
        <div>
          <dt>Technology</dt>
          <dd>{profile.technologies.join(', ') || 'none detected'}</dd>
        </div>
        <div>
          <dt>Features</dt>
          <dd>{profile.features.join(', ') || 'none detected'}</dd>
        </div>
        {profile.blocked && (
          <div>
            <dt>Blocked</dt>
            <dd>{profile.blocked.reason}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}

function PlanCard({ plan }: { plan: NonNullable<Report['plan']> }) {
  return (
    <div className="card" style={{ flexGrow: 2 }}>
      <h2>Plan</h2>
      <ul className="list">
        {plan.agents.map((a) => (
          <li key={a.agentId}>
            <strong>{AREA_LABEL[a.agentId]}</strong>: {a.reason}. {CONCURRENCY_LABEL[a.concurrency]}.{' '}
            {a.scenarios.length} scenarios
            {a.skippedScenarios.length > 0 &&
              `; skipped ${a.skippedScenarios.map((s) => `${s.id} (${s.reason})`).join(', ')}`}
          </li>
        ))}
        {plan.skipped.map((s) => (
          <li key={s.agentId}>
            <strong>{AREA_LABEL[s.agentId]}</strong> did not run: {s.reason}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What the lead detected, with evidence, and the plan with a reason for each choice (ADR-0009). */
export function ProfileAndPlan({ report }: { report: Report }) {
  const { profile, plan } = report;
  if (!profile && !plan) return null;
  return (
    <Section
      title="Site profile and plan"
      note="What the lead detected, and why each agent ran or did not"
      id="plan"
    >
      <div className="row">
        {profile && <ProfileCard profile={profile} />}
        {plan && <PlanCard plan={plan} />}
      </div>
    </Section>
  );
}

/** One bar per agent, placed on the run's own clock (report/timeline.ts). */
export function Timeline({ report }: { report: Report }) {
  if (report.timeline.length === 0) return null;
  const start = Date.parse(report.startedAt);
  const span = Math.max(1, report.durationMs);
  return (
    <Section title="Timeline" note={`${duration(report.durationMs)} in all`} id="timeline">
      <div className="card timeline">
        {report.timeline.map((t) => {
          const left = ((Date.parse(t.startedAt) - start) / span) * 100;
          const width = Math.max(0.5, (t.durationMs / span) * 100);
          return (
            <div className="timeline-row" key={t.agentId}>
              <span>
                {t.agentId in AREA_LABEL ? AREA_LABEL[t.agentId as keyof typeof AREA_LABEL] : t.agentId}
              </span>
              <div
                className="timeline-lane"
                role="img"
                aria-label={`${t.agentId}: ${duration(t.durationMs)}, ${t.attempts} attempts, ${t.status}`}
              >
                <span
                  className={`t-${t.status}`}
                  style={{ left: `${Math.max(0, left)}%`, width: `${width}%` }}
                />
              </div>
              <span className="figure small">{duration(t.durationMs)}</span>
            </div>
          );
        })}
      </div>
    </Section>
  );
}

/** Each agent's steps, attempts and coverage, folded so the page stays short. */
export function AgentSteps({ report }: { report: Report }) {
  if (report.agents.length === 0) return null;
  return (
    <Section title="Agents" note="Steps with status and duration, and what each agent covered" id="agents">
      <div className="card">
        {report.agents.map((a) => (
          <details key={a.agentId}>
            <summary>
              {AREA_LABEL[a.agentId]}{' '}
              <Chip
                kind={a.status === 'issues' ? 'failed' : a.status === 'passed' ? 'passed' : 'inconclusive'}
              >
                {a.status}
              </Chip>
              <span className="note small">
                {a.steps.length} steps, {a.attempts} attempts, {duration(a.durationMs)}
              </span>
            </summary>
            {a.reason && <p className="note">{a.reason}</p>}
            <ul className="list">
              {a.steps.map((s, i) => (
                <li key={`${s.name}-${i}`}>
                  {s.name}: {s.status}, {duration(s.durationMs)}
                  {s.attempt > 1 ? `, attempt ${s.attempt}` : ''}
                  {s.note ? `. ${s.note}` : ''}
                </li>
              ))}
            </ul>
            {a.coverage.capsReached.length > 0 && (
              <p className="note">Limits reached: {a.coverage.capsReached.join(', ')}</p>
            )}
          </details>
        ))}
      </div>
    </Section>
  );
}

export function Skills({ report }: { report: Report }) {
  const { assigned, drafts } = skillsUsed(report);
  if (assigned.length === 0 && drafts.length === 0) return null;
  return (
    <Section title="Skills" note="Knowledge given to each agent, and why" id="skills">
      <div className="card">
        <ul className="list">
          {assigned.map((s) => (
            <li key={`${s.agentId}-${s.skill.name}`}>
              <strong>{s.agentId}</strong>: <span className="mono">{s.skill.name}</span> ({s.skill.source}),{' '}
              {s.skill.reason}
            </li>
          ))}
          {drafts.map((d) => (
            <li key={`draft-${d.name}`}>
              Draft <span className="mono">{d.name}</span> for {d.agentId}:{' '}
              {d.accepted ? 'accepted' : 'rejected'}, {d.note}
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}
