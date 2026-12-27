import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname.replace(/^\/([A-Z]:)/i, '$1') } },
  test: { include: ['tests/db/**/*.test.ts', 'tests/unit/**/*.test.ts'], testTimeout: 30_000, hookTimeout: 60_000 },
});
