import { describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import { HOST, parsePort } from './main.ts';

describe('server', () => {
  it('answers the health check', async () => {
    const app = buildApp();
    const response = await app.inject({ method: 'GET', url: '/api/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
    await app.close();
  });

  it('listens on the loopback interface only', () => {
    expect(HOST).toBe('127.0.0.1');
  });

  it.each([
    [undefined, 5170],
    ['', 5170],
    ['8080', 8080],
  ])('reads PORT=%j as %i', (value, expected) => {
    expect(parsePort(value)).toBe(expected);
  });

  it.each(['0', '65536', '80.5', 'abc'])('rejects PORT=%j', (value) => {
    expect(() => parsePort(value)).toThrow(/PORT must be an integer/);
  });
});
