/**
 * Buscar y cambiar de símbolo. La cabecera, la gráfica, el ticket y la orden tienen que hablar del
 * mismo: el rediseño V1.0 (D-38) mueve todas esas piezas.
 */
import { SYMBOLS } from '@coin/shared';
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

const OTHER = 'AAPL';
const AMOUNT_USD = 1000;

test('elegir otro símbolo cambia la cabecera, la gráfica, el ticket y la orden', async ({
  page,
}, testInfo) => {
  const search = page.getByTestId('symbols-search');
  const rows = page.locator('[data-testid^="symbol-row-"]');
  const header = page.getByTestId('header-symbol');
  const headerPrice = page.getByTestId('header-price');
  /** El precio de `OTHER` en la lista, justo antes de elegirlo. */
  let listPrice = 0;

  await login(page, codeOf(testInfo, 'symbols'));
  await expect(header).toContainText(SYMBOL);

  await test.step('la lista trae todos los símbolos, con el precio en vivo', async () => {
    if (isMobile(testInfo)) {
      // Se abre desde la barra de abajo o tocando el símbolo de la cabecera.
      await page.getByTestId('nav-markets').click();
      await expect(search).toBeVisible();
      await page.getByTestId('nav-terminal').click();
      await expect(search).toBeHidden();
      await header.click();
    }
    await expect(search).toBeVisible();
    await expect(rows).toHaveCount(SYMBOLS.length);
    listPrice = await waitForChange(page.getByTestId(`symbol-price-${OTHER}`));
  });

  await test.step('el buscador filtra por nombre y por símbolo', async () => {
    await search.fill('apple');
    await expect(rows).toHaveCount(1);
    await expect(page.getByTestId(`symbol-row-${OTHER}`)).toBeVisible();
    await search.fill('zzz');
    await expect(rows).toHaveCount(0);
    await search.fill(OTHER.toLowerCase());
    await expect(rows).toHaveCount(1);
  });

  await test.step('la cabecera, la gráfica y el ticket pasan al símbolo elegido', async () => {
    await page.getByTestId(`symbol-row-${OTHER}`).click();
    await expect(header).toContainText(OTHER);
    // El precio se mueve: basta con que esté a menos de 2 % del que mostraba la lista.
    await expect
      .poll(async () => Math.abs((await dataValue(headerPrice)) / listPrice - 1))
      .toBeLessThan(0.02);

    // En celular, elegirlo lleva de vuelta a la terminal.
    const chart = page.getByTestId('chart');
    await expect(chart).toBeVisible();
    await expect(chart).toHaveAccessibleName(new RegExp(OTHER));
    await expect(chart).toHaveAttribute('data-state', 'ready');

    // La estimación usa el precio nuevo: cantidad × precio da el monto, menos lo que se pierde al
    // redondear a 0,01 acciones.
    await page.getByTestId('ticket-amount').fill(String(AMOUNT_USD));
    const estimate = page.getByTestId('ticket-estimate');
    await expect
      .poll(async () => {
        const cost = (await dataValue(estimate)) * (await dataValue(headerPrice));
        return Math.abs(cost - AMOUNT_USD);
      })
      .toBeLessThan(5);
  });

  if (!isMobile(testInfo)) {
    // En celular la hoja de confirmación tapa la lista.
    await test.step('cambiar de símbolo cierra la confirmación del anterior', async () => {
      await page.getByTestId('ticket-buy').click();
      await expect(page.getByTestId('ticket-confirm')).toBeVisible();
      await search.fill('');
      await page.getByTestId(`symbol-row-${SYMBOL}`).click();
      await expect(header).toContainText(SYMBOL);
      await expect(page.getByTestId('ticket-confirm')).toHaveCount(0);
      await page.getByTestId(`symbol-row-${OTHER}`).click();
      await expect(header).toContainText(OTHER);
    });
  }

  await test.step('la orden sale con el símbolo elegido', async () => {
    const result = await buyAmount(page, testInfo, String(AMOUNT_USD));
    await expect(result).toHaveAttribute('data-state', 'success');
    const { positions } = await getAccount(page);
    expect(positions.map((position) => position.symbol)).toEqual([OTHER]);
    await showPanel(page, testInfo, 'positions');
    await expect(page.getByTestId(`position-row-${OTHER}`)).toBeVisible();
    await expect(page.getByTestId(`position-row-${SYMBOL}`)).toHaveCount(0);
  });
});
