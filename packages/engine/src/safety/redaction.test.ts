/**
 * Synthetic data only: documentation-style CPF and CNPJ examples, the Visa
 * test card, example.* domains and fake tokens. No real person's data.
 */
import { describe, expect, it } from 'vitest';
import { isSensitiveName, isValidCnpj, isValidCpf, mask, Redactor } from './redaction.ts';

const digits = (s: string) => (s.match(/\d/g) ?? []).map(Number);
const redact = (text: string) => {
  const r = new Redactor();
  return { out: r.text(text), counts: r.summary() };
};

describe('hostile text', () => {
  it('reads a long run of spaces or lines once (ADR-0039)', () => {
    const started = performance.now();
    for (const gap of [' ', '\n', 'Bearer ']) redact(gap.repeat(60_000));
    expect(performance.now() - started).toBeLessThan(2_000);
    expect(redact('Authorization: Bearer   abcdef123456').out).not.toContain('abcdef123456');
  });
});

describe('document checksums', () => {
  it('validates CPF and CNPJ check digits', () => {
    expect(isValidCpf(digits('123.456.789-09'))).toBe(true);
    expect(isValidCpf(digits('123.456.789-00'))).toBe(false);
    expect(isValidCpf(digits('111.111.111-11'))).toBe(false);
    expect(isValidCnpj(digits('11.222.333/0001-81'))).toBe(true);
    expect(isValidCnpj(digits('11.222.333/0001-80'))).toBe(false);
  });
});

describe('Redactor.text', () => {
  it.each([
    ['Contact ana.souza+test@example.com.br today', 'email'],
    ['CPF 123.456.789-09 on file', 'cpf'],
    ['cpf=12345678909', 'cpf'],
    ['CNPJ 11.222.333/0001-81', 'cnpj'],
    ['cnpj 11222333000181', 'cnpj'],
    ['Card 4111 1111 1111 1111 declined', 'card'],
    ['card 4111-1111-1111-1111', 'card'],
    ['card 4111111111111111', 'card'],
    ['Call +55 (11) 91234-5678', 'phone'],
    ['Call (21) 3456-7890', 'phone'],
    ['Call 11 91234-5678', 'phone'],
    ['server 203.0.113.5 failed', 'ip'],
    ['server 2001:db8::5 failed', 'ip'],
    ['http://[2001:db8::5]:8080/', 'ip'],
    ['connect ::1 refused', 'ip'],
    ['token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJl', 'jwt'],
    ['key sk-ant-api03-abcdefghijklmnopqrstuvwxyz012345', 'api-key'],
    ['key AKIAABCDEFGHIJKLMNOP', 'api-key'],
    ['key ghp_abcdefghijklmnopqrstuvwxyz0123456789', 'api-key'],
    ['key AIzaabcdefghijklmnopqrstuvwxyz012345678', 'api-key'],
    ['key sk_live_abcdefghijklmnop1234', 'api-key'],
  ])('masks %j as %s', (input, type) => {
    const { out, counts } = redact(input);
    expect(out).toContain(mask(type as never));
    expect(counts[type]).toBe(1);
  });

  it.each(['net::ERR_ABORTED', 'net::ERR_BLOCKED_BY_CLIENT', 'std::cout', 'Foo::Bar::baz()'])(
    'keeps %j, where a valid address shows only inside a word',
    (input) => {
      expect(redact(input)).toEqual({ out: input, counts: {} });
    },
  );

  it('masks addresses written back to back', () => {
    expect(redact('a@example.com-b@example.org.c@example.net').counts).toEqual({ email: 3 });
  });

  it('stays linear on long runs of letters and digits, such as a base64 data URL', () => {
    const dataUrl = `data:image/png;base64,${'iVBORw0KGgo'.repeat(9_100)}`;
    const startedAt = performance.now();
    expect(redact(dataUrl).out).toBe(dataUrl);
    // About 30 ms; before the bounds on the e-mail pattern, 10 s.
    expect(performance.now() - startedAt).toBeLessThan(1_000);
  });

  it('keeps the scheme of an Authorization value and masks the token', () => {
    expect(redact('Authorization: Bearer abc.def-ghi_jkl').out).toBe(
      'Authorization: Bearer [REDACTED:bearer-token]',
    );
  });

  it('removes every trace of the masked values', () => {
    const input =
      'user ana@example.com, CPF 123.456.789-09, card 4111 1111 1111 1111, ' +
      'phone +55 11 91234-5678, ip 198.51.100.23, jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig12345';
    const { out } = redact(input);
    for (const secret of ['ana@example', '456.789', '1111 1111', '91234', '198.51', 'eyJ']) {
      expect(out).not.toContain(secret);
    }
  });

  it('leaves ordinary text, dates, times, versions of other shapes and prices alone', () => {
    const text =
      'Built 2026-12-13T10:00:00.000Z in 1.2 s; 404 on /img/hero.png; R$ 1.299,90; v24.22.3; 3 items';
    expect(redact(text).out).toBe(text);
  });

  it('does not mask 13 to 19 digit numbers that fail the card checksum', () => {
    expect(redact('order 4111111111111112').out).toBe('order 4111111111111112');
  });

  it('redacts URLs found inside text', () => {
    expect(redact('GET https://api.example.com/v1?token=abc123&page=2 failed').out).toBe(
      'GET https://api.example.com/v1?token=[REDACTED:url-param]&page=2 failed',
    );
  });

  it('leaves the ellipsis of a text cut inside a URL as it is', () => {
    const cut = 'Text sent without compression: https://x.example/styles/ma…';
    expect(redact(cut).out).toBe(cut);
  });
});

