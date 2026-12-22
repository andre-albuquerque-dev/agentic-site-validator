import { resolve } from 'node:path';
import { environmentSend, openEngine, runValidation, type SendMessage } from '@agentic-site-validator/engine';
import { buildApp } from './app.ts';
import { Runs, type Execute } from './runs.ts';
import { ReportStore } from './store.ts';

/** The server only ever listens on the loopback interface (ADR-0003, ARCHITECTURE.md). */
export const HOST = '127.0.0.1';
/** The UI's build, beside this app in the workspace (apps/web/dist). */
export const WEB_DIR = resolve(import.meta.dirname, '../../web/dist');
const DEFAULT_PORT = 5170;

export function parsePort(value: string | undefined): number {
  if (value === undefined || value === '') return DEFAULT_PORT;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`PORT must be an integer between 1 and 65535, got "${value}"`);
  }
  return port;
}

/** A whole number from the environment, at least `min`, or the default when unset. */
export function parseCount(name: string, value: string | undefined, fallback: number, min = 1): number {
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min)
    throw new Error(`${name} must be an integer of at least ${min}, got "${value}"`);
  return n;
}

export interface ServerConfig {
  port: number;
  dataDir: string;
  retentionDays: number;
  quotaBytes: number;
  allowLocal: boolean;
  /** Lets a run ask for the Claude layer, which is paid (ADR-0040); each run still has to ask. */
  claude: boolean;
}

/** Reports are deleted after 30 days, and the folder holds at most 500 MB (ADR-0005, PRIVACY.md). */
export function readConfig(env: NodeJS.ProcessEnv): ServerConfig {
  return {
    port: parsePort(env.PORT),
    dataDir: resolve(env.ASV_DATA_DIR?.length ? env.ASV_DATA_DIR : 'runs'),
    retentionDays: parseCount('ASV_RETENTION_DAYS', env.ASV_RETENTION_DAYS, 30),
    quotaBytes: parseCount('ASV_QUOTA_MB', env.ASV_QUOTA_MB, 500) * 2 ** 20,
    allowLocal: env.ASV_ALLOW_LOCAL === '1',
    claude: env.ASV_CLAUDE === '1',
  };
}

/**
 * One browser pool per run, closed when the run ends. Claude is reached only
 * when the server was given a way to and the run asked for it.
 */
export const executeWithEngine =
  (claude?: SendMessage): Execute =>
  async (request, { runId, onEvent }) => {
    const engine = await openEngine({
      allowLocal: request.options?.allowLocal ?? false,
      ...(claude && request.options?.claude ? { claude } : {}),
    });
    try {
      return await runValidation(request, { ...engine.deps, runId, onEvent });
    } finally {
      await engine.close();
    }
  };

if (import.meta.main) {
  const config = readConfig(process.env);
  const store = new ReportStore({
    dir: config.dataDir,
    retentionDays: config.retentionDays,
    quotaBytes: config.quotaBytes,
  });
  await store.prune();
  const runs = new Runs(executeWithEngine(config.claude ? environmentSend() : undefined), (report) =>
    store.save(report),
  );
  const app = buildApp({
    logger: { level: process.env.ASV_LOG_LEVEL ?? 'info' },
    runs,
    store,
    port: config.port,
    allowLocal: config.allowLocal,
    claude: config.claude,
    webDir: WEB_DIR,
  });
  const prune = setInterval(() => void store.prune(), 3_600_000);
  prune.unref();
  await app.listen({ host: HOST, port: config.port });
}
