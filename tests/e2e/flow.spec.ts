/**
 * Flujo del participante (checklist V0, D-30), pasos 1 a 6 de `docs/qa/data-testid.md`, en celular
 * (360×740) y escritorio (1280×800). El paso 7 (ranking) entra con la tarea 9 del Backend.
 */
import { expect, test } from '@playwright/test';
import {
  SYMBOL,
  buyAmount,
  codeOf,
  dataValue,
  getAccount,
  isMobile,
  login,
  showPanel,
  waitForChange,
} from './helpers.js';

test('pasos 1 a 6: entrar, gráfica, comprar, P&L vivo, cerrar y cuadrar la cuenta', async ({
  page,
}, testInfo) => {
  await test.step('1. entrar con el código', async () => {
    await login(page, codeOf(testInfo, 'flow'));
  });

  await test.step('2. gráfica con historial, temporalidad y precio en vivo', async () => {
    const chart = page.getByTestId('chart');
    await expect(chart).toHaveAttribute('data-state', 'ready');
    await expect(page.getByTestId('connection-status')).toHaveAttribute('data-state', 'live');
    await expect(page.getByTestId('header-symbol')).toContainText(SYMBOL);

    await page.getByTestId('chart-interval-5m').click();
    await expect(page.getByTestId('chart-interval-5m')).toHaveAttribute('aria-pressed', 'true');
    await expect(chart).toHaveAttribute('data-interval', '5m');
    await expect(chart).toHaveAttribute('data-state', 'ready');

    await waitForChange(page.getByTestId('header-price'));
  });

  await test.step('3. comprar 1000 USD por monto', async () => {
    await showPanel(page, testInfo, 'trade');
    await page.getByTestId('ticket-amount').fill('1000');
    expect(await dataValue(page.getByTestId('ticket-estimate'))).toBeGreaterThan(0);
    const result = await buyAmount(page, testInfo, '1000');
    await expect(result).toHaveAttribute('data-state', 'success');
  });

  await test.step('4. la posición aparece y su P&L cambia', async () => {
    await showPanel(page, testInfo, 'positions');
    await expect(page.getByTestId(`position-row-${SYMBOL}`)).toBeVisible();
    await waitForChange(page.getByTestId(`position-pnl-${SYMBOL}`), 30_000);
  });

  await test.step('5. cerrar la posición y verla en el historial', async () => {
    await page.getByTestId(`position-close-${SYMBOL}`).click();
    await page.getByTestId('position-confirm').click();
    await expect(page.getByTestId('position-result')).toHaveAttribute('data-state', 'success');
    await expect(page.getByTestId('positions-empty')).toBeVisible();
    await expect(page.getByTestId(`position-row-${SYMBOL}`)).toHaveCount(0);

    await showPanel(page, testInfo, 'history');
    const rows = page.getByTestId('history-row');
    // La compra y el cierre, la más reciente primero.
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toHaveAttribute('data-state', 'filled');
    await expect(rows.nth(1)).toHaveAttribute('data-state', 'filled');
  });

  await test.step('6. saldo, equity y P&L realizado iguales a GET /account', async () => {
    const { account, positions } = await getAccount(page);
    expect(positions).toHaveLength(0);
    // Sin posiciones abiertas la equity es el saldo: los tres valores ya no se mueven.
    expect(Number(account.equity)).toBe(Number(account.balance));

    await expect
      .poll(() => dataValue(page.getByTestId('account-equity')))
      .toBe(Number(account.equity));
    if (isMobile(testInfo)) await page.getByTestId('nav-account').click();
    await expect
      .poll(() => dataValue(page.getByTestId('account-balance')))
      .toBe(Number(account.balance));
    await expect
      .poll(() => dataValue(page.getByTestId('account-realized-pnl')))
      .toBe(Number(account.realizedPnl));
  });
});

test('un código que no existe muestra el error unauthorized', async ({ page }) => {
  await page.goto('/ingreso');
  // Formato válido (XXXXX-XXXXX) y alfabeto válido, pero ninguna cuenta lo tiene.
  await page.getByTestId('login-code').fill('ZZZZZ-ZZZZZ');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('login-error')).toHaveAttribute('data-error-code', 'unauthorized');
  await expect(page).toHaveURL(/\/ingreso/);
});
