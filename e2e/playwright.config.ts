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
    actionTimeout: 15_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  outputDir: '../.tsbuild/e2e-results',
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // Spielablauf zusätzlich in Firefox und WebKit (Safari-Engine), Barrierefreiheit zusätzlich in WebKit.
    // axe in Firefox nicht: der Inhaltsprozess von Firefox stürzt unter Windows sporadisch in axe-core ab
    // („frame.evaluate: Page crashed“, mal in der einen, mal in der anderen Ansicht) – ein Werkzeugproblem, kein
    // Befund; die axe-Regeln prüfen DOM und berechnete Stile und laufen in Chromium und WebKit.
    { name: 'firefox', use: { ...devices['Desktop Firefox'] }, testMatch: /game.spec.ts/u },
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, testMatch: /(game|a11y).spec.ts/u },
  ],
});
