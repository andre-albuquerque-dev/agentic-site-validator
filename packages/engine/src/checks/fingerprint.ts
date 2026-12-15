/**
 * A check result's fingerprint (ADR-0019): a stable hash of the check, the
 * device and the normalized evidence, so a later run can tell what is new,
 * what was fixed and what still fails. A URL loses its query and fragment and
 * its host's case, since those change from run to run without changing what
 * the evidence points at; any other key is trimmed and its spaces squashed.
 */
import { createHash } from 'node:crypto';

export function normalizeEvidenceKey(key: string): string {
  try {
    const url = new URL(key);
    if (url.protocol === 'http:' || url.protocol === 'https:') return `${url.origin}${url.pathname}`;
  } catch {
    // Not a URL: a selector, a message or a header name.
  }
  return key.trim().replace(/\s+/g, ' ');
}

export function fingerprint(
  checkId: string,
  device: string | undefined,
  evidence: readonly string[],
): string {
  const keys = [...new Set(evidence.map(normalizeEvidenceKey))].sort();
  return createHash('sha256')
    .update(JSON.stringify([checkId, device ?? '', keys]))
    .digest('hex')
    .slice(0, 16);
}
