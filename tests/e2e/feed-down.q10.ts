/**
 * Q10: si el feed cae (`docs/qa/data-testid.md`, "Si el feed cae"; criterio 5 del Go/No-Go). Plan
 * aprobado por el Gerente el 2026-12-13:
 *
 * - A. Se cae el WebSocket de mercado: market-data se detiene de verdad (P1) y se vuelve a
 *   levantar. La web lo muestra y se recupera sola, sin recargar.
 * - B. El proveedor deja de mandar precios: market-data sigue vivo con una grabación que calla 50 s
 *   (P2). El servidor marca el símbolo obsoleto, sin aviso de conexión, y vuelve a vigente cuando
 *   llegan precios.
 *
 *   pnpm --filter @coin/qa e2e:q10
 */
import { staleAfterMs } from '@coin/shared';
import { expect, test, type Page } from '@playwright/test';
import { SYMBOL, codeOf, login, showPanel } from './helpers.js';
import { GAP_RECORDING, MarketDataProcess } from './market-data-process.js';

const marketData = new MarketDataProcess();

// Al terminar o fallar, market-data se detiene y el puerto queda libre (nota del Gerente).
test.afterEach(async () => {
  await marketData.stop();
});

function statuses(page: Page) {
  return {
    connection: page.getByTestId('connection-status'),
    banner: page.getByTestId('connection-banner'),
    symbol: page.getByTestId(`symbol-status-${SYMBOL}`),
    ticket: page.getByTestId('ticket-status'),
  };
}

/** Marca la página: si sigue la marca al final, la web se recuperó sin recargar. */
async function markPage(page: Page): Promise<void> {
  await page.evaluate(() => {
    (globalThis as { q10Mark?: boolean }).q10Mark = true;
  });
}

async function stillSamePage(page: Page): Promise<boolean> {
  return page.evaluate(() => (globalThis as { q10Mark?: boolean }).q10Mark === true);
}

test('A: se cae el WebSocket de mercado, la web lo avisa y se recupera sola', async ({
  page,
}, testInfo) => {
  await marketData.start({ kind: 'mock' });
  await login(page, codeOf(testInfo, 'feed'));
  await showPanel(page, testInfo, 'trade');
  const { connection, banner, symbol, ticket } = statuses(page);
  await expect(connection).toHaveAttribute('data-state', 'live');
  await expect(symbol).toHaveAttribute('data-state', 'live');
  await expect(ticket).toHaveAttribute('data-state', 'ready');
  await expect(banner).toHaveCount(0);
  await markPage(page);

  await marketData.stop();
  await expect(connection).toHaveAttribute('data-state', 'reconnecting');
  await expect(banner).toBeVisible();
  await expect(ticket).toHaveAttribute('data-state', 'offline');
  // Sin conexión, el símbolo pasa a obsoleto cuando su último tick supera el umbral (D-29).
  await expect(symbol).toHaveAttribute('data-state', 'stale', {
    timeout: staleAfterMs(SYMBOL) + 15_000,
  });

  await marketData.start({ kind: 'mock' });
  await expect(connection).toHaveAttribute('data-state', 'live', { timeout: 60_000 });
  await expect(banner).toHaveCount(0);
  await expect(symbol).toHaveAttribute('data-state', 'live');
  await expect(ticket).toHaveAttribute('data-state', 'ready');
  expect(await stillSamePage(page)).toBe(true);
});

test('B: el proveedor deja de mandar precios, el símbolo queda obsoleto sin aviso de conexión', async ({
  page,
}, testInfo) => {
  await marketData.start({ kind: 'replay', file: GAP_RECORDING });
  await login(page, codeOf(testInfo, 'feed'));
  await showPanel(page, testInfo, 'trade');
  const { connection, banner, symbol, ticket } = statuses(page);
  await markPage(page);

  // La grabación manda BTCUSDT 3 s y calla 50 s: el servidor lo marca obsoleto a los 30 s.
  await expect(symbol).toHaveAttribute('data-state', 'stale', { timeout: 120_000 });
  await expect(ticket).toHaveAttribute('data-state', 'stale');
  await expect(connection).toHaveAttribute('data-state', 'live');
  await expect(banner).toHaveCount(0);

  // Llega el tick del final de la grabación (o empieza otra vuelta): vuelve a vigente.
  await expect(symbol).toHaveAttribute('data-state', 'live', { timeout: 90_000 });
  await expect(ticket).toHaveAttribute('data-state', 'ready');
  await expect(banner).toHaveCount(0);
  expect(await stillSamePage(page)).toBe(true);
});
