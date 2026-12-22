/**
 * The steps of `npm start` (ADR-0041): install, download the browsers, build,
 * start the server and open the page. Each one is skipped when it has nothing
 * to do, so the second start takes a few seconds. Uses only what Node.js
 * brings: on a fresh clone nothing is installed yet.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, utimesSync } from 'node:fs';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { isInstalled, lastChange, openCommand, parsePort, StartError, type Lock } from './checks.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const HOST = '127.0.0.1';
const READY_TIMEOUT_MS = 60_000;

/** What the build reads, and what it leaves behind. */
const SOURCES = [
  'package-lock.json',
  'tsconfig.base.json',
  ...['packages/engine', 'apps/server'].flatMap((dir) =>
    ['src', 'package.json', 'tsconfig.json', 'tsconfig.build.json'].map((file) => `${dir}/${file}`),
  ),
  ...['src', 'index.html', 'package.json', 'vite.config.ts'].map((file) => `apps/web/${file}`),
];
const OUTPUTS = ['packages/engine/dist/index.js', 'apps/server/dist/main.js', 'apps/web/dist/index.html'];
/** Its time is when the last good build began. Inside node_modules, so a new install builds again. */
const BUILT = join(ROOT, 'node_modules/.asv-built');

const say = (text: string) => {
  console.log(`\n> ${text}`);
};

/** Runs a Node.js script to its end, its output going straight to the terminal. */
async function run(script: string, args: string[], failure: string): Promise<void> {
  const child = spawn(process.execPath, [script, ...args], { cwd: ROOT, stdio: 'inherit' });
  const code = await new Promise<number | null>((done, fail) => {
    child.once('error', fail);
    child.once('exit', done);
  });
  if (code !== 0) throw new StartError(failure);
}

/** npm's own script, which npm names to the scripts it runs: no shell, and the same npm. */
function npmCli(): string {
  const cli = process.env.npm_execpath;
  if (!cli?.endsWith('npm-cli.js')) throw new StartError('Start the tool with npm: npm start');
  return cli;
}

async function checkPort(port: number): Promise<void> {
  const free = await new Promise<boolean>((done) => {
    const probe = createServer();
    probe.once('error', () => {
      done(false);
    });
    probe.listen(port, HOST, () => {
      probe.close(() => {
        done(true);
      });
    });
  });
  if (!free)
    throw new StartError(
      `Port ${port} is not available. If the tool is already running, open http://${HOST}:${port}/. ` +
        'Otherwise, set the PORT variable to another port and run npm start again.',
    );
}

const readLock = (path: string) => JSON.parse(readFileSync(join(ROOT, path), 'utf8')) as Lock;

async function install(): Promise<void> {
  const installed = 'node_modules/.package-lock.json';
  if (existsSync(join(ROOT, installed)) && isInstalled(readLock('package-lock.json'), readLock(installed)))
    return;
  say('Installing the dependencies');
  await run(npmCli(), ['ci', '--no-audit'], 'The dependencies were not installed; npm says why above.');
}

/** Playwright knows which builds it needs and which are here: with all of them, this takes a second and no network. */
async function downloadBrowsers(): Promise<void> {
  say(
    "Checking for Playwright's Chromium and WebKit. Missing ones are downloaded to Playwright's cache, a few hundred MB",
  );
  await run(
    'node_modules/playwright/cli.js',
    ['install', 'chromium', 'webkit'],
    'The browsers were not downloaded; Playwright says why above.',
  );
}

function isBuilt(): boolean {
  if (![BUILT, ...OUTPUTS.map((file) => join(ROOT, file))].every((file) => existsSync(file))) return false;
  return lastChange(BUILT) > Math.max(...SOURCES.map((path) => lastChange(join(ROOT, path))));
}

async function build(): Promise<void> {
  if (isBuilt()) return;
  say('Building');
  const began = new Date();
  await run(npmCli(), ['run', 'build'], 'The build failed; the reason is above.');
  // A source saved while the build ran is newer than this, so the next start builds again.
  writeFileSync(BUILT, '');
  utimesSync(BUILT, began, began);
}

/** Waits until the server answers; false when it stopped first. */
async function ready(server: ChildProcess, url: string): Promise<boolean> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (server.exitCode === null && server.signalCode === null) {
    const answer = await fetch(`${url}api/health`).catch(() => undefined);
    if (answer?.ok) return true;
    if (Date.now() > deadline) {
      server.kill();
      throw new StartError('The server did not answer within a minute.');
    }
    await sleep(200);
  }
  return false;
}

function openPage(url: string): void {
  const [command, args] = openCommand(process.platform, url);
  const opener = spawn(command, args, { stdio: 'ignore', detached: true });
  // Without a browser to open, such as over SSH, the address on the terminal is enough.
  opener.once('error', () => undefined);
  opener.unref();
}

async function serve(port: number): Promise<void> {
  say('Starting the server');
  const server = spawn(process.execPath, ['apps/server/dist/main.js'], {
    cwd: ROOT,
    stdio: 'inherit',
    // The request log is for development; a warning or an error still shows.
    env: { ...process.env, ASV_LOG_LEVEL: process.env.ASV_LOG_LEVEL ?? 'warn' },
  });
  const stopped = new Promise<number>((done) => {
    server.once('exit', (code) => {
      done(code ?? 0);
    });
  });
  // The terminal sends Ctrl+C to both processes: this one waits for the server to end.
  process.on('SIGINT', () => undefined);
  process.on('SIGTERM', () => server.kill());

  const url = `http://${HOST}:${port}/`;
  if (await ready(server, url)) {
    say(`Agentic Site Validator is ready at ${url} (Ctrl+C stops it)`);
    if (!process.argv.includes('--no-open')) openPage(url);
  }
  process.exitCode = await stopped;
}

export async function start(): Promise<void> {
  try {
    const port = parsePort(process.env.PORT);
    await checkPort(port);
    await install();
    await downloadBrowsers();
    await build();
    await serve(port);
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    console.error(`\n${error instanceof StartError ? error.message : (error.stack ?? error.message)}`);
    process.exitCode = 1;
  }
}
