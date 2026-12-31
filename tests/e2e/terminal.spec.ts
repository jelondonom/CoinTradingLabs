/**
 * Piezas nuevas de la terminal V1.0 (D-38), con los nombres de `docs/qa/data-testid.md`: la barra
 * derecha, el cambio de 24 h, los favoritos, el puesto y el resultado abierto.
 */
import { INITIAL_BALANCE_USD, SYMBOLS, marketSummaryResponseSchema } from '@coin/shared';
import { expect, test, type Page } from '@playwright/test';
import {
  SYMBOL,
  buyAmount,
  codeOf,
  enterAsGuest,
  isMobile,
  login,
  showRanking,
} from './helpers.js';

/** Varios `data-value` leídos a la vez, porque cambian juntos con cada precio. Sin número, `NaN`. */
function dataValues(page: Page, names: readonly string[]): Promise<number[]> {
  return page.evaluate(
    (ids) =>
      ids.map((id) => {
        const element = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
        return Number(element?.dataset.value ?? NaN);
      }),
    names,
  );
}

test('barra derecha: cambia de pestaña, se oculta y "Operar" trae el ticket', async ({
  page,
}, testInfo) => {
  const code = codeOf(testInfo, 'side');
  await login(page, code);

  if (isMobile(testInfo)) {
    // En celular no hay barra derecha: la lista y el ranking son secciones de la barra de abajo.
    await expect(page.getByTestId('nav-markets')).toBeVisible();
    for (const name of ['tab-watchlist', 'tab-ranking', 'sidebar-toggle', 'ticket-open']) {
      await expect(page.getByTestId(name)).toHaveCount(0);
    }
    return;
  }

  const list = page.getByTestId('symbols-search');
  const ranking = page.getByTestId('ranking-me');
  const ticket = page.getByTestId('ticket-buy');
  const listTab = page.getByTestId('tab-watchlist');
  const rankingTab = page.getByTestId('tab-ranking');
  const toggle = page.getByTestId('sidebar-toggle');

  await test.step('abre en Seguimiento, con el ticket debajo', async () => {
    await expect(listTab).toHaveAttribute('aria-pressed', 'true');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(list).toBeVisible();
    await expect(ticket).toBeVisible();
    await expect(page.getByTestId('ticket-open')).toHaveCount(0);
  });

  await test.step('el ranking toma el lugar de la lista y "Comprar" no se mueve', async () => {
    const before = await ticket.boundingBox();
    await rankingTab.click();
    await expect(rankingTab).toHaveAttribute('aria-pressed', 'true');
    await expect(listTab).toHaveAttribute('aria-pressed', 'false');
    await expect(ranking).toBeVisible();
    await expect(list).toBeHidden();
    expect(await ticket.boundingBox()).toEqual(before);
  });

  await test.step('al ocultarla, la gráfica crece', async () => {
    const chart = page.getByTestId('chart');
    const { width } = (await chart.boundingBox())!;
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(ranking).toBeHidden();
    await expect(ticket).toBeHidden();
    await expect.poll(async () => (await chart.boundingBox())!.width).toBeGreaterThan(width + 300);
  });

  await test.step('"Operar" trae el ticket y deja el teclado en él', async () => {
    await page.getByTestId('ticket-open').click();
    await expect(ticket).toBeVisible();
    await expect(page.getByTestId('ticket-open')).toHaveCount(0);
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('ticket-amount')).toBeFocused();
  });

  await test.step('una pestaña también la muestra', async () => {
    await toggle.click();
    await listTab.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(list).toBeVisible();
    await expect(ticket).toBeVisible();
  });

  await test.step('quien entra después de otro encuentra el ticket a la vista', async () => {
    await toggle.click();
    await page.getByTestId('logout').click();
    // Sin recargar: al recargar siempre está a la vista.
    await page.getByTestId('login-code').fill(code);
    await page.getByTestId('login-submit').click();
    await expect(ticket).toBeVisible();
  });
});

test('cambio de 24 h: es el precio contra la apertura y, sin resumen, no hay número', async ({
  page,
}, testInfo) => {
  const SUMMARY = '**/market/summary';
  const changes = page.locator('[data-testid="header-change"], [data-testid^="symbol-change-"]');

  await test.step('sin resumen no hay número: nunca un 0', async () => {
    await page.route(SUMMARY, (route) => route.abort());
    const failed = page.waitForEvent('requestfailed', (request) =>
      request.url().endsWith('/market/summary'),
    );
    await enterAsGuest(page);
    await failed;
    await expect(page.getByTestId('header-price')).toHaveAttribute('data-value', /\d/);
    await expect(changes).toHaveCount(SYMBOLS.length + 1);
    await expect(changes.and(page.locator('[data-value]'))).toHaveCount(0);
  });

  await test.step('con resumen, en la cabecera y en cada fila', async () => {
    await page.unroute(SUMMARY);
    await page.reload();
    if (isMobile(testInfo)) await page.getByTestId('nav-markets').click();
    await expect(changes.and(page.locator('[data-value]'))).toHaveCount(SYMBOLS.length + 1);

    const response = await page.request.get('/market/summary');
    const { symbols } = marketSummaryResponseSchema.parse(await response.json());
    expect(symbols).toHaveLength(SYMBOLS.length);
    for (const { symbol, open24h } of symbols) {
      const pairs = [[`symbol-price-${symbol}`, `symbol-change-${symbol}`]];
      if (symbol === SYMBOL) pairs.push(['header-price', 'header-change']);
      for (const pair of pairs) {
        const [price, change] = await dataValues(page, pair);
        expect.soft(change, pair[1]).toBeCloseTo((price! / open24h - 1) * 100, 8);
      }
    }
  });
});

