import { useEffect, useReducer, useState, type Dispatch, type SetStateAction } from 'react';
import { Chip, ErrorState, Section, StatusBar, TopBar, Track } from '../components/ui.tsx';
import { api, type BusEvent, type LoadTestSummary, type RunEnd } from '../lib/api.ts';
import { AREA_LABEL, clock, CONCURRENCY_LABEL, duration, shortUrl } from '../lib/format.ts';
import { EMPTY, fold, type LiveAgent, type LiveState, type StageState } from '../lib/live.ts';
import { href } from '../lib/route.ts';
import { languageOf } from '../report/Details.tsx';
import { checkTitle } from '../report/Summary.tsx';

interface Stream {
  url?: string;
  confirm?: LoadTestSummary | undefined;
  end?: RunEnd;
  lost?: boolean;
}

/** Follows the run over SSE; the browser resends Last-Event-ID on reconnection, so nothing is folded twice (ADR-0034). */
function useRunStream(runId: string): [LiveState, Stream, Dispatch<SetStateAction<Stream>>] {
  const [state, dispatch] = useReducer(
    (s: LiveState, e: BusEvent | 'reset') => (e === 'reset' ? EMPTY : fold(s, e)),
    EMPTY,
  );
  const [stream, setStream] = useState<Stream>({});
  useEffect(() => {
    dispatch('reset');
    setStream({});
    // Events are redacted before they leave the engine; the address as typed comes from the run itself.
    api.run(runId).then(
      (view) => {
        setStream((s) => ({ ...s, url: view.url }));
      },
      () => undefined,
    );
    const source = new EventSource(`/api/runs/${runId}/events`);
    source.addEventListener('event', (m) => {
      dispatch(JSON.parse((m as MessageEvent<string>).data) as BusEvent);
    });
    source.addEventListener('confirm', (m) => {
      setStream((s) => ({ ...s, confirm: JSON.parse((m as MessageEvent<string>).data) as LoadTestSummary }));
    });
    source.addEventListener('done', (m) => {
      source.close();
      setStream((s) => ({
        ...s,
        confirm: undefined,
        end: JSON.parse((m as MessageEvent<string>).data) as RunEnd,
      }));
    });
    source.onerror = () => {
      if (source.readyState === EventSource.CLOSED) setStream((s) => (s.end ? s : { ...s, lost: true }));
    };
    return () => {
      source.close();
    };
  }, [runId]);
  return [state, stream, setStream];
}

function useNow(running: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, [running]);
  return now;
}

/** After a run ends with a report, move to it. */
function useMoveToReport(runId: string, end: RunEnd | undefined) {
  useEffect(() => {
    if (!end || end.status === 'error') return undefined;
    const timer = setTimeout(() => {
      window.location.hash = href({ name: 'report', runId });
    }, 1500);
    return () => {
      clearTimeout(timer);
    };
  }, [end, runId]);
}

function LiveBar({ runId, state, stream }: { runId: string; state: LiveState; stream: Stream }) {
  const running = !stream.end && !stream.lost;
  const now = useNow(running);
  const elapsed = state.startedAt ? now - Date.parse(state.startedAt) : 0;
  const context = state.startedAt
    ? `Run started ${new Date(state.startedAt).toLocaleTimeString('en-GB')}`
    : 'Run';
  const ended = stream.end?.status ?? 'disconnected';
  return (
    <TopBar context={context}>
      {running ? (
        <>
          <Chip kind="running">Running, {clock(elapsed)}</Chip>
          <button
            type="button"
            className="btn"
            onClick={() => {
              void api.cancel(runId).catch(() => undefined);
            }}
          >
            Cancel run
          </button>
        </>
      ) : (
        <Chip kind={ended === 'completed' ? 'passed' : 'inconclusive'}>{ended}</Chip>
      )}
    </TopBar>
  );
}

