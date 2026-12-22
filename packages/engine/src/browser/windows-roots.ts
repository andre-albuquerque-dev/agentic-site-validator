/**
 * Public certificate authorities for WebKit on Windows (ADR-0038).
 *
 * Playwright's WebKit for Windows checks certificates against the Windows
 * root store, which holds only part of the authorities Windows trusts: the
 * rest are installed by Windows itself, the first time a native program
 * validates a certificate that needs them. WebKit never triggers that, so it
 * refused valid sites. This asks Windows to evaluate each public root that
 * Node.js bundles (Mozilla's list) and the store lacks. Windows decides: it
 * installs those in Microsoft's root program and ignores the others.
 */
import { execFile } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { join } from 'node:path';
import { getCACertificates } from 'node:tls';

/** Past this, WebKit starts with the roots installed so far: a slow or absent network never blocks a run. */
export const ROOTS_TIMEOUT_MS = 30_000;

/**
 * Reads one base64 certificate per line and builds its chain, which is what
 * makes Windows look the root up. No revocation check: a root has none.
 */
const SCRIPT = `
$ErrorActionPreference = 'Continue'
foreach ($line in [Console]::In.ReadToEnd().Split([char]10)) {
  if (-not $line.Trim()) { continue }
  $chain = New-Object Security.Cryptography.X509Certificates.X509Chain
  $chain.ChainPolicy.RevocationMode = 'NoCheck'
  $chain.ChainPolicy.UrlRetrievalTimeout = [TimeSpan]::FromSeconds(5)
  $bytes = [Convert]::FromBase64String($line.Trim())
  [void]$chain.Build((New-Object Security.Cryptography.X509Certificates.X509Certificate2 (,$bytes)))
}`;

function askWindows(roots: readonly string[]): Promise<void> {
  const powershell = join(
    process.env.SystemRoot ?? 'C:\\Windows',
    'System32\\WindowsPowerShell\\v1.0\\powershell.exe',
  );
  return new Promise((resolve, reject) => {
    const child = execFile(
      powershell,
      ['-NoProfile', '-NonInteractive', '-Command', SCRIPT],
      { timeout: ROOTS_TIMEOUT_MS, windowsHide: true },
      (error) => {
        if (error) reject(new Error('Windows did not evaluate the public roots', { cause: error }));
        else resolve();
      },
    );
    // PowerShell may exit before it reads everything; its exit is what counts.
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(roots.join('\n'));
  });
}

export interface RootsMachine {
  platform: NodeJS.Platform;
  /** PEM certificates: the public roots, and those the system's store holds. */
  bundled: () => readonly string[];
  installed: () => readonly string[];
  /** Has the system evaluate the roots, each in base64 DER. */
  evaluate: (roots: readonly string[]) => Promise<void>;
}

const THIS_MACHINE: RootsMachine = {
  platform: process.platform,
  bundled: () => getCACertificates('bundled'),
  installed: () => getCACertificates('system'),
  evaluate: askWindows,
};

/** Has Windows install the public roots it trusts and lacks. Never fails: without them, WebKit works as before. */
export async function installPublicRoots(machine: RootsMachine = THIS_MACHINE): Promise<void> {
  if (machine.platform !== 'win32') return;
  try {
    const installed = new Set(machine.installed().map((pem) => new X509Certificate(pem).fingerprint256));
    const missing = machine
      .bundled()
      .map((pem) => new X509Certificate(pem))
      .filter((root) => !installed.has(root.fingerprint256));
    if (missing.length > 0) await machine.evaluate(missing.map((root) => root.raw.toString('base64')));
  } catch {
    // Best effort: a site whose root is still missing fails in WebKit, and its checks are inconclusive.
  }
}

let once: Promise<void> | undefined;

/** The same, once per process: roots stay installed, and Node.js reads the store only once. */
export function ensurePublicRoots(): Promise<void> {
  return (once ??= installPublicRoots());
}
