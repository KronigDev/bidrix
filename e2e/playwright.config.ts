import { defineConfig, devices } from '@playwright/test';

/**
 * E2E gegen den echten lokalen Stack (PostgreSQL im Container, Migration, Server mit gebautem Frontend).
 * Vorher: `pnpm --filter @bidrix/web build` (übernimmt `pnpm e2e`).
 */
export default defineConfig({
  testDir: '.',
  fullyParallel: false,
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    locale: 'de-DE',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  outputDir: '../.tsbuild/e2e-results',
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // Spielablauf und Barrierefreiheit zusätzlich in Firefox und WebKit (Safari-Engine).
    { name: 'firefox', use: { ...devices['Desktop Firefox'] }, testMatch: /(game|a11y).spec.ts/u },
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, testMatch: /(game|a11y).spec.ts/u },
  ],
});
