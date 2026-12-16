import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'engine',
    include: ['src/**/*.test.ts'],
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
