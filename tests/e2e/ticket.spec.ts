/**
 * Casos aparte del flujo (`docs/qa/data-testid.md`): el monto mínimo (Q9), la venta parcial
 * (`docs/qa/plan.md` §4.4), cancelar, el invitado y lo que le pasó a alguien que nunca había visto la
 * app (DEF-014, DEF-016, DEF-017, DEF-020 y DEF-021 de `docs/qa/defectos.md`).
 */
import { randomUUID } from 'node:crypto';
import { MIN_ORDER_USD, orderSchema } from '@coin/shared';
import { expect, test } from '@playwright/test';
import {
  SYMBOL,
  buyAmount,
  codeOf,
  dataValue,
  enterAsGuest,
  getAccount,
  isMobile,
  login,
  showPanel,
} from './helpers.js';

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

test('DEF-014: un doble toque en "Confirmar" compra una vez y deja ver el aviso', async ({
  page,
}, testInfo) => {
  await login(page, codeOf(testInfo, 'double-tap'));
  await showPanel(page, testInfo, 'trade');
  await expect(page.getByTestId('ticket-status')).toHaveAttribute('data-state', 'ready');
  const orders: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/orders'))
      orders.push(request.url());
  });

  await page.getByTestId('ticket-buy').click();
  const box = (await page.getByTestId('ticket-confirm').boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  // Lo que tarda una persona en leer: la ventana no cuenta un toque de los primeros 300 ms.
  await page.waitForTimeout(500);

  if (isMobile(testInfo)) {
    // Sin esperar entre los dos: en una máquina lenta dejarían de ser un doble toque.
    await Promise.all([page.touchscreen.tap(x, y), page.touchscreen.tap(x, y)]);
  } else {
    await page.mouse.dblclick(x, y);
  }
  await expect(page.getByTestId('ticket-result')).toBeVisible({ timeout: 5_000 });
  await expect(page.getByTestId('ticket-result')).toHaveAttribute('data-state', 'success');
  expect(orders).toHaveLength(1);
});

test('DEF-016: "50.000" en el monto son cincuenta mil, como los escribe la app', async ({
  page,
}, testInfo) => {
  await enterAsGuest(page);
  await showPanel(page, testInfo, 'trade');
  const amount = page.getByTestId('ticket-amount');
  const estimate = page.getByTestId('ticket-estimate');
  const price = page.getByTestId('header-price');
  await expect(price).toHaveAttribute('data-value', /\d/);

  /** Que la cantidad estimada, al precio de ahora, cueste `usd`: es el monto que entendió la web. */
  const expectAmount = async (text: string, usd: number): Promise<void> => {
    await amount.fill('');
    await amount.pressSequentially(text);
    await expect(estimate).toHaveAttribute('data-value', /\d/);
    const cost = (await dataValue(estimate)) * (await dataValue(price));
    expect(Math.abs(cost / usd - 1), `"${text}" se entendió como ${cost} USD`).toBeLessThan(0.01);
  };

  // Con dos decimales, el punto y la coma separan centavos: eso no cambia.
  await expectAmount('2500', 2500);
  await expectAmount('2500,50', 2500.5);
  await expectAmount('2500.50', 2500.5);

  test.fail(true, 'DEF-016: el punto de los miles se toma como decimal');
  await expectAmount('50.000', 50_000);
  await expectAmount('1.000,50', 1000.5);
});

test('DEF-017: antes de la hora, el rechazo habla de la competencia y no del símbolo', async ({
  page,
}, testInfo) => {
  await login(page, codeOf(testInfo, 'early'));
  const result = await buyAmount(page, testInfo, '1000');
  await expect(result).toHaveAttribute('data-state', 'error');

  test.fail(true, 'DEF-017: dice "Este símbolo no está disponible", con todos los símbolos');
  await expect(result).toContainText(/competencia/i, { timeout: 2_000 });
});

test('DEF-020: desde la posición se vende una parte, y lo demás sigue abierto', async ({
  page,
}, testInfo) => {
  await login(page, codeOf(testInfo, 'part'));
  await expect(await buyAmount(page, testInfo, '1000')).toHaveAttribute('data-state', 'success');
  const [bought] = (await getAccount(page)).positions;
  await showPanel(page, testInfo, 'positions');
  await page.getByTestId(`position-close-${SYMBOL}`).click();
  await expect(page.getByTestId('position-confirm')).toBeVisible();

  test.fail(true, 'DEF-020: solo se puede cerrar todo');
  // Al abrir está marcado "Todo": cerrar sigue siendo dos toques.
  const pressed = page.locator('[data-testid^="position-part-"][aria-pressed="true"]');
  await expect(pressed).toHaveAttribute('data-testid', 'position-part-100', { timeout: 2_000 });
  await page.getByTestId('position-part-50').click();
  await expect(pressed).toHaveAttribute('data-testid', 'position-part-50');
  await page.getByTestId('position-confirm').click();
  await expect(page.getByTestId('position-result')).toHaveAttribute('data-state', 'success');

  // Con margen: el precio se mueve entre elegir y vender, y la cantidad se redondea.
  const [left] = (await getAccount(page)).positions;
  expect(left).toBeDefined();
  expect(left!.quantity / bought!.quantity).toBeCloseTo(0.5, 1);
  await expect(page.getByTestId(`position-row-${SYMBOL}`)).toBeVisible();
});

test('DEF-021: al cerrar una posición, el aviso dice cuánto se ganó o se perdió', async ({
  page,
}, testInfo) => {
  await login(page, codeOf(testInfo, 'result'));
  await expect(await buyAmount(page, testInfo, '1000')).toHaveAttribute('data-state', 'success');
  await showPanel(page, testInfo, 'positions');
  await page.getByTestId(`position-close-${SYMBOL}`).click();
  await page.getByTestId('position-confirm').click();
  const result = page.getByTestId('position-result');
  await expect(result).toHaveAttribute('data-state', 'success');

  // Con una sola compra y un solo cierre, el resultado de la cuenta es el de esta posición.
  const { realizedPnl } = (await getAccount(page)).account;
  const amount = Math.abs(realizedPnl).toLocaleString('es-CO', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  test.fail(true, 'DEF-021: solo dice cuánto se recibió');
  // El monto suelto: que no sea el final de otro número, como el precio.
  await expect(result).toContainText(new RegExp(`(?<![\\d.,])${amount}(?!\\d)`), {
    timeout: 2_000,
  });
  if (realizedPnl !== 0)
    await expect(result).toContainText(realizedPnl < 0 ? /−|perd/i : /\+|gan/i);
});
