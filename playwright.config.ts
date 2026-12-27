import { defineConfig } from '@playwright/test';

// Runs against the real database with the sample shops, on this computer or on the deployed site:
//   npm run test:screens
//   BASE_URL=https://hakmaan.<account>.workers.dev npm run test:screens
export default defineConfig({
  testDir: 'tests/screens',
  workers: 1, // the tests share the sample shops
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  outputDir: 'test-results',
  use: { baseURL: process.env.BASE_URL ?? 'http://localhost:3000', channel: process.env.BROWSER_CHANNEL ?? 'msedge', locale: 'lo-LA', trace: 'off', actionTimeout: 15_000 },
});
