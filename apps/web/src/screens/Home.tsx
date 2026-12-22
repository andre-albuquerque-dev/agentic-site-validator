import { useEffect, useState, type ReactNode, type SyntheticEvent } from 'react';
import { Chip, Empty, ErrorState, Loading, Section, TopBar } from '../components/ui.tsx';
import { api, ApiError, type ReportSummary, type RunView } from '../lib/api.ts';
import { dateTime, shortUrl } from '../lib/format.ts';
import { href } from '../lib/route.ts';

/** 32 hexadecimal characters, the ownership token's shape (ADR-0004). */
export function newToken(
  random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n)),
): string {
  return [...random(16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function proofLocation(url: string, token: string): string | undefined {
  try {
    const { origin } = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    return `${origin}/agentic-site-validator-${token}.txt`;
  } catch {
    return undefined;
  }
}

export function Home({ allowLocal, allowClaude }: { allowLocal: boolean; allowClaude: boolean }) {
  const [active, setActive] = useState<RunView | undefined>();
  useEffect(() => {
    api.activeRun().then(setActive, () => {
      setActive(undefined);
    });
  }, []);
  return (
    <>
      <TopBar context="Validate a public page" />
      <main className="page" id="main" tabIndex={-1}>
        <section className="title">
          <h1>Validate a page</h1>
          <p className="note">
            Six agents check design, layout on eight devices, the DOM, the console, the network and
            performance, and every result cites its standard.
          </p>
        </section>
        {active && !active.end && (
          <div className="alert" role="status">
            <strong>A run is going: {shortUrl(active.url)}</strong>
            <span>One run at a time, since a run uses the whole machine.</span>
            <a className="btn" href={href({ name: 'run', runId: active.runId })}>
              Follow it
            </a>
          </div>
        )}
        <StartForm allowLocal={allowLocal} allowClaude={allowClaude} />
        <StoredReports />
      </main>
    </>
  );
}

interface StartChoices {
  url: string;
  loadTest: boolean;
  token: string;
  local: boolean;
  claude: boolean;
}

function startOptions({ loadTest, token, local, claude }: StartChoices) {
  return {
    ...(loadTest ? { loadTest: true } : {}),
    ...(loadTest && token ? { ownershipToken: token } : {}),
    ...(local ? { allowLocal: true } : {}),
    ...(claude ? { claude: true } : {}),
  };
}

/** Starts a run and moves to its live screen; a busy server moves to the run already going. */
async function start(choices: StartChoices): Promise<string | undefined> {
  if (!choices.url.trim()) return 'Type the address of the page to validate.';
  try {
    // One run at a time: follow the run already going instead of asking for a second.
    const active = await api.activeRun();
    if (active && !active.end) {
      window.location.hash = href({ name: 'run', runId: active.runId });
      return undefined;
    }
    const run = await api.startRun(choices.url.trim(), startOptions(choices));
    window.location.hash = href({ name: 'run', runId: run.runId });
    return undefined;
  } catch (caught) {
    if (caught instanceof ApiError && caught.runId) {
      window.location.hash = href({ name: 'run', runId: caught.runId });
      return undefined;
    }
    return caught instanceof Error ? caught.message : String(caught);
  }
}

function UrlField({
  url,
  error,
  onChange,
}: {
  url: string;
  error: string | undefined;
  onChange: (url: string) => void;
}) {
  return (
    <div className="field">
      <label htmlFor="url">Page address</label>
      <input
        id="url"
        className="input"
        type="url"
        inputMode="url"
        autoComplete="url"
        placeholder="https://example.com/page"
        value={url}
        onChange={(e) => {
          onChange(e.target.value);
        }}
        aria-invalid={error ? true : undefined}
        aria-describedby="url-help"
      />
      <span id="url-help" className={error ? 'helper is-error' : 'helper'} role={error ? 'alert' : undefined}>
        {error ?? 'Public addresses only. The agents never submit forms, log in or buy.'}
      </span>
    </div>
  );
}

function Checkbox({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (on: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="check">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => {
          onChange(e.target.checked);
        }}
      />
      <span>{children}</span>
    </label>
  );
}

function OwnershipToken({
  url,
  token,
  onToken,
}: {
  url: string;
  token: string;
  onToken: (token: string) => void;
}) {
  const proof = token ? proofLocation(url, token) : undefined;
  return (
    <div className="stack">
      <div className="chips">
        <button
          type="button"
          className="btn"
          onClick={() => {
            onToken(newToken());
          }}
        >
          {token ? 'New token' : 'Create an ownership token'}
        </button>
        {token && (
          <code className="tag" translate="no">
            {token}
          </code>
        )}
      </div>
      {proof && (
        <p className="note">
          Publish a file at <code>{proof}</code> that holds the token, then start. It is valid for 24 hours.
        </p>
      )}
    </div>
  );
}

/** What a run may do only when the server was started with it: `/api/config` says which. */
function Permissions({
  choices,
  set,
  allowLocal,
  allowClaude,
}: {
  choices: StartChoices;
  set: (change: Partial<StartChoices>) => void;
  allowLocal: boolean;
  allowClaude: boolean;
}) {
  return (
    <>
      {allowLocal && (
        <Checkbox
          checked={choices.local}
          onChange={(local) => {
            set({ local });
          }}
        >
          Allow local addresses, for a site on this machine or network.
        </Checkbox>
      )}
      {allowClaude && (
        <Checkbox
          checked={choices.claude}
          onChange={(claude) => {
            set({ claude });
          }}
        >
          Explain the findings with Claude. It sends redacted findings and page text to the Claude API, and
          the account this server uses pays for it. Scores and grades stay the same.
        </Checkbox>
      )}
    </>
  );
}

function StartForm({ allowLocal, allowClaude }: { allowLocal: boolean; allowClaude: boolean }) {
  const [choices, setChoices] = useState<StartChoices>({
    url: '',
    loadTest: false,
    token: '',
    local: false,
    claude: false,
  });
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<StartChoices>) => {
    setChoices((current) => ({ ...current, ...change }));
  };
  const submit = async (event: SyntheticEvent) => {
    event.preventDefault();
    setBusy(true);
    const problem = await start(choices);
    setError(problem);
    setBusy(problem === undefined);
  };
  return (
    <form className="card" onSubmit={(e) => void submit(e)} noValidate>
      <div className="start">
        <UrlField
          url={choices.url}
          error={error}
          onChange={(url) => {
            set({ url });
          }}
        />
        <button className="btn btn-primary" type="submit" disabled={busy}>
          {busy ? 'Starting' : 'Start validation'}
        </button>
      </div>
      <Checkbox
        checked={choices.loadTest}
        onChange={(loadTest) => {
          set({ loadTest });
        }}
      >
        Also run the load test, up to 50 connections for about a minute. It runs only on a site you prove you
        control, and asks you before it starts.
      </Checkbox>
      {choices.loadTest && (
        <OwnershipToken
          url={choices.url}
          token={choices.token}
          onToken={(token) => {
            set({ token });
          }}
        />
      )}
      <Permissions choices={choices} set={set} allowLocal={allowLocal} allowClaude={allowClaude} />
    </form>
  );
}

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

/** A blocked or cancelled run reached no verdict, so it reads as inconclusive, not failed. */
const RESULT_KIND: Record<ReportSummary['status'], 'passed' | 'inconclusive' | 'failed'> = {
  completed: 'passed',
  blocked: 'inconclusive',
  cancelled: 'inconclusive',
  failed: 'failed',
};

/** A destructive button that asks once more before it acts. */
function ConfirmButton({
  label,
  confirm,
  subject,
  onConfirm,
}: {
  label: string;
  confirm: string;
  /** What the buttons act on, for screen readers when the visible label is short. */
  subject?: string;
  onConfirm: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const named = (text: string) => (subject ? `${text} ${subject}` : undefined);
  if (!asking)
    return (
      <button
        type="button"
        className="btn btn-danger"
        aria-label={named(label)}
        onClick={() => {
          setAsking(true);
        }}
      >
        {label}
      </button>
    );
  return (
    <span className="chips">
      <button type="button" className="btn btn-danger" aria-label={named(confirm)} onClick={onConfirm}>
        {confirm}
      </button>
      <button
        type="button"
        className="btn"
        onClick={() => {
          setAsking(false);
        }}
      >
        Keep
      </button>
    </span>
  );
}

function ReportRow({ report, onDelete }: { report: ReportSummary; onDelete: () => void }) {
  return (
    <tr>
      <th scope="row">
        <a href={href({ name: 'report', runId: report.runId })}>{shortUrl(report.url)}</a>
      </th>
      <td data-label="Result">
        <Chip kind={RESULT_KIND[report.status]}>{report.status}</Chip>
      </td>
      <td className="figure" data-label="Grade">
        {report.grade ? `${report.grade}, ${Math.round(report.score ?? 0)}` : 'none'}
      </td>
      <td data-label="Run">{dateTime(report.startedAt)}</td>
      <td data-label="Deleted on">{dateTime(report.deletesAt)}</td>
      <td>
        <ConfirmButton
          label="Delete"
          confirm="Confirm delete"
          subject={`the report of ${shortUrl(report.url)}`}
          onConfirm={onDelete}
        />
      </td>
    </tr>
  );
}

function ReportsHead() {
  return (
    <thead>
      <tr>
        <th scope="col">Page</th>
        <th scope="col">Result</th>
        <th scope="col">Grade</th>
        <th scope="col">Run</th>
        <th scope="col">Deleted on</th>
        <th scope="col">
          <span className="visually-hidden">Actions</span>
        </th>
      </tr>
    </thead>
  );
}

function StoredReports() {
  const { reports, refresh } = useReports();
  const after = (action: Promise<unknown>) => {
    void action.catch(() => undefined).then(refresh);
  };
  if (reports.state === 'loading') return <Loading label="Loading stored reports" />;
  if (reports.state === 'error')
    return (
      <ErrorState
        title="Stored reports did not load"
        detail={reports.message}
        action={
          <button className="btn" type="button" onClick={refresh}>
            Try again
          </button>
        }
      />
    );
  if (reports.list.length === 0)
    return (
      <Empty
        title="No stored reports"
        detail="Reports stay on this machine and are deleted after the retention period. Start a validation above to make one."
      />
    );
  return (
    <Section title="Stored reports" note="On this machine only" id="reports">
      <div className="scroll">
        <table className="table table-wide table-stack">
          <ReportsHead />
          <tbody>
            {reports.list.map((r) => (
              <ReportRow
                key={r.runId}
                report={r}
                onDelete={() => {
                  after(api.deleteReport(r.runId));
                }}
              />
            ))}
          </tbody>
        </table>
      </div>
      <div className="chips">
        <ConfirmButton
          label="Delete all reports"
          confirm={`Delete all ${reports.list.length} reports`}
          onConfirm={() => {
            after(api.deleteAllReports());
          }}
        />
      </div>
    </Section>
  );
}
