/**
 * Fails when a vendored skill no longer matches `skills/skills-lock.json` (ADR-0006).
 * Usage: node scripts/skills/check.ts [--write]
 * --write recomputes the hashes, after an update whose upstream diff was reviewed.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkLock, relock, type SkillsLock } from './lock.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const skillsDir = join(root, 'skills');
const lockPath = join(skillsDir, 'skills-lock.json');
const lock = JSON.parse(readFileSync(lockPath, 'utf8')) as SkillsLock;

if (process.argv.includes('--write')) {
  writeFileSync(lockPath, `${JSON.stringify(relock(skillsDir, lock), null, 2)}\n`);
  console.log(`${Object.keys(lock.skills).length} vendored skills relocked`);
} else {
  const folders = readdirSync(skillsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
  const problems = checkLock(skillsDir, lock, folders);
  for (const p of problems) console.log(`error    ${p}`);
  console.log(
    problems.length > 0
      ? `${problems.length} error(s)`
      : `OK: ${Object.keys(lock.skills).length} vendored skills match the lock`,
  );
  process.exitCode = problems.length > 0 ? 1 : 0;
}
