/** A run as it happens: who is looking at what, and what they have found (ADR-0008, ADR-0044). */
import { useEffect, useReducer, useState, type Dispatch, type SetStateAction } from 'react';
import { Status } from '../components/pen.tsx';
import { Breaks, Notice, TopBar } from '../components/ui.tsx';
import { useCopy, useDocument } from '../i18n/copy.tsx';
import { api, type BusEvent, type LoadTestSummary, type RunEnd } from '../lib/api.ts';
import { clock, shortUrl } from '../lib/format.ts';
import { EMPTY, fold, type LiveAgent, type LiveState, type StageState } from '../lib/live.ts';
import { definition } from '../lib/report.ts';
import { href } from '../lib/route.ts';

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

const STAGES = ['intake', 'recon', 'plan', 'specialists', 'report'] as const;

function Stages({ stages }: { stages: LiveState['stages'] }) {
  const { live } = useCopy().ui;
  return (
    <ol className="stages" aria-label={live.stagesLabel}>
      {STAGES.map((key) => (
        <li
          key={key}
          className={`stage-${stages[key]}`}
          aria-current={stages[key] === 'running' ? 'step' : undefined}
        >
          <strong>{live.stages[key]}</strong>
          <span>{live.states[stages[key]]}</span>
        </li>
      ))}
    </ol>
  );
}

/** One word for where a specialist is; the first run and a retry read differently. */
function phaseOf(agent: LiveAgent): StageState {
  if (agent.phase === 'queued') return 'waiting';
  if (agent.phase !== 'done') return 'running';
  const { status } = agent.result ?? {};
  return status === 'failed' || status === 'inconclusive' ? 'failed' : 'done';
}

function Specialist({ agent, problems }: { agent: LiveAgent; problems: number }) {
  const { ui } = useCopy();
  const { live } = ui;
  const phase = phaseOf(agent);
  const { name, now } = ui.agents[agent.agentId];
  const sentence = {
    waiting: agent.concurrency === 'exclusive' ? live.alone : live.queued,
    running: agent.phase === 'retrying' ? live.retrying : now,
    failed: live.unfinished,
    done: live.finished,
  }[phase];
  return (
    <li className={`specialist specialist-${phase}`}>
      <h3>{name}</h3>
      <p className="quiet">{sentence}</p>
      {agent.checks > 0 && (
        <p className="small">
          {live.checked(agent.checks)}, {live.problems(problems)}
        </p>
      )}
      {phase === 'running' && <span className="writing" aria-hidden="true" />}
    </li>
  );
}

function Specialists({ agents, problems }: Pick<LiveState, 'agents' | 'problems'>) {
  const { live } = useCopy().ui;
  return (
    <section aria-labelledby="specialists-title" className="live-specialists">
      <h2 id="specialists-title">{live.specialists}</h2>
      {agents.length === 0 ? (
        <p className="quiet">{live.noSpecialists}</p>
      ) : (
        <ul>
          {agents.map((agent) => (
            <Specialist
              key={agent.agentId}
              agent={agent}
              problems={problems.filter((p) => definition(p.checkId)?.agentId === agent.agentId).length}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function Found({ problems }: { problems: LiveState['problems'] }) {
  const { ui, check } = useCopy();
  const { live } = ui;
  return (
    <section aria-labelledby="found-title" className="live-found">
      <h2 id="found-title">{live.found}</h2>
      {problems.length === 0 ? (
        <p className="quiet">{live.nothingFound}</p>
      ) : (
        <ul>
          {problems.map(({ checkId, status }) => (
            <li key={checkId}>
              <Status status={status} />
              <span>{check(checkId)?.problem ?? checkId}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function EndNotice({ runId, end }: { runId: string; end: RunEnd }) {
  const { live } = useCopy().ui;
  if (end.status === 'error')
    return (
      <Notice
        tone="error"
        title={live.errorTitle}
        raw={end.reason ?? live.noReason}
        action={
          <a className="btn" href="#/">
            {live.back}
          </a>
        }
      />
    );
  return (
    <div role="status">
      <Notice
        title={live.end[end.status]}
        action={
          <a className="btn btn-primary" href={href({ name: 'report', runId })}>
            {live.open}
          </a>
        }
      />
    </div>
  );
}

function Lost() {
  const { live } = useCopy().ui;
  return (
    <Notice
      tone="error"
      title={live.lostTitle}
      detail={live.lost}
      action={
        <a className="btn" href="#/">
          {live.seeReports}
        </a>
      }
    />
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
  const { ui, format } = useCopy();
  const { load } = ui.live;
  const answer = (accept: boolean) => {
    void api.confirmLoadTest(runId, accept).finally(onAnswer);
  };
  return (
    <div className="notice notice-marker" role="alertdialog" aria-labelledby="load-title">
      <h2 id="load-title">
        <Breaks>{load.title(shortUrl(summary.url))}</Breaks>
      </h2>
      <p>
        {load.detail(
          format.list(summary.steps.map((n) => format.number(n))),
          format.duration(summary.stepMs),
          format.duration(summary.maxDurationMs),
        )}
      </p>
      <div className="actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            answer(true);
          }}
        >
          {load.accept}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            answer(false);
          }}
        >
          {load.skip}
        </button>
      </div>
    </div>
  );
}

export function Live({ runId }: { runId: string }) {
  const { ui } = useCopy();
  const { live } = ui;
  const [state, stream, setStream] = useRunStream(runId);
  const site = shortUrl(stream.url ?? state.url ?? '');
  const title = site ? live.title(site) : live.starting;
  const running = !stream.end && !stream.lost;
  const now = useNow(running);
  useDocument(title);
  useMoveToReport(runId, stream.end);
  return (
    <>
      <TopBar>
        {running && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              void api.cancel(runId).catch(() => undefined);
            }}
          >
            {live.cancel}
          </button>
        )}
      </TopBar>
      <main className="wrap live" id="main" tabIndex={-1}>
        <header className="live-head">
          <h1>
            <Breaks>{title}</Breaks>
          </h1>
          <p className="lead quiet">{live.lead}</p>
          {state.startedAt && (
            <p className="live-clock" role="timer">
              {live.elapsed(clock(now - Date.parse(state.startedAt)))}
            </p>
          )}
        </header>
        {stream.lost && <Lost />}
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
        <Stages stages={state.stages} />
        <div className="live-columns">
          <Specialists agents={state.agents} problems={state.problems} />
          <Found problems={state.problems} />
        </div>
      </main>
    </>
  );
}
