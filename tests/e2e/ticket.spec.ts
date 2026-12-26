/**
 * Casos aparte del flujo (`docs/qa/data-testid.md`): el monto mínimo (Q9), la venta parcial
 * (`docs/qa/plan.md` §4.4), cancelar y el invitado.
 */
import { randomUUID } from 'node:crypto';
import { MIN_ORDER_USD, orderSchema } from '@coin/shared';
import { expect, test } from '@playwright/test';
import { SYMBOL, buyAmount, codeOf, getAccount, isMobile, login, showPanel } from './helpers.js';

test('un monto bajo el mínimo se bloquea en el ticket, el servidor lo rechaza y queda en el historial', async ({
  page,
}, testInfo) => {
  await login(page, codeOf(testInfo, 'minimum'));
  await showPanel(page, testInfo, 'trade');
  await expect(page.getByTestId('ticket-status')).toHaveAttribute('data-state', 'ready');

  await page.getByTestId('ticket-amount').fill(String(MIN_ORDER_USD / 2));
  await expect(page.getByTestId('ticket-status')).toHaveAttribute('data-state', 'below-minimum');
  await expect(page.getByTestId('ticket-buy')).toBeDisabled();

  // Q9: el ticket calcula con el monto estimado, así que el rechazo del servidor se prueba directo.
  // MIN_ORDER_USD exactos compran una cantidad redondeada hacia abajo (D-09), que cuesta menos.
  const response = await page.request.post('/api/orders', {
    data: {
      symbol: SYMBOL,
      side: 'buy',
      type: 'market',
      amountUsd: MIN_ORDER_USD,
      clientOrderId: randomUUID(),
    },
  });
  expect(response.status()).toBe(201);
  const order = orderSchema.parse(await response.json());
  expect(order.status).toBe('rejected');
  expect(order.rejectReason).toBe('below_minimum');

  // El rechazo queda en el historial con su motivo crudo (regla 5).
  await showPanel(page, testInfo, 'history');
  const row = page.locator(`[data-testid="history-row"][data-order-id="${order.id}"]`);
  await expect(row).toHaveAttribute('data-state', 'rejected');
  await expect(row).toHaveAttribute('data-error-code', 'below_minimum');
});

test('venta parcial: vender parte de la posición la deja abierta y más pequeña', async ({
  page,
}, testInfo) => {
  await login(page, codeOf(testInfo, 'sell'));
  await expect(await buyAmount(page, testInfo, '1000')).toHaveAttribute('data-state', 'success');
  const bought = (await getAccount(page)).positions.find((p) => p.symbol === SYMBOL);
  expect(bought).toBeDefined();

  await expect(page.getByTestId('ticket-status')).toHaveAttribute('data-state', 'ready');
  await page.getByTestId('ticket-amount').fill('400');
  await page.getByTestId('ticket-sell').click();
  await page.getByTestId('ticket-confirm').click();
  await expect(page.getByTestId('ticket-result')).toHaveAttribute('data-state', 'success');

  const left = (await getAccount(page)).positions.find((p) => p.symbol === SYMBOL);
  expect(left).toBeDefined();
  expect(Number(left!.quantity)).toBeGreaterThan(0);
  expect(Number(left!.quantity)).toBeLessThan(Number(bought!.quantity));
  await showPanel(page, testInfo, 'positions');
  await expect(page.getByTestId(`position-row-${SYMBOL}`)).toBeVisible();
});

test('cancelar no envía nada: ni la compra ni el cierre', async ({ page }, testInfo) => {
  await login(page, codeOf(testInfo, 'cancel'));
  await showPanel(page, testInfo, 'trade');
  await expect(page.getByTestId('ticket-status')).toHaveAttribute('data-state', 'ready');

  /** Las órdenes y los cierres que salen del navegador. */
  const sent: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (request.method() === 'POST' && /\/(orders|close)$/.test(pathname)) sent.push(pathname);
  });

  await test.step('los montos rápidos escriben el monto', async () => {
    for (const quick of ['5000', '1000', '100']) {
      await page.getByTestId(`ticket-quick-${quick}`).click();
      await expect(page.getByTestId('ticket-amount')).toHaveValue(quick);
      const pressed = page.locator('[data-testid^="ticket-quick-"][aria-pressed="true"]');
      await expect(pressed).toHaveCount(1);
      await expect(pressed).toHaveAttribute('data-testid', `ticket-quick-${quick}`);
    }
  });

  await test.step('cancelar la compra', async () => {
    await page.getByTestId('ticket-buy').click();
    await expect(page.getByTestId('ticket-confirm')).toBeVisible();
    await page.getByTestId('ticket-cancel').click();
    await expect(page.getByTestId('ticket-confirm')).toHaveCount(0);
    await expect(page.getByTestId('ticket-result')).toHaveCount(0);
    await expect(page.getByTestId('ticket-amount')).toHaveValue('100');
  });

  await test.step('comprar de verdad, con el monto rápido, y cancelar el cierre', async () => {
    await page.getByTestId('ticket-buy').click();
    await page.getByTestId('ticket-confirm').click();
    await expect(page.getByTestId('ticket-result')).toHaveAttribute('data-state', 'success');

    await showPanel(page, testInfo, 'positions');
    await page.getByTestId(`position-close-${SYMBOL}`).click();
    await expect(page.getByTestId('position-confirm')).toBeVisible();
    await page.getByTestId('position-cancel').click();
    await expect(page.getByTestId('position-confirm')).toHaveCount(0);
    await expect(page.getByTestId('position-result')).toHaveCount(0);
    await expect(page.getByTestId(`position-row-${SYMBOL}`)).toBeVisible();
  });

  await test.step('solo salió la compra confirmada, y por 100 USD', async () => {
    const { positions } = await getAccount(page);
    expect(positions).toHaveLength(1);
    // Hasta 1 USD menos, por el redondeo de la cantidad hacia abajo (D-09).
    const cost = positions[0]!.quantity * positions[0]!.avgEntryPrice;
    expect(Math.abs(cost - 100)).toBeLessThan(2);
    expect(sent).toEqual(['/api/orders']);
  });
});

test('invitado: ve el mercado en vivo, no puede operar y llega al ingreso', async ({
  page,
}, testInfo) => {
  await page.goto('/ingreso');
  await page.getByTestId('login-guest').click();
  await expect(page).not.toHaveURL(/\/ingreso/);

  await expect(page.getByTestId('chart')).toHaveAttribute('data-state', 'ready');
  await expect(page.getByTestId('connection-status')).toHaveAttribute('data-state', 'live');
  await expect(page.getByTestId('header-price')).toHaveAttribute('data-value', /\d/);

  await expect(page.getByTestId('ticket-status')).toHaveAttribute('data-state', 'no-session');
  await expect(page.getByTestId('ticket-buy')).toBeDisabled();
  await expect(page.getByTestId('ticket-sell')).toBeDisabled();
  // En celular se busca desde "Cuenta": el rediseño V1.0 pasa "Salir" a esa pestaña.
  if (isMobile(testInfo)) await page.getByTestId('nav-account').click();
  await expect(page.getByTestId('logout')).toHaveCount(0);

  await showPanel(page, testInfo, 'trade');
  await page.getByTestId('ticket-login').click();
  await expect(page).toHaveURL(/\/ingreso/);
  await expect(page.getByTestId('login-code')).toBeVisible();
});
