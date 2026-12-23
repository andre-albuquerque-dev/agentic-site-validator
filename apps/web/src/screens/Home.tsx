/** The start page: the question a visitor has, the field that answers it, and why to trust the answer. */
import { useEffect, useRef, useState } from 'react';
import { Jump, Notice, TopBar } from '../components/ui.tsx';
import { Example } from '../home/Example.tsx';
import { Sections } from '../home/Sections.tsx';
import { StartForm } from '../home/StartForm.tsx';
import { StoredReports } from '../home/StoredReports.tsx';
import { useCopy, useDocument } from '../i18n/copy.tsx';
import { api, type RunView } from '../lib/api.ts';
import { shortUrl } from '../lib/format.ts';
import { CRITERIA } from '../lib/report.ts';
import { href } from '../lib/route.ts';

function ActiveRun() {
  const { active } = useCopy().ui.home;
  const [run, setRun] = useState<RunView | undefined>();
  useEffect(() => {
    api.activeRun().then(setRun, () => {
      setRun(undefined);
    });
  }, []);
  if (!run || run.end) return null;
  return (
    <Notice
      tone="marker"
      title={active.title(shortUrl(run.url))}
      detail={active.detail}
      action={
        <a className="btn" href={href({ name: 'run', runId: run.runId })}>
          {active.follow}
        </a>
      }
    />
  );
}

export function Home({
  url,
  allowLocal,
  allowClaude,
}: {
  /** An address to grade again, already typed. */
  url?: string | undefined;
  allowLocal: boolean;
  allowClaude: boolean;
}) {
  const { ui } = useCopy();
  const { home } = ui;
  const field = useRef<HTMLInputElement>(null);
  useDocument(ui.meta.title);
  return (
    <>
      <TopBar />
      <main id="main" tabIndex={-1}>
        <div className="hero">
          <div className="wrap">
            <h1>{home.title}</h1>
            <p className="lead">{home.lead(CRITERIA)}</p>
          </div>
        </div>
        <div className="hero-desk">
          <div className="wrap">
            <ActiveRun />
            <StartForm field={field} initialUrl={url} allowLocal={allowLocal} allowClaude={allowClaude}>
              <Example />
            </StartForm>
            <p className="trust">
              {home.trust.text} <Jump to="basis-title">{home.trust.link}</Jump>
            </p>
          </div>
        </div>
        <StoredReports />
        <Sections />
        <div className="last">
          <div className="wrap">
            <h2>{home.last.title}</h2>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                field.current?.scrollIntoView({ block: 'center' });
                field.current?.focus({ preventScroll: true });
              }}
            >
              {home.last.button}
            </button>
          </div>
        </div>
      </main>
    </>
  );
}
