import { defineProject } from 'vitest/config';

export default defineProject({
  // Reads the engine from source, as the type check does, so no build comes first.
  resolve: { conditions: ['source'] },
  ssr: { resolve: { conditions: ['source'] } },
  test: {
    name: 'server',
    include: ['src/**/*.test.ts'],
    // The UI's end-to-end tests drive Chromium: CI runs them once, on the Node
    // version that runs the engine's browser tests (VITEST_SKIP_BROWSER).
    ...(process.env.VITEST_SKIP_BROWSER === '1' ? { exclude: ['src/**/*.e2e.test.ts'] } : {}),
    // Fastify loads its dependencies on the first request: 2 to 4 s on a busy
    // machine, past the 5 s default when the browser tests run beside it.
    testTimeout: 30_000,
  },
});
