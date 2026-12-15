/**
 * URL parts that survive redaction. A capture is redacted before any agent
 * reads it, and an address in a URL becomes `[REDACTED:ip]`, which `new URL`
 * rejects; these read the parts by position instead, so a redacted URL still
 * has a scheme and a host to compare.
 */

/** The scheme, lower-cased, such as `https`. */
export function schemeOf(url: string): string | undefined {
  return /^([a-z][a-z\d+.-]*):/i.exec(url)?.[1]?.toLowerCase();
}

/** The host, lower-cased and without user information or port, such as `cdn.example.com` or `[redacted:ip]`. */
export function hostOf(url: string): string | undefined {
  const authority = /^[a-z][a-z\d+.-]*:\/\/([^/?#]*)/i.exec(url)?.[1];
  if (authority === undefined) return undefined;
  const host = authority
    .slice(authority.lastIndexOf('@') + 1)
    .replace(/:\d*$/, '')
    .toLowerCase();
  return host || undefined;
}

/** The URL without its query and fragment, to group and name requests. */
export function withoutQuery(url: string): string {
  return url.replace(/[?#].*$/, '');
}
