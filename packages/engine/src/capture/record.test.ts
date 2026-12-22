/** Unit tests for what the recorder derives without a browser. */
import { describe, expect, it } from 'vitest';
import { parseJson, scriptOf } from './record.ts';

describe('scriptOf', () => {
  it.each([
    [
      'Chromium',
      'Error: x\n    at boot (https://cdn.vendor.example/w.js?v=2:1:120)\n    at https://shop.example/app.js:3:4',
      'https://cdn.vendor.example/w.js?v=2',
    ],
    [
      'Chromium, anonymous',
      'Error: x\n    at https://shop.example/app.js:10:5',
      'https://shop.example/app.js',
    ],
    [
      'WebKit',
      'boot@https://cdn.vendor.example/w.js:1:120\nglobal code@https://shop.example/:5:3',
      'https://cdn.vendor.example/w.js',
    ],
  ])('reads the first script of a %s stack', (_, stack, script) => {
    expect(scriptOf(stack)).toBe(script);
  });

  it('gives nothing for a stack without a script URL', () => {
    expect(scriptOf('Error: x\n    at <anonymous>:1:1')).toBeUndefined();
    expect(scriptOf(undefined)).toBeUndefined();
  });
});

describe('parseJson', () => {
  it.each([
    [')]}\'\n{"id":1}', { id: 1 }],
    [")]}',\n[1,2]", [1, 2]],
    ['while(1);{"a":true}', { a: true }],
    ['for(;;);{"a":true}', { a: true }],
    ['  {"plain":1}', { plain: 1 }],
  ])('reads JSON behind an anti-hijacking guard as the page does: %j', (body, parsed) => {
    expect(parseJson(body)).toEqual(parsed);
  });

  it('still tells JSON that does not parse, and an empty body is not invalid', () => {
    expect(typeof parseJson('<html>Error</html>')).toBe('symbol');
    expect(typeof parseJson(")]}'\n<html>")).toBe('symbol');
    expect(parseJson('  ')).toBeUndefined();
  });
});
