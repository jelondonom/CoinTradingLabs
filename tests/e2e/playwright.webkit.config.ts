/**
 * El mismo E2E con el motor de Safari (WebKit), que es el de todos los iPhone (WK1, Gerente,
 * 2026-12-29; plan V6 en `docs/infra/plan-v1.0.md`). Solo cambia el navegador: pruebas, cuentas y
 * puertos son los de `playwright.config.ts`, así que nunca corre a la vez que él.
 *
 *   pnpm --filter @coin/qa exec playwright test -c e2e/playwright.webkit.config.ts
 */
import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config.js';

export default defineConfig({
  ...base,
  use: { ...base.use, browserName: 'webkit' },
  // Los nombres no cambian: de ellos salen las cuentas de cada proyecto y los pasos de celular.
  projects: [
    // De los iPhone con la pantalla más pequeña: lo que cabe ahí, cabe en los demás.
    { name: 'mobile', use: { ...devices['iPhone SE (3rd gen)'] } },
    {
      name: 'desktop',
      use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 800 } },
    },
  ],
});
