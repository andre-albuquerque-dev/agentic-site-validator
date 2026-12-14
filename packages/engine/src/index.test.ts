import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ENGINE_NAME } from './index.ts';

describe('engine entry point', () => {
  it('exports its package name', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
      name: string;
    };
    expect(ENGINE_NAME).toBe(pkg.name);
  });
});
