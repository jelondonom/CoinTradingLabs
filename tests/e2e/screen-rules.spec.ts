/**
 * Reglas de pantalla que el rediseño V1.0 (D-38) no puede romper, en celular y escritorio y en los
 * dos temas. Cómo se mide cada una: `screen-rules.ts`. Los fallos son suaves (`expect.soft`): una
 * corrida muestra todos los problemas, no solo el primero.
 */
import { randomUUID } from 'node:crypto';
import { orderSchema } from '@coin/shared';
import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { SYMBOL, codeOf, isMobile, login, showPanel, showRanking } from './helpers.js';
import { installScreenRules, visiblePoints, walkFocus } from './screen-rules.js';

const THEMES = { light: 'tema claro', dark: 'tema oscuro' } as const;
const SCHEMES = ['light', 'dark'] as const;
/** Lo mínimo que se puede tocar con el dedo, en px (hallazgo A5 de `docs/web/plan-v0.1.md`). */
const MIN_TOUCH = 44;

test.beforeEach(({ page }) => installScreenRules(page));

/** Mide lo que hay en pantalla en los dos temas. En celular, también el tamaño para tocar. */
async function checkScreen(page: Page, testInfo: TestInfo, screen: string): Promise<void> {
  const minTarget = isMobile(testInfo) ? MIN_TOUCH : 0;
  for (const colorScheme of SCHEMES) {
    await page.emulateMedia({ colorScheme });
    const problems = await page.evaluate(async (min) => {
      const rules = window.screenRules;
      await rules.settled();
      return {
        seSaleDelAncho: rules.overflow(),
        pocoContraste: await rules.lowContrast(),
        pequenoParaTocar: rules.smallTargets(min),
      };
    }, minTarget);
    expect
      .soft(problems, `${screen}, ${THEMES[colorScheme]}`)
      .toEqual({ seSaleDelAncho: [], pocoContraste: [], pequenoParaTocar: [] });
  }
}

/** Entero: dentro de la pantalla sin desplazarse y sin nada encima. */
async function expectInFullView(locator: Locator, what: string): Promise<void> {
  await expect(locator).toBeVisible();
  expect.soft(await visiblePoints(locator), `${what}: puntos a la vista, de 9`).toBe(9);
}

/** La licencia de Lightweight Charts exige la atribución: toda gráfica a la vista lleva su logo. */
async function expectChartLogos(page: Page): Promise<void> {
  for (const chart of await page.getByTestId('chart').filter({ visible: true }).all()) {
    await expectInFullView(chart.locator('a[href*="tradingview.com"]'), 'logo de TradingView');
  }
}

/** Recorre la pantalla con Tab en los dos temas: el foco se ve siempre y llega a `reachable`. */
async function expectVisibleFocus(page: Page, screen: string, reachable: string[]): Promise<void> {
  for (const colorScheme of SCHEMES) {
    await page.emulateMedia({ colorScheme });
    const { stops, problems } = await walkFocus(page);
    expect.soft(problems, `foco en ${screen}, ${THEMES[colorScheme]}`).toEqual([]);
    expect.soft(stops, `paradas de Tab en ${screen}`).toEqual(expect.arrayContaining(reachable));
  }
}

async function loginReady(page: Page, code: string): Promise<void> {
  await login(page, code);
  await expect(page.getByTestId('chart')).toHaveAttribute('data-state', 'ready');
  await expect(page.getByTestId('ticket-status')).toHaveAttribute('data-state', 'ready');
}

test('cada pantalla cabe a lo ancho, se lee en los dos temas y se puede tocar', async ({
  page,
}, testInfo) => {
  const check = (screen: string) => checkScreen(page, testInfo, screen);

  await test.step('ingreso e invitado', async () => {
    await page.goto('/ingreso');
    await expect(page.getByTestId('login-code')).toBeVisible();
    await check('ingreso');
    // Un código muy corto da el error sin preguntarle al servidor: no gasta intentos (D-13).
    await page.getByTestId('login-code').fill('AB');
    await page.getByTestId('login-submit').click();
    await expect(page.getByTestId('login-error')).toBeVisible();
    await check('ingreso con error');

    await page.getByTestId('login-guest').click();
    await expect(page.getByTestId('ticket-status')).toHaveAttribute('data-state', 'no-session');
    await check('terminal de invitado');
  });

  await test.step('terminal: el logo de TradingView y "Comprar" se ven enteros', async () => {
    await loginReady(page, codeOf(testInfo, 'screens'));
    await check('terminal');
    await expect(page.getByTestId('chart').first()).toBeVisible();
    await expectChartLogos(page);
    await expectInFullView(page.getByTestId('ticket-buy'), 'Comprar');
  });

  await test.step('confirmación y resultado de una compra', async () => {
    await page.getByTestId('ticket-buy').click();
    await expect(page.getByTestId('ticket-confirm')).toBeVisible();
    await check('confirmación de la compra');
    await page.getByTestId('ticket-confirm').click();
    await expect(page.getByTestId('ticket-result')).toHaveAttribute('data-state', 'success');
    await check('resultado de la compra');
  });

  await test.step('posiciones, cierre e historial', async () => {
    await showPanel(page, testInfo, 'positions');
    await expect(page.getByTestId(`position-row-${SYMBOL}`)).toBeVisible();
    await check('posiciones');
    await expectChartLogos(page);
    await page.getByTestId(`position-close-${SYMBOL}`).click();
    await expect(page.getByTestId('position-confirm')).toBeVisible();
    await check('confirmación del cierre');
    await page.getByTestId('position-cancel').click();

    await showPanel(page, testInfo, 'history');
    await expect(page.getByTestId('history-row')).toBeVisible();
    await check('historial');
    await expectChartLogos(page);
  });

  await test.step('ranking y, en celular, mercados y cuenta', async () => {
    await showRanking(page, testInfo);
    await expect(page.getByTestId('ranking-row-1')).toBeVisible();
    await check('ranking');
    // En escritorio la lista y las cifras de la cuenta están siempre a la vista: ya se midieron.
    if (!isMobile(testInfo)) return;
    await page.getByTestId('nav-markets').click();
    await expect(page.getByTestId('symbols-search')).toBeVisible();
    await check('mercados');
    await page.getByTestId('nav-account').click();
    await expect(page.getByTestId('account-balance')).toBeVisible();
    await check('cuenta');
  });
});

