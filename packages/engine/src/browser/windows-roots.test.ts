import { X509Certificate } from 'node:crypto';
import { rootCertificates } from 'node:tls';
import { describe, expect, it, vi } from 'vitest';
import { installPublicRoots, type RootsMachine } from './windows-roots.ts';

const bundled = rootCertificates.slice(0, 3);
const der = (pem: string | undefined) => new X509Certificate(pem ?? '').raw.toString('base64');

function machine(over: Partial<RootsMachine> = {}) {
  const evaluate = vi.fn<RootsMachine['evaluate']>().mockResolvedValue(undefined);
  return { platform: 'win32' as const, bundled: () => bundled, installed: () => [], evaluate, ...over };
}

describe('installPublicRoots', () => {
  it('asks Windows for the public roots its store lacks, and only those', async () => {
    const windows = machine({ installed: () => bundled.slice(0, 1) });
    await installPublicRoots(windows);
    expect(windows.evaluate).toHaveBeenCalledExactlyOnceWith([der(bundled[1]), der(bundled[2])]);
  });

  it('asks nothing when no root is missing', async () => {
    const windows = machine({ installed: () => bundled });
    await installPublicRoots(windows);
    expect(windows.evaluate).not.toHaveBeenCalled();
  });

  it.each(['linux', 'darwin'] as const)('does nothing on %s', async (platform) => {
    const other = machine({ platform });
    await installPublicRoots(other);
    expect(other.evaluate).not.toHaveBeenCalled();
  });

  it('never fails a run when Windows does not answer', async () => {
    const evaluate = vi.fn<RootsMachine['evaluate']>().mockRejectedValue(new Error('timed out'));
    await expect(installPublicRoots(machine({ evaluate }))).resolves.toBeUndefined();
    expect(evaluate).toHaveBeenCalledOnce();
  });
});
