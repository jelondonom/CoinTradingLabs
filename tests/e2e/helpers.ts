/**
 * Pasos comunes del E2E, con los nombres de `docs/qa/data-testid.md`. En celular la prueba cambia
 * de vista con `nav-*` y `tab-*` antes de cada paso; en escritorio todo está a la vista.
 */
import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';
import {
  accountResponseSchema,
  leaderboardResponseSchema,
  type AccountResponse,
  type LeaderboardCutoff,
  type LeaderboardResponse,
} from '@coin/shared';
import { accountKey, codeFor, type AccountCase, type ProjectName } from './e2e-env.js';

export const SYMBOL = 'BTCUSD';

export function isMobile(testInfo: TestInfo): boolean {
  return testInfo.project.name === 'mobile';
}

/** Código de la cuenta de este caso en este proyecto: los proyectos no comparten cuentas. */
export function codeOf(testInfo: TestInfo, accountCase: AccountCase): string {
  return codeFor(accountKey(testInfo.project.name as ProjectName, accountCase));
}

/** Paso 1: entra con el código y espera la terminal. */
export async function login(page: Page, code: string): Promise<void> {
  await page.goto('/ingreso');
  await page.getByTestId('login-code').fill(code);
  await page.getByTestId('login-submit').click();
  await expect(page).not.toHaveURL(/\/ingreso/);
}

/** Entra como invitado, sin gastar un ingreso, y espera la gráfica. */
export async function enterAsGuest(page: Page): Promise<void> {
  await page.goto('/ingreso');
  await page.getByTestId('login-guest').click();
  await expect(page.getByTestId('chart')).toHaveAttribute('data-state', 'ready');
}

/** Lee `data-value` como número (regla 4). Falla si no hay número. */
export async function dataValue(locator: Locator): Promise<number> {
  const raw = await locator.getAttribute('data-value');
  const value = Number(raw);
  if (raw === null || !Number.isFinite(value)) throw new Error(`data-value inválido: ${raw}`);
  return value;
}

/** Espera a que `data-value` cambie y devuelve el nuevo valor. */
export async function waitForChange(locator: Locator, timeout = 20_000): Promise<number> {
  await expect(locator).toHaveAttribute('data-value', /\d/);
  const first = await dataValue(locator);
  await expect.poll(() => dataValue(locator), { timeout }).not.toBe(first);
  return dataValue(locator);
}

/** En celular: pestaña del panel (`tab-trade`, `tab-positions`, `tab-history`). */
export async function showPanel(
  page: Page,
  testInfo: TestInfo,
  tab: 'trade' | 'positions' | 'history',
): Promise<void> {
  if (isMobile(testInfo)) {
    await page.getByTestId('nav-terminal').click();
    await page.getByTestId(`tab-${tab}`).click();
  } else if (tab !== 'trade') {
    await page.getByTestId(`tab-${tab}`).click();
  }
}

/** Paso 3: compra por monto desde el ticket y devuelve `ticket-result`. */
export async function buyAmount(
  page: Page,
  testInfo: TestInfo,
  amountUsd: string,
): Promise<Locator> {
  await showPanel(page, testInfo, 'trade');
  await expect(page.getByTestId('ticket-status')).toHaveAttribute('data-state', 'ready');
  await page.getByTestId('ticket-amount').fill(amountUsd);
  await page.getByTestId('ticket-buy').click();
  await page.getByTestId('ticket-confirm').click();
  const result = page.getByTestId('ticket-result');
  await expect(result).toBeVisible();
  return result;
}

/** `GET /api/account` con la misma cookie de la página. */
export async function getAccount(page: Page): Promise<AccountResponse> {
  const response = await page.request.get('/api/account');
  expect(response.status()).toBe(200);
  return accountResponseSchema.parse(await response.json());
}

/** Paso 7: abre el ranking (`nav-ranking` en celular, `tab-ranking` en escritorio, D-29). */
export async function showRanking(page: Page, testInfo: TestInfo): Promise<void> {
  await page.getByTestId(isMobile(testInfo) ? 'nav-ranking' : 'tab-ranking').click();
}

/** `GET /api/leaderboard` con la misma cookie de la página. */
export async function getLeaderboard(
  page: Page,
  cutoff: LeaderboardCutoff = 'live',
): Promise<LeaderboardResponse> {
  const response = await page.request.get(`/api/leaderboard?cutoff=${cutoff}`);
  expect(response.status()).toBe(200);
  return leaderboardResponseSchema.parse(await response.json());
}