test('teclado: el foco se ve en cada parada y Esc cancela sin perderlo', async ({
  page,
}, testInfo) => {
  /** Abre con Enter y cancela con Esc: el foco entra a "Confirmar" y vuelve al botón que abrió. */
  const expectEscapeCancels = async (opener: Locator, confirm: Locator) => {
    await opener.press('Enter');
    await expect(confirm).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(confirm).toHaveCount(0);
    await expect(opener).toBeFocused();
  };

  await test.step('ingreso', async () => {
    await page.goto('/ingreso');
    await expect(page.getByTestId('login-code')).toBeVisible();
    await expectVisibleFocus(page, 'ingreso', ['login-code', 'login-submit', 'login-guest']);
  });

  await test.step('terminal', async () => {
    await loginReady(page, codeOf(testInfo, 'keyboard'));
    await expectVisibleFocus(page, 'terminal', [
      'logout',
      'chart-interval-1m',
      'ticket-amount',
      'ticket-quick-1000',
      'ticket-buy',
      'tab-positions',
    ]);
  });

  await test.step('comprar y cerrar solo con el teclado', async () => {
    const buy = page.getByTestId('ticket-buy');
    await expectEscapeCancels(buy, page.getByTestId('ticket-confirm'));
    await buy.press('Enter');
    await expect(page.getByTestId('ticket-confirm')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('ticket-result')).toHaveAttribute('data-state', 'success');

    await showPanel(page, testInfo, 'positions');
    const close = page.getByTestId(`position-close-${SYMBOL}`);
    await expectEscapeCancels(close, page.getByTestId('position-confirm'));
  });
});

test('DEF-009: Esc cierra la confirmación aunque antes se toque su texto', async ({
  page,
}, testInfo) => {
  await loginReady(page, codeOf(testInfo, 'escape'));
  await page.getByTestId('ticket-buy').click();
  await page.getByRole('dialog').getByRole('heading').click();
  await page.keyboard.press('Escape');
  // D-21: quien corrija DEF-009 borra solo esta línea.
  test.fail(true, 'DEF-009: al tocar el texto, el foco sale de la confirmación y Esc no hace nada');
  // Cerrar es inmediato: esperar los 15 s de siempre solo alargaría el CI mientras siga abierto.
  await expect(page.getByTestId('ticket-confirm')).toHaveCount(0, { timeout: 2_000 });
  await expect(page.getByTestId('ticket-buy')).toBeFocused();
});

test('DEF-010: en Posiciones se puede tocar el símbolo aunque su nombre sea corto', async ({
  page,
}, testInfo) => {
  await loginReady(page, codeOf(testInfo, 'target'));
  // Directo a la API: aquí importa la fila, no el ticket. LLY es el nombre más angosto.
  const response = await page.request.post('/api/orders', {
    data: {
      symbol: 'LLY',
      side: 'buy',
      type: 'market',
      amountUsd: 1000,
      clientOrderId: randomUUID(),
    },
  });
  expect(orderSchema.parse(await response.json()).status).toBe('filled');
  await showPanel(page, testInfo, 'positions');
  await expect(page.getByTestId('position-row-LLY')).toBeVisible();
  // D-21: quien corrija DEF-010 borra solo esta línea.
  test.fail(isMobile(testInfo), 'DEF-010: a 360 px, el botón del símbolo mide menos de 44 px');
  await checkScreen(page, testInfo, 'posiciones con LLY');
});

test('DEF-011: el texto de ejemplo de los campos se lee en los dos temas', async ({
  page,
}, testInfo) => {
  const problems: string[] = [];
  const measure = async () => {
    for (const colorScheme of SCHEMES) {
      await page.emulateMedia({ colorScheme });
      const found = await page.evaluate(() => window.screenRules.lowContrastPlaceholders());
      problems.push(...found.map((problem) => `${THEMES[colorScheme]}, ${problem}`));
    }
  };
  await page.goto('/ingreso');
  await expect(page.getByTestId('login-code')).toBeVisible();
  await measure();
  await page.getByTestId('login-guest').click();
  if (isMobile(testInfo)) await page.getByTestId('nav-markets').click();
  await expect(page.getByTestId('symbols-search')).toBeVisible();
  await measure();
  // D-21: quien corrija DEF-011 borra solo esta línea.
  test.fail(true, 'DEF-011: en el tema claro el contraste no llega a 4,5');
  expect(problems).toEqual([]);
});
