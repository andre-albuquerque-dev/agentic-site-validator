import type { ReactNode } from 'react';
import type { CheckStatus } from '@agentic-site-validator/engine';
import { STATUS_LABEL } from '../lib/format.ts';
import { STATUS_ORDER } from '../lib/report-views.ts';

export type ChipKind = CheckStatus | 'running' | 'waiting' | 'plain';

/** A status as a colour pair and a shape, with its word always written (DESIGN.md, Status). */
export function Chip({ kind, children }: { kind: ChipKind; children?: ReactNode }) {
  const label = children ?? (kind in STATUS_LABEL ? STATUS_LABEL[kind as CheckStatus] : kind);
  return <span className={`chip s-${kind}`}>{label}</span>;
}

/** Check counts as one stacked bar, described in words for screen readers, then one chip per status. */
export function StatusBar({
  counts,
  waiting = 0,
}: {
  counts: Record<CheckStatus, number>;
  waiting?: number;
}) {
  const total = STATUS_ORDER.reduce((sum, s) => sum + counts[s], 0) + waiting;
  const words = STATUS_ORDER.filter((s) => counts[s] > 0).map(
    (s) => `${counts[s]} ${STATUS_LABEL[s].toLowerCase()}`,
  );
  if (waiting > 0) words.push(`${waiting} still to run`);
  const order: CheckStatus[] = ['passed', 'failed', 'review', 'inconclusive', 'not-applicable'];
  return (
    <div className="stack">
      <div className="stacked" role="img" aria-label={words.length ? words.join(', ') : 'No checks yet'}>
        {total > 0 &&
          order
            .filter((s) => counts[s] > 0)
            .map((s) => (
              <span key={s} className={`b-${s}`} style={{ width: `${(counts[s] / total) * 100}%` }} />
            ))}
      </div>
      <div className="chips">
        {order.map((s) => (
          <Chip key={s} kind={s}>
            {counts[s]} {STATUS_LABEL[s].toLowerCase()}
          </Chip>
        ))}
        {waiting > 0 && <Chip kind="waiting">{waiting} to run</Chip>}
      </div>
    </div>
  );
}

export function Track({
  value,
  running = false,
  label,
}: {
  value: number;
  running?: boolean;
  label: string;
}) {
  const width = Math.max(0, Math.min(100, value));
  return (
    <div className={running ? 'track is-running' : 'track'} role="img" aria-label={label}>
      <span style={{ width: `${width}%` }} />
    </div>
  );
}

export function Section({
  title,
  note,
  children,
  id,
}: {
  title: string;
  note?: ReactNode;
  children: ReactNode;
  id?: string;
}) {
  return (
    <section className="section" aria-labelledby={id ? `${id}-title` : undefined} data-testid={id}>
      <div className="section-head">
        <h2 id={id ? `${id}-title` : undefined}>{title}</h2>
        {note !== undefined && <span className="note">{note}</span>}
      </div>
      {children}
    </section>
  );
}

export function Loading({ label }: { label: string }) {
  return (
    <div className="card state" aria-busy="true">
      <span className="visually-hidden">{label}</span>
      <div className="skeleton" style={{ width: '40%' }} />
      <div className="skeleton skeleton-block" style={{ width: '100%' }} />
    </div>
  );
}

export function ErrorState({ title, detail, action }: { title: string; detail: string; action?: ReactNode }) {
  return (
    <div className="card state state-error" role="alert">
      <h2>{title}</h2>
      <p>{detail}</p>
      {action}
    </div>
  );
}

export function Empty({ title, detail, action }: { title: string; detail: string; action?: ReactNode }) {
  return (
    <div className="card state">
      <h2>{title}</h2>
      <p className="note">{detail}</p>
      {action}
    </div>
  );
}

export function Mark() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="var(--color-bar-accent)"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <path d="M8 12.5l2.6 2.6L16.2 9" />
    </svg>
  );
}

/** The dark top bar: product name, the run in context, and its actions. */
export function TopBar({ context, children }: { context?: ReactNode; children?: ReactNode }) {
  return (
    <header className="bar">
      {/* Moves focus without touching the hash, which holds the screen's route. */}
      <a
        className="skip-link"
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        Skip to content
      </a>
      <div className="bar-inner">
        <a className="brand" href="#/">
          <Mark />
          <strong translate="no">Agentic Site Validator</strong>
          {context !== undefined && <span className="brand-context">{context}</span>}
        </a>
        {children !== undefined && <div className="bar-actions">{children}</div>}
      </div>
    </header>
  );
}
