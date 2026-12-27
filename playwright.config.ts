import { defineConfig } from '@playwright/test';

// Runs against the real database with a shop that is made for the run and removed after it, on this computer or on the deployed site:
//   npm run preview, then npm run test:screens
//   BASE_URL=https://hakmaan.<account>.workers.dev npm run test:screens
export default defineConfig({
  testDir: 'tests/screens',
  globalSetup: './tests/screens/setup.ts',
  workers: 1, // the tests share one shop
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  outputDir: 'test-results',
  use: { baseURL: process.env.BASE_URL ?? 'http://localhost:8787', channel: process.env.BROWSER_CHANNEL ?? 'msedge', locale: 'lo-LA', trace: 'off', actionTimeout: 15_000 },
});