const LOST = (
  <ErrorState
    title="The live view lost the run"
    detail="The server stopped answering, or it restarted and no longer knows this run. A finished run's report is kept."
    action={
      <a className="btn" href="#/">
        See stored reports
      </a>
    }
  />
);

function Progress({ state }: { state: LiveState }) {
  return (
    <>
      <Stages state={state} />
      <Section
        title="Checkpoints"
        note={state.checks.length === 0 ? 'Checks appear as each one ends' : 'Streamed as each check ends'}
        id="progress"
      >
        <div className="card">
          <StatusBar counts={state.counts} />
        </div>
      </Section>
      <div className="layout-split">
        <div className="main">
          <Agents agents={state.agents} />
          <Feed state={state} />
        </div>
        <aside>
          <Profile state={state} />
        </aside>
      </div>
    </>
  );
}

export function Live({ runId }: { runId: string }) {
  const [state, stream, setStream] = useRunStream(runId);
  useMoveToReport(runId, stream.end);
  return (
    <>
      <LiveBar runId={runId} state={state} stream={stream} />
      <main className="page" id="main" tabIndex={-1}>
        <section className="title">
          <h1>{shortUrl(stream.url ?? state.url ?? '') || 'Starting'}</h1>
          <span className="note">
            The run status as it happens: checks done, what runs now, and what blocks progress.
          </span>
        </section>
        {stream.lost && LOST}
        {stream.end && <EndNotice runId={runId} end={stream.end} />}
        {stream.confirm && (
          <ConfirmLoad
            runId={runId}
            summary={stream.confirm}
            onAnswer={() => {
              // From the current state: the run may have ended while the answer travelled.
              setStream((s) => ({ ...s, confirm: undefined }));
            }}
          />
        )}
        <Progress state={state} />
      </main>
    </>
  );
}

function EndNotice({ runId, end }: { runId: string; end: RunEnd }) {
  if (end.status === 'error')
    return (
      <ErrorState
        title="The run stopped with an error"
        detail={end.reason ?? 'No reason was given.'}
        action={
          <a className="btn" href="#/">
            Back to the start
          </a>
        }
      />
    );
  return (
    <div className="alert" role="status">
      <strong>Run {end.status}. Opening the report.</strong>
      {end.reason && <span>{end.reason}</span>}
      <a className="btn btn-primary" href={href({ name: 'report', runId })}>
        Open the report
      </a>
    </div>
  );
}

function ConfirmLoad({
  runId,
  summary,
  onAnswer,
}: {
  runId: string;
  summary: LoadTestSummary;
  onAnswer: () => void;
}) {
  const answer = (accept: boolean) => {
    void api.confirmLoadTest(runId, accept).finally(onAnswer);
  };
  return (
    <div className="alert" role="alertdialog" aria-labelledby="load-title">
      <strong id="load-title">Start the load test on {shortUrl(summary.url)}?</strong>
      <span>
        {summary.steps.join(', ')} connections, {duration(summary.stepMs)} each, GET requests only, at most{' '}
        {duration(summary.maxDurationMs)}. It stops early when errors pass 5% or the slowest responses grow
        five times.
      </span>
      <div className="chips">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            answer(true);
          }}
        >
          Start the load test
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            answer(false);
          }}
        >
          Skip it
        </button>
      </div>
    </div>
  );
}

const STAGES: { key: keyof LiveState['stages']; name: string; what: string }[] = [
  { key: 'intake', name: 'Intake', what: 'Public address checked' },
  { key: 'recon', name: 'Reconnaissance', what: 'First capture, site profile' },
  { key: 'plan', name: 'Plan', what: 'Agents and scenarios, with reasons' },
  { key: 'specialists', name: 'Specialists', what: 'Six agents check the page' },
  { key: 'report', name: 'Report', what: 'Incidents, grade and exports' },
];

