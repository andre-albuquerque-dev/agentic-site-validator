/**
 * Fails when an installed dependency has a license outside the allowlist, so
 * nothing with copyleft or unknown terms enters an Apache-2.0 project unnoticed.
 * Usage: node scripts/check-licenses.ts   (after npm ci)
 */
import { execSync } from 'node:child_process';
import { checkLicenses, type InstalledPackage } from './licenses.ts';

// A fixed command string: nothing variable reaches the shell.
const output = execSync('npm query "*"', { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const packages = JSON.parse(output) as InstalledPackage[];
const { checked, rejected } = checkLicenses(packages);

for (const r of rejected)
  console.log(`error    ${r.name}@${r.version}: license "${r.license}" is not allowed`);
console.log(`${checked} packages checked, ${rejected.length} rejected`);
process.exitCode = rejected.length > 0 ? 1 : 0;
