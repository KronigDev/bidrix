import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: '@bidrix/server',
    globalSetup: ['./test/setup/pg.ts'],
    // Fristen, keine Leistungsziele: unter Docker-/CPU-Last laufen DB-lastige Tests deutlich langsamer.
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
