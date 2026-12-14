import { buildApp } from './app.ts';

/** The server only ever listens on the loopback interface (ADR-0003, ARCHITECTURE.md). */
export const HOST = '127.0.0.1';
const DEFAULT_PORT = 5170;

export function parsePort(value: string | undefined): number {
  if (value === undefined || value === '') return DEFAULT_PORT;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`PORT must be an integer between 1 and 65535, got "${value}"`);
  }
  return port;
}

if (import.meta.main) {
  const app = buildApp({ logger: true });
  await app.listen({ host: HOST, port: parsePort(process.env.PORT) });
}