describe('Redactor.url', () => {
  const url = (u: string) => new Redactor().url(u);

  it('masks credential and personal-data parameters, keeping the others', () => {
    expect(url('https://shop.example/p?id=42&email=a%40example.com&nome=Ana&utm_source=x')).toBe(
      'https://shop.example/p?id=42&email=[REDACTED:url-param]&nome=[REDACTED:url-param]&utm_source=x',
    );
    expect(url('https://s3.example/f?X-Amz-Signature=abc&X-Amz-Date=20261213')).toBe(
      'https://s3.example/f?X-Amz-Signature=[REDACTED:url-param]&X-Amz-Date=20261213',
    );
  });

  it('masks tokens in the fragment, as in OAuth redirects', () => {
    expect(url('https://app.example/cb#access_token=xyz&state=1')).toBe(
      'https://app.example/cb#access_token=[REDACTED:url-param]&state=1',
    );
    expect(url('https://docs.example/page#section-2')).toBe('https://docs.example/page#section-2');
  });

  it('removes user names and passwords', () => {
    const r = new Redactor();
    expect(r.url('https://admin:hunter2@example.com/x')).toBe('https://example.com/x');
    expect(r.summary()).toEqual({ 'url-credentials': 1 });
  });

  it('returns text that is not a URL unchanged', () => {
    expect(url('not a url')).toBe('not a url');
  });
});

describe('Redactor.headers', () => {
  it('masks credential headers entirely and redacts the values of others', () => {
    const r = new Redactor();
    expect(
      r.headers({
        Authorization: 'Bearer abc',
        Cookie: 'sid=1; theme=dark',
        'Set-Cookie': 'sid=2; HttpOnly',
        'X-Session-Id': 'abc',
        'Content-Type': 'text/html',
        'X-Contact': 'ana@example.com',
      }),
    ).toEqual({
      Authorization: '[REDACTED:credential-header]',
      Cookie: '[REDACTED:credential-header]',
      'Set-Cookie': '[REDACTED:credential-header]',
      'X-Session-Id': '[REDACTED:credential-header]',
      'Content-Type': 'text/html',
      'X-Contact': '[REDACTED:email]',
    });
    expect(r.summary()).toEqual({ 'credential-header': 4, email: 1 });
  });
});

describe('Redactor.deep', () => {
  it('redacts every string in nested data and leaves numbers, booleans and keys alone', () => {
    const r = new Redactor();
    const input = {
      title: 'Error for ana@example.com',
      count: 3,
      ok: false,
      evidence: [{ kind: 'request', url: 'https://x.example/?password=p', headers: { cookie: 'a=b' } }],
    };
    expect(r.deep(input)).toEqual({
      title: 'Error for [REDACTED:email]',
      count: 3,
      ok: false,
      evidence: [
        {
          kind: 'request',
          url: 'https://x.example/?password=[REDACTED:url-param]',
          headers: { cookie: '[REDACTED:credential-header]' },
        },
      ],
    });
    expect(input.title).toBe('Error for ana@example.com');
  });

  it('redacts a part held in several places once, and keeps it shared', () => {
    const r = new Redactor();
    const capture = { requests: [{ url: 'https://x.example/', note: 'to ana@example.com' }] };
    const out = r.deep({
      before: capture,
      states: [
        { ...capture, name: 'a' },
        { ...capture, name: 'b' },
      ],
    });
    expect(out.before.requests[0]?.note).toBe('to [REDACTED:email]');
    expect(out.states[0]?.requests).toBe(out.before.requests);
    expect(out.states[1]?.requests).toBe(out.before.requests);
    expect(r.summary()).toEqual({ email: 1 });
  });
});

describe('isSensitiveName', () => {
  it.each([
    'token',
    'access_token',
    'accessToken',
    'api_key',
    'apiKey',
    'X-Amz-Signature',
    'session_id',
    'email',
    'cpf',
    'nome',
    'code',
    'user',
  ])('treats %s as sensitive', (name) => {
    expect(isSensitiveName(name)).toBe(true);
  });

  it.each(['page', 'q', 'utm_source', 'monkey', 'id', 'lang', 'sort'])('treats %s as safe', (name) => {
    expect(isSensitiveName(name)).toBe(false);
  });
});
