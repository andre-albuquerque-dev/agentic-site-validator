import { startTransition, useEffect, useState } from 'react';
import { Empty, ErrorState, Loading, TopBar } from '../components/ui.tsx';
import { api, ApiError, exportLinks, type Report, type ReportSummary } from '../lib/api.ts';
import { dateTime } from '../lib/format.ts';
import { ReportView } from '../report/ReportView.tsx';

type Load =
  | { state: 'loading' }
  | { state: 'error'; message: string; missing: boolean }
  | { state: 'ready'; report: Report; summary?: ReportSummary };

function useReport(runId: string): Load {
  const [load, setLoad] = useState<Load>({ state: 'loading' });

  useEffect(() => {
    let live = true;
    setLoad({ state: 'loading' });
    Promise.all([api.report(runId), api.reports().catch(() => [])])
      .then(([report, list]) => {
        const summary = list.find((s) => s.runId === runId);
        // A report is thousands of elements: a transition renders them in short slices, so the page
        // still answers a tap, where one update would hold a phone's main thread for half a second.
        startTransition(() => {
          if (live) setLoad(summary ? { state: 'ready', report, summary } : { state: 'ready', report });
        });
      })
      .catch((error: unknown) => {
        if (!live) return;
        const missing = error instanceof ApiError && error.status === 404;
        setLoad({ state: 'error', missing, message: error instanceof Error ? error.message : String(error) });
      });
    return () => {
      live = false;
    };
  }, [runId]);
  return load;
}

function NotReady({ load }: { load: Exclude<Load, { state: 'ready' }> }) {
  if (load.state === 'loading') {
    return (
      <>
        <TopBar context="Report" />
        <main className="page" id="main" tabIndex={-1}>
          <Loading label="Loading the report" />
        </main>
      </>
    );
  }
  return (
    <>
      <TopBar context="Report" />
      <main className="page" id="main" tabIndex={-1}>
        {load.missing ? (
          <Empty
            title="This report is not here"
            detail="It was deleted, by you or by retention, or the run never finished."
            action={
              <a className="btn" href="#/">
                See stored reports
              </a>
            }
          />
        ) : (
          <ErrorState
            title="The report did not load"
            detail={load.message}
            action={
              <a className="btn" href="#/">
                Back to the start
              </a>
            }
          />
        )}
      </main>
    </>
  );
}

export function ReportScreen({ runId }: { runId: string }) {
  const load = useReport(runId);
  if (load.state !== 'ready') return <NotReady load={load} />;
  const { report, summary } = load;
  const links = exportLinks(report.runId);
  // The renderer and the stylesheet load on the first export only: most visits never export.
  const exportHtml = async () => {
    const [{ download, reportHtml }, { default: css }] = await Promise.all([
      import('../report/export-html.tsx'),
      import('../styles/app.css?inline'),
    ]);
    download(`report-${report.runId}.html`, reportHtml(report, css, summary?.deletesAt), 'text/html');
  };
  return (
    <>
      <TopBar context={`Report of ${dateTime(report.startedAt)}`}>
        <a className="btn" href={links.json} download>
          Export JSON
        </a>
        <button type="button" className="btn" onClick={() => void exportHtml()}>
          Export HTML
        </button>
        <a className="btn btn-primary" href={links.junit} download>
          JUnit XML for CI
        </a>
      </TopBar>
      <ReportView report={report} {...(summary ? { deletesAt: summary.deletesAt } : {})} />
    </>
  );
}
