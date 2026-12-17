import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineProject } from 'vitest/config';

/**
 * Test files that start a real browser or a local site: they take most of the
 * suite's time. With VITEST_SKIP_BROWSER=1 they are left out, so CI runs them
 * once, on one Node.js version, and the other version runs every unit test.
 * Read from the files themselves, so a new browser test needs no list.
 */
const SRC = fileURLToPath(new URL('./src', import.meta.url));
const DRIVES_A_BROWSER = /BrowserPool\.start|FixtureSite\.start|runOnPage\(/;
const browserTests = (): string[] =>
  readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => file.endsWith('.test.ts'))
    .filter((file) => DRIVES_A_BROWSER.test(readFileSync(`${SRC}/${file}`, 'utf8')))
    .map((file) => `src/${file}`);

export default defineProject({
  test: {
    name: 'engine',
    include: ['src/**/*.test.ts'],
    ...(process.env.VITEST_SKIP_BROWSER === '1' ? { exclude: browserTests() } : {}),
    // Browser polls wait on Chromium, which can take over a second to answer while the
    // whole suite loads the machine. A poll still returns as soon as its condition holds.
    expect: { poll: { timeout: 5_000 } },
    // A test that loads a page in a real browser gets Playwright's own default
    // of 30 s, and a hook that starts or closes browsers twice that: on a busy
    // machine a load that takes 2 s idle can pass 5 s. Unit tests finish in
    // milliseconds either way.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
