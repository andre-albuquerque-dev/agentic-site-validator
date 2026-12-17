import react from '@vitejs/plugin-react';
import { defaultClientConditions } from 'vite';
import { defineConfig } from 'vitest/config';

/** The API in development: `npm run start -w @agentic-site-validator/server`, on its default port. */
const API = 'http://127.0.0.1:5170';

export default defineConfig({
  plugins: [react()],
  // The engine is read from source, as the server reads it; the UI imports only its types and the check catalog.
  resolve: { conditions: ['source', ...defaultClientConditions] },
  server: {
    host: '127.0.0.1',
    proxy: {
      '/api': {
        target: API,
        changeOrigin: true,
        // The server takes changes only from its own pages (ADR-0034); in development the page is Vite's.
        configure: (proxy) => {
          proxy.on('proxyReq', (request) => {
            request.removeHeader('origin');
          });
        },
      },
    },
  },
  preview: { host: '127.0.0.1' },
  test: { name: 'web', include: ['src/**/*.test.{ts,tsx}'], testTimeout: 30_000 },
});
