import os from 'os';
import path from 'path';
import { defineConfig } from 'vitest/config';

// Test harness (see CLAUDE.md "Recipes — test harness"):
//   npm test             unit + integration (integration needs the test DB:
//                        `npm run test:db:up` from the repo root)
//   npm run test:unit    pure logic only, no DB, no network
//   npm run test:live    hits the real TheMealDB / recipe sites (smoke test)
//
// The env below is applied before any module loads, so the Prisma
// singleton connects to the throwaway test DB, never the real one.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    exclude: ['test/live/**'],
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL || 'postgresql://homehold:test@localhost:5434/homehold_test?schema=public',
      JWT_SIGN_KEY: 'test-sign-key',
      RECIPES_TZ: 'Europe/Kyiv',
      SITE_URL: 'https://homehold.test',
      AI_DAILY_LIMIT: '3',
      TELEGRAM_POLLING: 'false',
      RECIPES_JOBS: 'false',
      UPLOAD_DIR: path.join(os.tmpdir(), 'homehold-test-uploads'),
    },
    globalSetup: ['test/helpers/global-setup.ts'],
    // Integration files share one database: run files sequentially.
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
