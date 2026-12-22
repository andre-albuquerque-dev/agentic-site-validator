import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { isInstalled, lastChange, openCommand, parsePort, type Lock } from './checks.ts';
import { satisfies } from './node-version.js';

describe('satisfies', () => {
  it.each([
    ['24.2.0', true],
    ['24.10.1', true],
    ['26.0.0', true],
    ['24.1.9', false],
    ['22.20.0', false],
    ['9.11.2', false],
  ])('judges Node.js %s against >=24.2', (version, expected) => {
    expect(satisfies(version, '>=24.2')).toBe(expected);
  });
});

describe('isInstalled', () => {
  const lock: Lock = {
    packages: {
      '': { version: '0.0.0' },
      'apps/web': { version: '0.0.0' },
      'node_modules/a': { version: '1.2.0' },
      'node_modules/mac-only': { version: '1.0.0', optional: true },
      'node_modules/@scope/web': { link: true },
    },
  };

  it('accepts the locked versions, without packages for other systems', () => {
    expect(isInstalled(lock, { packages: { 'node_modules/a': { version: '1.2.0' } } })).toBe(true);
  });

  it('refuses another version, and a missing package', () => {
    expect(isInstalled(lock, { packages: { 'node_modules/a': { version: '1.1.0' } } })).toBe(false);
    expect(isInstalled(lock, { packages: {} })).toBe(false);
  });
});

describe('lastChange', () => {
  let dir = '';
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('sees a change deep in a folder, and a deleted file', () => {
    dir = mkdtempSync(join(tmpdir(), 'asv-start-'));
    const nested = join(dir, 'nested');
    const file = join(nested, 'a.ts');
    mkdirSync(nested);
    writeFileSync(file, '');
    for (const path of [file, nested, dir]) utimesSync(path, 1000, 1000);
    expect(lastChange(dir)).toBe(1_000_000);
    utimesSync(file, 2000, 2000);
    expect(lastChange(dir)).toBe(2_000_000);
    rmSync(file);
    expect(lastChange(dir)).toBeGreaterThan(2_000_000);
  });
});

describe('parsePort', () => {
  it('defaults to 5170 and refuses what is not a port', () => {
    expect(parsePort(undefined)).toBe(5170);
    expect(parsePort('8080')).toBe(8080);
    expect(() => parsePort('0')).toThrow('PORT must be');
    expect(() => parsePort('web')).toThrow('got "web"');
  });
});

describe('openCommand', () => {
  it("uses each system's opener", () => {
    const url = 'http://127.0.0.1:5170/';
    expect(openCommand('win32', url)).toEqual(['rundll32', ['url.dll,FileProtocolHandler', url]]);
    expect(openCommand('darwin', url)).toEqual(['open', [url]]);
    expect(openCommand('linux', url)).toEqual(['xdg-open', [url]]);
  });
});
