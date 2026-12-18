/**
 * E2E de Q10, el feed caído (plan aprobado por el Gerente el 2026-12-13, P3: configuración aparte).
 * Usa los mismos puertos, base y Redis que `pnpm e2e`, así que nunca corre a la vez que él. Un solo
 * worker: las pruebas detienen y levantan el único market-data (3101).
 *
 *   pnpm --filter @coin/qa e2e:q10
 */
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { WEB_URL } from './e2e-env.js';

export default defineConfig({
  testDir: '.',
  testMatch: '*.q10.ts',
  globalSetup: './q10-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 240_000,
  expect: { timeout: 15_000 },
  reporter: 'list',
  outputDir: join(tmpdir(), 'coin-qa-e2e-q10-results'),
  use: {
    baseURL: WEB_URL,
    browserName: 'chromium',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'mobile',
      use: { ...devices['Desktop Chrome'], viewport: { width: 360, height: 740 }, hasTouch: true },
    },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
  ],
});
