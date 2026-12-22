/** What `npm start` can skip, and how it opens the page: the logic of start.ts, without its effects. */
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** A failure the person can act on: shown as its message alone, without a stack. */
export class StartError extends Error {}

interface LockEntry {
  version?: string;
  link?: boolean;
  optional?: boolean;
  devOptional?: boolean;
}
export interface Lock {
  packages: Record<string, LockEntry>;
}

/**
 * Whether node_modules holds the lock file's versions. npm records what it
 * installed in node_modules/.package-lock.json, last, so an install that was
 * interrupted does not count. Packages for other systems are optional.
 */
export function isInstalled(lock: Lock, installed: Lock): boolean {
  return Object.entries(lock.packages).every(
    ([path, entry]) =>
      !path.startsWith('node_modules/') ||
      entry.link === true ||
      entry.optional === true ||
      entry.devOptional === true ||
      installed.packages[path]?.version === entry.version,
  );
}

/** The latest change under a path, folders included: deleting a file changes its folder. */
export function lastChange(path: string): number {
  const stat = statSync(path);
  if (!stat.isDirectory()) return stat.mtimeMs;
  return Math.max(stat.mtimeMs, ...readdirSync(path).map((name) => lastChange(join(path, name))));
}

export function parsePort(value: string | undefined): number {
  const port = value ? Number(value) : 5170;
  if (!Number.isInteger(port) || port < 1 || port > 65_535)
    throw new StartError(`PORT must be an integer between 1 and 65535, got "${value ?? ''}"`);
  return port;
}

/** The system's own way to open an address in the default browser. */
export function openCommand(platform: NodeJS.Platform, url: string): [command: string, args: string[]] {
  if (platform === 'win32') return ['rundll32', ['url.dll,FileProtocolHandler', url]];
  if (platform === 'darwin') return ['open', [url]];
  return ['xdg-open', [url]];
}
