import { describe, expect, it } from 'vitest';
import { checkAddress } from './public-address.ts';
import { ensurePublicHost, IntakeError, parseTarget, RedirectGuard, type Lookup } from './url-intake.ts';

const code = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise;
    return 'resolved';
  } catch (e) {
    return e instanceof IntakeError ? e.code : `unexpected ${String(e)}`;
  }
};
const syncCode = (fn: () => unknown): string => {
  try {
    fn();
    return 'ok';
  } catch (e) {
    return e instanceof IntakeError ? e.code : `unexpected ${String(e)}`;
  }
};

/** A fake DNS: tests never touch the network. */
const dns =
  (table: Record<string, string[]>): Lookup =>
  (host) =>
    table[host] ? Promise.resolve(table[host]) : Promise.reject(new Error('ENOTFOUND'));

describe('parseTarget', () => {
  it('accepts a bare domain, trying HTTPS first and HTTP once as a fallback', () => {
    const target = parseTarget('  example.com/path?q=1  ');
    expect(target.url.href).toBe('https://example.com/path?q=1');
    expect(target.fallback?.href).toBe('http://example.com/path?q=1');
  });

  it('keeps an explicit scheme and offers no fallback', () => {
    expect(parseTarget('http://example.com').url.protocol).toBe('http:');
    expect(parseTarget('https://example.com').fallback).toBeUndefined();
  });

  it('accepts a bare domain with a port', () => {
    expect(parseTarget('example.com:8443').url.href).toBe('https://example.com:8443/');
  });

  it('converts internationalized domain names to ASCII', () => {
    expect(parseTarget('café.com.br').url.hostname).toBe('xn--caf-dma.com.br');
    expect(parseTarget('https://例え.jp').url.hostname).toBe('xn--r8jz45g.jp');
  });

  it.each([
    ['', 'empty'],
    ['   ', 'empty'],
    ['https://user:secret@example.com', 'credentials'],
    ['user@example.com', 'credentials'],
    ['ftp://example.com', 'unsupported-scheme'],
    ['javascript://example.com', 'unsupported-scheme'],
    ['https://exa mple.com', 'invalid'],
    ['https://', 'invalid'],
  ])('refuses %j (%s)', (input, expected) => {
    expect(syncCode(() => parseTarget(input))).toBe(expected);
  });

  it('never keeps credentials in the error message', () => {
    try {
      parseTarget('https://admin:hunter2@example.com');
    } catch (e) {
      expect(String(e)).not.toContain('hunter2');
    }
  });
});

describe('checkAddress', () => {
  it.each(['93.184.215.14', '8.8.8.8', '1.1.1.1', '2606:4700:4700::1111', '2a00:1450:4001:80b::200e'])(
    'accepts the public address %s',
    (ip) => {
      expect(checkAddress(ip)).toEqual({ public: true });
    },
  );

  it.each([
    ['0.0.0.0', 'this network'],
    ['10.1.2.3', 'private'],
    ['100.64.0.1', 'carrier-grade NAT'],
    ['127.0.0.1', 'loopback'],
    ['169.254.169.254', 'link-local'],
    ['172.16.0.1', 'private'],
    ['172.31.255.255', 'private'],
    ['192.0.0.8', 'IETF'],
    ['192.0.2.1', 'documentation'],
    ['192.168.1.1', 'private'],
    ['198.18.0.1', 'benchmarking'],
    ['198.51.100.7', 'documentation'],
    ['203.0.113.9', 'documentation'],
    ['224.0.0.1', 'multicast'],
    ['255.255.255.255', 'reserved'],
  ])('refuses the IPv4 address %s (%s)', (ip, reason) => {
    const verdict = checkAddress(ip);
    expect(verdict.public).toBe(false);
    if (!verdict.public) expect(verdict.reason).toContain(reason);
  });

  it.each([
    ['::', 'unspecified'],
    ['::1', 'loopback'],
    ['fe80::1', 'link-local'],
    ['fc00::1', 'unique-local'],
    ['fd12:3456:789a::1', 'unique-local'],
    ['ff02::1', 'multicast'],
    ['2001:db8::1', 'documentation'],
    ['3fff::1', 'documentation'],
    ['2001:0:4136:e378::1', 'Teredo'],
    ['64:ff9b:1::1', 'local-use'],
    ['100::1', 'discard'],
    ['fec0::1', 'outside global unicast'],
  ])('refuses the IPv6 address %s (%s)', (ip, reason) => {
    const verdict = checkAddress(ip);
    expect(verdict.public).toBe(false);
    if (!verdict.public) expect(verdict.reason).toContain(reason);
  });

  it.each([
    ['::ffff:127.0.0.1', 'loopback'],
    ['::ffff:7f00:1', 'loopback'],
    ['::ffff:10.0.0.1', 'private'],
    ['::ffff:0:192.168.0.1', 'private'],
    ['64:ff9b::a9fe:a9fe', 'link-local'],
    ['64:ff9b::10.0.0.1', 'private'],
    ['2002:c0a8:0101::1', 'private'],
    ['2002:7f00:1::', 'loopback'],
  ])('refuses %s, which embeds a non-public IPv4 address (%s)', (ip, reason) => {
    const verdict = checkAddress(ip);
    expect(verdict.public).toBe(false);
    if (!verdict.public) expect(verdict.reason).toMatch(new RegExp(`embeds an IPv4 address.*${reason}`));
  });

  it('accepts IPv6 forms that embed a public IPv4 address', () => {
    expect(checkAddress('::ffff:8.8.8.8')).toEqual({ public: true });
    expect(checkAddress('64:ff9b::808:808')).toEqual({ public: true });
    expect(checkAddress('2002:808:808::1')).toEqual({ public: true });
  });

  it('refuses text that is not an IP address', () => {
    expect(checkAddress('example.com').public).toBe(false);
  });
});