test('favoritos: la estrella sube el símbolo, sigue al recargar y no cambia el elegido', async ({
  page,
}, testInfo) => {
  const rows = page.locator('[data-testid^="symbol-row-"]');
  const star = (symbol: string) => page.getByTestId(`symbol-favorite-${symbol}`);
  /** Los símbolos, de arriba abajo. */
  const order = () =>
    rows.evaluateAll((all) => all.map((row) => row.dataset.testid!.replace('symbol-row-', '')));
  const showList = async () => {
    if (isMobile(testInfo)) await page.getByTestId('nav-markets').click();
    await expect(rows).toHaveCount(SYMBOLS.length);
  };

  await enterAsGuest(page);
  await showList();
  expect(await order()).toEqual(SYMBOLS);

  await test.step('las marcadas quedan de primeras, en el orden de siempre', async () => {
    for (const symbol of ['LLY', 'AAPL']) {
      await expect(star(symbol)).toHaveAttribute('aria-pressed', 'false');
      await star(symbol).click();
      await expect(star(symbol)).toHaveAttribute('aria-pressed', 'true');
    }
    expect((await order()).slice(0, 3)).toEqual(['AAPL', 'LLY', SYMBOL]);
    // Marcar no elige el símbolo ni, en celular, saca de la lista.
    await expect(page.getByTestId('symbols-search')).toBeVisible();
    await expect(page.getByTestId('header-symbol')).toContainText(SYMBOL);
  });

  await test.step('siguen al recargar y, al quitarlas, cada una vuelve a su lugar', async () => {
    await page.reload();
    await showList();
    expect((await order()).slice(0, 3)).toEqual(['AAPL', 'LLY', SYMBOL]);
    for (const symbol of ['LLY', 'AAPL']) {
      await expect(star(symbol)).toHaveAttribute('aria-pressed', 'true');
      await star(symbol).click();
      await expect(star(symbol)).toHaveAttribute('aria-pressed', 'false');
    }
    expect(await order()).toEqual(SYMBOLS);
  });
});

test('DEF-019: en celular, "Atrás" desde Ranking vuelve a la terminal', async ({
  page,
}, testInfo) => {
  // En escritorio el ranking es una pestaña de la barra derecha: no hay a dónde volver.
  if (!isMobile(testInfo)) return;
  await login(page, codeOf(testInfo, 'side'));
  await showRanking(page, testInfo);
  await expect(page.getByTestId('nav-ranking')).toHaveAttribute('aria-current', 'page');
  await page.goBack();

  test.fail(true, 'DEF-019: "Atrás" saca de la app');
  const terminal = page.getByTestId('nav-terminal');
  await expect(terminal).toHaveAttribute('aria-current', 'page', { timeout: 5_000 });
});

test('DEF-019: al recargar siguen el símbolo y la temporalidad', async ({ page }, testInfo) => {
  const symbol = page.getByTestId('header-symbol');
  const chart = page.getByTestId('chart');
  await enterAsGuest(page);
  if (isMobile(testInfo)) await page.getByTestId('nav-markets').click();
  await page.getByTestId('symbol-row-AAPL').click();
  await page.getByTestId('chart-interval-5m').click();
  await expect(symbol).toContainText('AAPL');
  await expect(chart).toHaveAttribute('data-interval', '5m');

  await page.reload();
  await expect(page.getByTestId('connection-status')).toHaveAttribute('data-state', 'live');

  test.fail(true, 'DEF-019: vuelve a BTCUSD en 1m');
  await expect(symbol).toContainText('AAPL', { timeout: 5_000 });
  await expect(chart).toHaveAttribute('data-interval', '5m');
});

test('puesto y resultado abierto: los mismos del ranking y de la posición', async ({
  page,
}, testInfo) => {
  await login(page, codeOf(testInfo, 'figures'));
  await expect(await buyAmount(page, testInfo, '1000')).toHaveAttribute('data-state', 'success');
  await showRanking(page, testInfo);
  await expect(page.getByTestId('ranking-me')).toBeVisible();
  // En celular las cifras están en "Cuenta"; el ranking y la posición siguen en la página, ocultos.
  if (isMobile(testInfo)) await page.getByTestId('nav-account').click();

  await test.step('el puesto es el de la fila propia', async () => {
    await expect(page.getByTestId('account-rank')).toBeVisible();
    await expect
      .poll(async () => {
        const [rank] = await dataValues(page, ['account-rank']);
        return page.locator(`[data-testid="ranking-row-${rank}"][data-me="true"]`).count();
      })
      .toBe(1);
  });

  await test.step('el resultado abierto es el de la posición y cuadra con el patrimonio', async () => {
    const names = ['account-equity', 'account-realized-pnl', `position-pnl-${SYMBOL}`];
    // En escritorio, el resultado abierto solo se ve en la fila de la posición.
    if (isMobile(testInfo)) names.push('account-unrealized-pnl');
    await expect
      .poll(async () => {
        const [equity, realized, position, open = position] = await dataValues(page, names);
        const sinceStart = equity! - realized! - INITIAL_BALANCE_USD;
        return Math.max(Math.abs(sinceStart - position!), Math.abs(open! - position!));
      })
      .toBeLessThan(0.011);
  });
});
