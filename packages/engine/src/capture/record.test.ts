/** Unit tests for what the recorder derives without a browser. */
import { describe, expect, it } from 'vitest';
import { scriptOf } from './record.ts';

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
