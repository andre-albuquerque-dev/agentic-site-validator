import { startTransition, useEffect, useState } from 'react';
import { Loading, Notice, TopBar } from '../components/ui.tsx';
import { useCopy, useDocument } from '../i18n/copy.tsx';
import { api, ApiError, type Report, type ReportSummary } from '../lib/api.ts';
import { shortUrl } from '../lib/format.ts';
import { previousOf } from '../lib/report.ts';
import { href } from '../lib/route.ts';
import { ReportView } from '../report/ReportView.tsx';
import { useSaveDialog } from '../report/SaveReport.tsx';

interface Loaded {
  report: Report;
  deletesAt?: string | undefined;
  previous?: ReportSummary | undefined;
}

type Load =
  | { state: 'loading' }
  | { state: 'error'; message: string; missing: boolean }
  | ({ state: 'ready' } & Loaded);

function useReport(runId: string): Load {
  const [load, setLoad] = useState<Load>({ state: 'loading' });

  useEffect(() => {
    let live = true;
    setLoad({ state: 'loading' });
    Promise.all([api.report(runId), api.reports().catch(() => [])])
      .then(([report, list]) => {
        const deletesAt = list.find((s) => s.runId === runId)?.deletesAt;
        // A report is thousands of elements: a transition renders them in short slices, so the page
        // still answers a tap, where one update would hold a phone's main thread for half a second.
        startTransition(() => {
          if (live) setLoad({ state: 'ready', report, deletesAt, previous: previousOf(report, list) });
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
  const { ui } = useCopy();
  const { report } = ui;
  useDocument(
    load.state === 'loading' ? report.loading : load.missing ? report.missingTitle : report.errorTitle,
  );
  return (
    <>
      <TopBar />
      <main className="wrap part" id="main" tabIndex={-1}>
        {load.state === 'loading' ? (
          <Loading label={report.loading} />
        ) : (
          <Notice
            tone={load.missing ? 'plain' : 'error'}
            title={load.missing ? report.missingTitle : report.errorTitle}
            detail={load.missing ? report.missing : undefined}
            raw={load.missing ? undefined : load.message}
            action={
              <a className="btn" href="#/">
                {ui.live.seeReports}
              </a>
            }
          />
        )}
      </main>
    </>
  );
}

function Ready({ report, deletesAt, previous }: Loaded) {
  const { ui } = useCopy();
  useDocument(ui.meta.report(shortUrl(report.url)));
  const { ask, dialog } = useSaveDialog({ report, deletesAt, previous });
  return (
    <>
      <TopBar>
        <a className="btn-quiet" href="#/">
          {ui.bar.evaluate}
        </a>
      </TopBar>
      <ReportView
        report={report}
        deletesAt={deletesAt}
        previous={previous}
        actions={
          <>
            <button type="button" className="btn btn-primary" onClick={ask}>
              {ui.report.save}
            </button>
            <a className="btn" href={href({ name: 'home', url: report.url })}>
              {ui.report.again}
            </a>
          </>
        }
      />
      {dialog}
    </>
  );
}

export function ReportScreen({ runId }: { runId: string }) {
  const load = useReport(runId);
  return load.state === 'ready' ? <Ready {...load} /> : <NotReady load={load} />;
}
