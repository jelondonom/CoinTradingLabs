/**
 * E2E con Playwright (paso 6 de QA, D-30). Corre en el CI en cada PR y en `main` (Gerente,
 * 2026-12-17), y en local. Dos proyectos en Chromium con los tamaños de `docs/qa/data-testid.md`
 * (Q2). El CI usa un solo worker (`--workers=1`, en `.github/workflows/ci.yml`).
 *
 *   pnpm --filter @coin/qa e2e
 */
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { WEB_URL } from './e2e-env.js';

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  globalSetup: './global-setup.ts',
  // Cada proyecto usa sus propias cuentas: los dos pueden correr a la vez.
  fullyParallel: false,
  workers: 2,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: 'list',
  // Fuera del repo: así no hace falta tocar el `.gitignore` de la raíz.
  outputDir: join(tmpdir(), 'coin-qa-e2e-results'),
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
