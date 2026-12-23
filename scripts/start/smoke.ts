/**
 * Proves `npm start` on a fresh clone (ADR-0041): runs it, then validates a
 * small local page through its API, so Chromium and WebKit both have to open.
 * Usage: node scripts/start/smoke.ts
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';

const PORT = 5179;
const API = `http://127.0.0.1:${PORT}`;
const START_TIMEOUT_MS = 10 * 60_000;
const RUN_TIMEOUT_MS = 6 * 60_000;
/** Without one of the two browsers, about a third of the results do not conclude. */
const MIN_COVERAGE = 0.8;
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Smoke page</title>
<meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body><main><h1>Smoke page</h1><p>A small page that both browsers can open.</p></main></body></html>`;

interface Report {
  status: string;
  /** Why the run did not complete. */
  reason?: string;
  /** Null when nothing could be judged. */
  verdict: { technical: { score: number | null; coverage: { value: number | null } } } | null;
}

async function until<T>(what: string, timeoutMs: number, attempt: () => Promise<T | undefined>): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await attempt();
    if (value !== undefined) return value;
    await sleep(1000);
  }
  throw new Error(`${what} took more than ${timeoutMs / 60_000} minutes`);
}

/** The answer's JSON, or undefined while there is none. */
async function get(path: string): Promise<unknown> {
  const answer = await fetch(API + path).catch(() => undefined);
  return answer?.ok ? answer.json() : undefined;
}

/** `npm start` as a person types it, through the shell, since npm is a script on Windows. */
function npmStart(): ChildProcess {
  return spawn('npm start -- --no-open', {
    shell: true,
    stdio: 'inherit',
    detached: process.platform !== 'win32',
    env: { ...process.env, PORT: String(PORT), ASV_ALLOW_LOCAL: '1' },
  });
}

/** Stops npm and everything it started. */
function stop({ pid }: ChildProcess): void {
  if (pid === undefined) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)]);
  else process.kill(-pid, 'SIGTERM');
}

async function validate(url: string): Promise<Report> {
  const page = await fetch(API);
  if (!page.ok || !(await page.text()).includes('<div id="root"')) throw new Error('the UI was not served');
  const answer = await fetch(`${API}/api/runs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url, options: { allowLocal: true } }),
  });
  if (!answer.ok) throw new Error(`the run was refused: ${await answer.text()}`);
  const { runId } = (await answer.json()) as { runId: string };
  return (await until('the validation', RUN_TIMEOUT_MS, () => get(`/api/reports/${runId}`))) as Report;
}

const site = createServer((_request, response) => {
  response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PAGE);
});
await new Promise<void>((done) => {
  site.listen(0, '127.0.0.1', done);
});
const npm = npmStart();
try {
  await until('npm start', START_TIMEOUT_MS, () => {
    if (npm.exitCode !== null) throw new Error(`npm start ended with code ${npm.exitCode}`);
    return get('/api/health');
  });
  const { status, reason, verdict } = await validate(
    `http://127.0.0.1:${String((site.address() as AddressInfo).port)}/`,
  );
  const coverage = verdict?.technical.coverage.value ?? 0;
  console.log(`\nsmoke: ${status}, score ${String(verdict?.technical.score)}, coverage ${coverage}`);
  if (status !== 'completed' || coverage < MIN_COVERAGE)
    throw new Error(`the validation did not conclude: ${reason ?? 'a browser may not open on this system'}`);
} finally {
  stop(npm);
  site.close();
}
