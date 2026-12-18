import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  test: {
    server: {
      deps: {
        inline: ['@csstools/css-calc', '@asamuzakjp/css-color'],
      },
    },
    globals: true,
    environment: 'happy-dom',
    // The default 5000ms per-test budget is too tight for a 122-file suite that
    // runs in parallel threads: fully mocked, deterministic tests (e.g.
    // tests/api/tools/*) pass in ~1.5s alone but their wall-clock can exceed 5s
    // under full-suite contention, producing intermittent false failures. 15s
    // is still tight enough to catch a genuine hang.
    testTimeout: 15000,
    setupFiles: ['./tests/setup.tsx'],
    include: ['tests/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    exclude: ['node_modules', '.next', 'dist', 'scip-snapshot', 'scripts', 'tests/e2e/**', 'tests/integration/**'],
    pool: 'threads',
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: [
        'node_modules/',
        'tests/',
        '**/*.d.ts',
        '**/*.config.*',
        '**/types/**',
        '**/scripts/**',
      ],
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      'server-only': path.resolve(__dirname, './tests/mocks/server-only.ts'),
    },
  },
});

