import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkLock, filesOf, folderHash, relock, type SkillsLock } from './lock.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'skills-lock-'));
  mkdirSync(join(dir, 'seo', 'references'), { recursive: true });
  writeFileSync(join(dir, 'seo', 'SKILL.md'), '---\nname: seo\n---\nBody\n');
  writeFileSync(join(dir, 'seo', 'references', 'DATA.md'), 'Data\n');
  writeFileSync(join(dir, 'seo', 'LICENSE'), 'MIT\n');
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const lockOf = (sha256: string, commit = 'a'.repeat(40)): SkillsLock => ({
  version: 1,
  skills: { seo: { source: 'https://github.com/x/y', path: 'skills/seo', commit, license: 'MIT', sha256 } },
});

describe('the vendored skills lock', () => {
  it('lists every file with forward slashes, in order', () => {
    expect(filesOf(join(dir, 'seo'))).toEqual(['LICENSE', 'SKILL.md', 'references/DATA.md']);
  });

  it('passes a folder that matches its entry', () => {
    const lock = relock(dir, lockOf(''));
    expect(checkLock(dir, lock, ['seo'])).toEqual([]);
  });

  it('fails an edited, added or renamed file', () => {
    const lock = relock(dir, lockOf(''));
    writeFileSync(join(dir, 'seo', 'references', 'EXTRA.md'), 'x');
    expect(checkLock(dir, lock, ['seo'])[0]).toMatch(/^seo: the folder does not match the lock/);
  });

  it('matches a checkout that turned line endings into CRLF', () => {
    const before = folderHash(join(dir, 'seo'));
    writeFileSync(join(dir, 'seo', 'SKILL.md'), '---\r\nname: seo\r\n---\r\nBody\r\n');
    expect(folderHash(join(dir, 'seo'))).toBe(before);
  });

  it('requires the folder, a full commit and the upstream license', () => {
    const lock = relock(dir, lockOf('', 'afa8da942115'));
    rmSync(join(dir, 'seo', 'LICENSE'));
    expect(checkLock(dir, lock, ['seo'])).toEqual([
      'seo: the commit is not a full 40-character SHA',
      'seo: the upstream LICENSE is missing',
      expect.stringMatching(/does not match the lock/) as string,
    ]);
    expect(checkLock(dir, lock, [])).toEqual(['seo: locked but missing from skills/']);
  });
});
