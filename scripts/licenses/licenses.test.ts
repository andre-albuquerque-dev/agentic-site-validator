import { describe, expect, it } from 'vitest';
import { checkLicenses, isAllowed, licenseOf } from './licenses.ts';

describe('isAllowed', () => {
  it.each([
    'MIT',
    'Apache-2.0',
    '(MIT OR GPL-3.0-only)',
    'MIT AND ISC',
    '(BSD-2-Clause OR MIT) AND Apache-2.0',
  ])('allows %s', (expression) => {
    expect(isAllowed(expression)).toBe(true);
  });
  it.each([
    'GPL-3.0-only',
    'AGPL-3.0-or-later',
    'MIT AND GPL-2.0-only',
    'UNKNOWN',
    'SEE LICENSE IN LICENSE',
    '',
  ])('rejects %j', (expression) => {
    expect(isAllowed(expression)).toBe(false);
  });
});

describe('licenseOf', () => {
  it('reads the license field, the legacy object form and the legacy list', () => {
    expect(licenseOf({ license: 'MIT' })).toBe('MIT');
    expect(licenseOf({ license: { type: 'ISC' } })).toBe('ISC');
    expect(licenseOf({ licenses: [{ type: 'MIT' }, { type: 'Apache-2.0' }] })).toBe('(MIT OR Apache-2.0)');
    expect(licenseOf({})).toBe('UNKNOWN');
  });
});

describe('checkLicenses', () => {
  it('skips workspaces and reports disallowed third-party licenses', () => {
    const result = checkLicenses([
      { name: '@agentic-site-validator/engine', version: '0.0.0', location: 'packages/engine' },
      { name: 'ok', version: '1.0.0', license: 'MIT', location: 'node_modules/ok' },
      { name: 'bad', version: '2.0.0', license: 'GPL-3.0-only', location: 'node_modules/bad' },
    ]);
    expect(result).toEqual({
      checked: 2,
      rejected: [{ name: 'bad', version: '2.0.0', license: 'GPL-3.0-only' }],
    });
  });

  it('accepts a reviewed exception and its platform binaries, only with the reviewed license', () => {
    const result = checkLicenses([
      { name: 'lightningcss', version: '1.0.0', license: 'MPL-2.0', location: 'node_modules/lightningcss' },
      {
        name: 'lightningcss-linux-x64-gnu',
        version: '1.0.0',
        license: 'MPL-2.0',
        location: 'node_modules/x',
      },
      {
        name: 'lightningcss',
        version: '2.0.0',
        license: 'GPL-3.0-only',
        location: 'node_modules/lightningcss',
      },
      { name: 'lightningcss-fake', version: '1.0.0', license: 'GPL-3.0-only', location: 'node_modules/y' },
    ]);
    expect(result.rejected.map((r) => `${r.name}@${r.version}`)).toEqual([
      'lightningcss@2.0.0',
      'lightningcss-fake@1.0.0',
    ]);
  });

  it('accepts the font license for the fonts of the UI, and for no other package', () => {
    const font = (name: string) => ({
      name,
      version: '5.0.0',
      license: 'OFL-1.1',
      location: `node_modules/${name}`,
    });
    const result = checkLicenses([
      font('@fontsource-variable/atkinson-hyperlegible-next'),
      font('@fontsource-variable/atkinson-hyperlegible-mono'),
      font('@fontsource-variable/another-font'),
    ]);
    expect(result.rejected.map((r) => r.name)).toEqual(['@fontsource-variable/another-font']);
  });
});
