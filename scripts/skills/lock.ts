/**
 * The lock of vendored skills (ADR-0006): each third-party skill is copied
 * unchanged at a pinned upstream commit, and `skills/skills-lock.json` records
 * its source, commit, license and a SHA-256 of its folder. A folder that no
 * longer matches its entry fails CI, so an edit to vendored text cannot slip in.
 *
 * The hash covers every file's path and content, in path order, with line
 * endings normalized to LF, so a checkout that converts them still matches.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

export interface LockEntry {
  /** The upstream repository. */
  source: string;
  /** The skill's folder in the upstream repository. */
  path: string;
  /** The full upstream commit. */
  commit: string;
  license: string;
  sha256: string;
}

export interface SkillsLock {
  version: 1;
  skills: Record<string, LockEntry>;
}

/** Every file under the folder, as paths relative to it with forward slashes, sorted. */
export function filesOf(folder: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else out.push(relative(folder, path).split(sep).join('/'));
    }
  };
  walk(folder);
  return out.sort();
}

/** The SHA-256 of a skill folder: each file's path and LF-normalized content, in path order. */
export function folderHash(folder: string): string {
  const hash = createHash('sha256');
  for (const file of filesOf(folder)) {
    const content = readFileSync(join(folder, file), 'utf8').replace(/\r\n/g, '\n');
    hash.update(`${file}\0${content}\0`);
  }
  return hash.digest('hex');
}

const COMMIT = /^[0-9a-f]{40}$/;

/** What is wrong with the vendored folders against the lock, one message per problem. */
export function checkLock(skillsDir: string, lock: SkillsLock, folders: readonly string[]): string[] {
  const problems: string[] = [];
  for (const [name, entry] of Object.entries(lock.skills)) {
    if (!folders.includes(name)) {
      problems.push(`${name}: locked but missing from skills/`);
      continue;
    }
    if (!COMMIT.test(entry.commit)) problems.push(`${name}: the commit is not a full 40-character SHA`);
    const files = filesOf(join(skillsDir, name));
    if (!files.includes('LICENSE')) problems.push(`${name}: the upstream LICENSE is missing`);
    const actual = folderHash(join(skillsDir, name));
    if (actual !== entry.sha256) {
      problems.push(
        `${name}: the folder does not match the lock (sha256 ${actual}); vendored skills stay unchanged`,
      );
    }
  }
  return problems;
}

/** The lock with each entry's hash recomputed, for `--write` after a reviewed update. */
export function relock(skillsDir: string, lock: SkillsLock): SkillsLock {
  const skills = Object.fromEntries(
    Object.entries(lock.skills).map(([name, entry]) => [
      name,
      { ...entry, sha256: folderHash(join(skillsDir, name)) },
    ]),
  );
  return { ...lock, skills };
}
