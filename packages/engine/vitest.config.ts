import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'engine',
    include: ['src/**/*.test.ts'],
    // Browser polls wait on Chromium, which can take over a second to answer while the
    // whole suite loads the machine. A poll still returns as soon as its condition holds.
    expect: { poll: { timeout: 5_000 } },
  },
});