const STAGE_CHIP: Record<StageState, { kind: 'passed' | 'running' | 'waiting' | 'failed'; word: string }> = {
  done: { kind: 'passed', word: 'Done' },
  running: { kind: 'running', word: 'Running' },
  waiting: { kind: 'waiting', word: 'Waiting' },
  failed: { kind: 'failed', word: 'Stopped' },
};

function Stages({ state }: { state: LiveState }) {
  return (
    <ol className="stages" aria-label="Stages of the run">
      {STAGES.map((s, i) => {
        const chip = STAGE_CHIP[state.stages[s.key]];
        return (
          <li key={s.key} aria-current={state.stages[s.key] === 'running' ? 'step' : undefined}>
            <span className="small note">
              {i + 1}. {s.name}
            </span>
            <Chip kind={chip.kind}>{chip.word}</Chip>
            <span className="small note">{s.what}</span>
          </li>
        );
      })}
    </ol>
  );
}

const PHASE: Record<LiveAgent['phase'], { kind: 'passed' | 'running' | 'review' | 'waiting'; word: string }> =
  {
    done: { kind: 'passed', word: 'Done' },
    running: { kind: 'running', word: 'Running' },
    retrying: { kind: 'review', word: 'Retrying' },
    queued: { kind: 'waiting', word: 'Queued' },
  };

function Agents({ agents }: { agents: LiveAgent[] }) {
  return (
    <Section title="Agents" id="agents">
      {agents.length === 0 ? (
        <div className="card">
          <p className="note">The agents appear once the lead has made the plan.</p>
        </div>
      ) : (
        <div className="scroll">
          <table className="table" style={{ minWidth: 720 }}>
            <thead>
              <tr>
                <th scope="col">Agent</th>
                <th scope="col">Concurrency</th>
                <th scope="col">Now</th>
                <th scope="col">Checks</th>
                <th scope="col">Attempt</th>
              </tr>
            </thead>
            <tbody>
              {agents.map((a) => (
                <tr key={a.agentId}>
                  <th scope="row">{AREA_LABEL[a.agentId]}</th>
                  <td>{CONCURRENCY_LABEL[a.concurrency]}</td>
                  <td>
                    <div className="stack">
                      <Chip kind={PHASE[a.phase].kind}>{PHASE[a.phase].word}</Chip>
                      <span>{a.now}</span>
                    </div>
                  </td>
                  <td>
                    <div className="stack">
                      <span className="figure">
                        {a.checks} done, {a.failed} failed
                      </span>
                      <Track
                        value={a.phase === 'done' ? 100 : a.checks > 0 ? 50 : 0}
                        running={a.phase !== 'done'}
                        label={`${a.checks} checks done`}
                      />
                    </div>
                  </td>
                  <td className="figure">{a.attempt || 'none yet'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

function Feed({ state }: { state: LiveState }) {
  return (
    <Section title="Latest checkpoints" note="Newest first" id="feed">
      {state.checks.length === 0 ? (
        <div className="card">
          <p className="note">No check has ended yet.</p>
        </div>
      ) : (
        <ul className="feed">
          {state.checks.map(({ at, result }, i) => (
            <li key={`${result.fingerprint}-${i}`}>
              <span className="figure small note">{new Date(at).toLocaleTimeString('en-GB')}</span>
              <Chip kind={result.status} />
              <span className="feed-title">
                <strong>{checkTitle(result.checkId)}</strong>
              </span>
              <span className="feed-detail">
                {AREA_LABEL[result.agentId]}
                {result.device ? `, ${result.device}` : ''}
                {result.reason ? `: ${result.reason}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function Profile({ state }: { state: LiveState }) {
  const { profile } = state;
  return (
    <section className="card" aria-labelledby="profile-title">
      <h2 id="profile-title">Site profile</h2>
      {profile ? (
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
        </dl>
      ) : (
        <p className="note">Reconnaissance loads the page once and builds the profile.</p>
      )}
    </section>
  );
}