describe('ensurePublicHost', () => {
  it('accepts a host whose addresses are all public', async () => {
    const lookup = dns({ 'example.com': ['93.184.215.14', '2606:2800:21f:cb07:6820:80da:af6b:8b2c'] });
    await expect(ensurePublicHost(new URL('https://example.com'), { lookup })).resolves.toHaveLength(2);
  });

  it('refuses a host if any of its addresses is private', async () => {
    const lookup = dns({ 'mixed.example': ['93.184.215.14', '10.0.0.5'] });
    expect(await code(ensurePublicHost(new URL('https://mixed.example'), { lookup }))).toBe('not-public');
  });

  it('refuses IP literals without resolving them, including bracketed IPv6', async () => {
    const lookup: Lookup = () => Promise.reject(new Error('must not be called'));
    expect(await code(ensurePublicHost(new URL('http://127.0.0.1:8080'), { lookup }))).toBe('not-public');
    expect(await code(ensurePublicHost(new URL('http://[::1]/'), { lookup }))).toBe('not-public');
    expect(await code(ensurePublicHost(new URL('http://[::ffff:192.168.0.1]/'), { lookup }))).toBe(
      'not-public',
    );
    expect(await code(ensurePublicHost(new URL('http://0x7f.1/'), { lookup }))).toBe('not-public');
  });

  it('refuses localhost unless the user opts in', async () => {
    const lookup = dns({ localhost: ['127.0.0.1', '::1'] });
    expect(await code(ensurePublicHost(new URL('http://localhost:3000'), { lookup }))).toBe('not-public');
    await expect(
      ensurePublicHost(new URL('http://localhost:3000'), { lookup, allowLocal: true }),
    ).resolves.toEqual(['127.0.0.1', '::1']);
  });

  it('reports a host that does not resolve', async () => {
    expect(await code(ensurePublicHost(new URL('https://nope.invalid'), { lookup: dns({}) }))).toBe(
      'unresolvable',
    );
    const empty: Lookup = () => Promise.resolve([]);
    expect(await code(ensurePublicHost(new URL('https://empty.example'), { lookup: empty }))).toBe(
      'unresolvable',
    );
  });
});

describe('RedirectGuard', () => {
  const lookup = dns({
    'a.example': ['93.184.215.14'],
    'b.example': ['93.184.215.15'],
    'internal.example': ['192.168.0.10'],
  });

  it('checks every redirect target again', async () => {
    const guard = new RedirectGuard({ lookup });
    await expect(guard.follow('https://b.example/next')).resolves.toBeInstanceOf(URL);
    expect(await code(guard.follow('https://internal.example/admin'))).toBe('not-public');
    expect(await code(guard.follow('http://169.254.169.254/latest/meta-data'))).toBe('not-public');
    expect(guard.redirects).toBe(3);
  });

  it('refuses a redirect to another scheme or with credentials', async () => {
    const guard = new RedirectGuard({ lookup });
    expect(await code(guard.follow('file:///etc/passwd'))).toBe('unsupported-scheme');
    expect(await code(guard.follow('https://u:p@a.example/'))).toBe('credentials');
  });

  it('stops after ten redirects', async () => {
    const guard = new RedirectGuard({ lookup });
    for (let i = 0; i < 10; i++) await guard.follow('https://a.example/');
    expect(await code(guard.follow('https://a.example/'))).toBe('too-many-redirects');
  });
});
