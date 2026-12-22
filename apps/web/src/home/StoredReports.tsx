/** The report cards kept on this computer: to open again, or to delete. */
import { useEffect, useState } from 'react';
import { GradeMark } from '../components/pen.tsx';
import { Breaks, Fold, Notice } from '../components/ui.tsx';
import { useCopy } from '../i18n/copy.tsx';
import { api, type GradeSummary, type ReportSummary } from '../lib/api.ts';
import { shortUrl } from '../lib/format.ts';
import { href } from '../lib/route.ts';

type Reports =
  { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; list: ReportSummary[] };

function useReports() {
  const [reports, setReports] = useState<Reports>({ state: 'loading' });
  const refresh = () => {
    api.reports().then(
      (list) => {
        setReports({ state: 'ready', list });
      },
      (error: unknown) => {
        setReports({ state: 'error', message: error instanceof Error ? error.message : String(error) });
      },
    );
  };
  useEffect(refresh, []);
  return { reports, refresh };
}

/** A destructive button that asks once more before it acts. */
function ConfirmButton({
  label,
  confirm,
  names,
  onConfirm,
}: {
  label: string;
  confirm: string;
  /** Both labels with what they act on, for screen readers, where the visible ones are short. */
  names?: { label: string; confirm: string };
  onConfirm: () => void;
}) {
  const { keep } = useCopy().ui.home.reports;
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <button
        type="button"
        className="btn btn-danger"
        aria-label={names?.label}
        onClick={() => {
          setAsking(true);
        }}
      >
        {label}
      </button>
    );
  return (
    <span className="actions">
      <button type="button" className="btn btn-danger" aria-label={names?.confirm} onClick={onConfirm}>
        {confirm}
      </button>
      <button
        type="button"
        className="btn"
        onClick={() => {
          setAsking(false);
        }}
      >
        {keep}
      </button>
    </span>
  );
}

function Graded({ name, grade: { grade, score } }: { name: string; grade: GradeSummary }) {
  const { ui, format } = useCopy();
  return (
    <div>
      <dt>{name}</dt>
      <dd>
        {grade === null || score === null ? (
          <span className="ink-pencil">{ui.home.reports.noGrade}</span>
        ) : (
          <>
            <GradeMark grade={grade} small />
            {format.number(score)}
          </>
        )}
      </dd>
    </div>
  );
}

function Stored({ report, onDelete }: { report: ReportSummary; onDelete: () => void }) {
  const { ui, format } = useCopy();
  const words = ui.home.reports;
  const site = shortUrl(report.url);
  return (
    <li>
      <div className="stored-page">
        <a href={href({ name: 'report', runId: report.runId })}>
          <Breaks>{site}</Breaks>
        </a>
        <p className="small quiet">
          {words.kept(format.dateTime(report.startedAt), format.date(report.deletesAt))}
        </p>
      </div>
      {report.status === 'completed' ? (
        <dl>
          <Graded name={words.design} grade={report.design} />
          <Graded name={words.technical} grade={report.technical} />
        </dl>
      ) : (
        <p className="ink-pencil">{words.ended[report.status]}</p>
      )}
      <ConfirmButton
        label={words.delete}
        confirm={words.confirmDelete}
        names={{ label: words.deleteOne(site), confirm: words.confirmOne(site) }}
        onConfirm={onDelete}
      />
    </li>
  );
}

/** The latest stay in sight; the others would push the rest of the page out of it. */
const IN_SIGHT = 4;

function List({ list, after }: { list: ReportSummary[]; after: (action: Promise<unknown>) => void }) {
  const words = useCopy().ui.home.reports;
  const stored = (reports: ReportSummary[]) => (
    <ul className="stored">
      {reports.map((report) => (
        <Stored
          key={report.runId}
          report={report}
          onDelete={() => {
            after(api.deleteReport(report.runId));
          }}
        />
      ))}
    </ul>
  );
  const older = list.slice(IN_SIGHT);
  return (
    <>
      {stored(list.slice(0, IN_SIGHT))}
      {older.length > 0 && <Fold summary={words.older(older.length)}>{stored(older)}</Fold>}
      {list.length > 1 && (
        <div>
          <ConfirmButton
            label={words.deleteAll}
            confirm={words.confirmAll(list.length)}
            onConfirm={() => {
              after(api.deleteAllReports());
            }}
          />
        </div>
      )}
    </>
  );
}

/** Nothing shows until there is a report to list: an empty table would only stand in a newcomer's way. */
export function StoredReports() {
  const { ui } = useCopy();
  const { reports, refresh } = useReports();
  const words = ui.home.reports;
  if (reports.state === 'loading' || (reports.state === 'ready' && reports.list.length === 0)) return null;
  return (
    <section className="part reports" aria-labelledby="reports-title">
      <div className="wrap reports-list">
        {reports.state === 'error' ? (
          <Notice
            tone="error"
            title={words.errorTitle}
            raw={reports.message}
            action={
              <button className="btn" type="button" onClick={refresh}>
                {words.retry}
              </button>
            }
          />
        ) : (
          <>
            <header className="part-head">
              <h2 id="reports-title">{words.title}</h2>
              <p>{words.note}</p>
            </header>
            <List
              list={reports.list}
              after={(action) => {
                void action.catch(() => undefined).then(refresh);
              }}
            />
          </>
        )}
      </div>
    </section>
  );
}
