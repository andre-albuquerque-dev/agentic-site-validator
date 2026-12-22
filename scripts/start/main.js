/**
 * `npm start` (ADR-0041). Plain JavaScript that any Node.js since version 14
 * can parse, so an old one gets a message instead of a syntax error: the
 * steps, in TypeScript, load only after the version check.
 */
import { readFileSync } from 'node:fs';
import { satisfies } from './node-version.js';

const { engines } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

if (satisfies(process.versions.node, engines.node)) {
  const { start } = await import('./start.ts');
  await start();
} else {
  console.error(
    `Agentic Site Validator needs Node.js ${engines.node.replace('>=', '')} or later, and this is ${process.versions.node}.\n` +
      'Install the current LTS from https://nodejs.org/ and run npm start again.',
  );
  process.exitCode = 1;
}
