/**
 * Reglas de pantalla que el rediseño V1.0 (D-38) no puede romper, en celular y escritorio y en los
 * dos temas. Cómo se mide cada una: `screen-rules.ts`. Los fallos son suaves (`expect.soft`): una
 * corrida muestra todos los problemas, no solo el primero.
 */
import { randomUUID } from 'node:crypto';
import { orderSchema } from '@coin/shared';
import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import {
  SYMBOL,
  codeOf,
  enterAsGuest,
  isMobile,
  login,
  showPanel,
  showRanking,
} from './helpers.js';
import { openReferenceChart } from './reference-chart.js';
import { installScreenRules, visiblePoints, walkFocus } from './screen-rules.js';

const THEME_NAMES = { light: 'tema claro', dark: 'tema oscuro' } as const;
type Theme = keyof typeof THEME_NAMES;
/** El oscuro va de último: es el que trae la página, y así cada medida la deja como estaba. */
const THEMES: readonly Theme[] = ['light', 'dark'];
/** Lo mínimo que se puede tocar con el dedo, en px (hallazgo A5 de `docs/web/plan-v0.1.md`). */
const MIN_TOUCH = 44;

test.beforeEach(({ page }) => installScreenRules(page));

/**
 * Pone el tema como `index.html` al abrir: guardado en `coin.theme` y puesto en `<html>`. Sin tocar
 * el botón, que no está en todas las pantallas, y sin recargar, que cerraría lo que está abierto.
 */
async function setTheme(page: Page, theme: Theme): Promise<void> {
  await page.evaluate((value) => {
    localStorage.setItem('coin.theme', value);
    document.documentElement.dataset.theme = value;
  }, theme);
  // Si la web cambia la forma de poner el tema, falla aquí: si no, se mediría dos veces el mismo.
  await expect(page.locator('html')).toHaveCSS('color-scheme', theme);
}

/** Mide lo que hay en pantalla en los dos temas. En celular, también el tamaño para tocar. */
async function checkScreen(page: Page, testInfo: TestInfo, screen: string): Promise<void> {
  const minTarget = isMobile(testInfo) ? MIN_TOUCH : 0;
  for (const theme of THEMES) {
    await setTheme(page, theme);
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
      .soft(problems, `${screen}, ${THEME_NAMES[theme]}`)
      .toEqual({ seSaleDelAncho: [], pocoContraste: [], pequenoParaTocar: [] });
  }
}

/** Los campos vacíos cuyo texto de ejemplo no se lee, en los dos temas. */
async function unreadablePlaceholders(page: Page): Promise<string[]> {
  const problems: string[] = [];
  for (const theme of THEMES) {
    await setTheme(page, theme);
    const found = await page.evaluate(() => window.screenRules.lowContrastPlaceholders());
    problems.push(...found.map((problem) => `${THEME_NAMES[theme]}, ${problem}`));
  }
  return problems;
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
  for (const theme of THEMES) {
    await setTheme(page, theme);
    const { stops, problems } = await walkFocus(page);
    expect.soft(problems, `foco en ${screen}, ${THEME_NAMES[theme]}`).toEqual([]);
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

  if (!isMobile(testInfo)) {
    await test.step('escritorio con la barra derecha oculta', async () => {
      await page.getByTestId('sidebar-toggle').click();
      await expectInFullView(page.getByTestId('ticket-open'), 'Operar');
      await check('terminal sin la barra derecha');
      await expectChartLogos(page);
    });
  }
});

test('gráfica con indicadores: la leyenda cabe, se lee y deja ver el logo', async ({
  page,
}, testInfo) => {
  await openReferenceChart(page, [{ id: 'ema' }, { id: 'bollinger' }, { id: 'rsi' }]);
  await checkScreen(page, testInfo, 'gráfica con indicadores');
  await expectChartLogos(page);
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

  // En celular los dos se alcanzan desde "Cuenta": el rediseño V1.0 pasa "Salir" a esa pestaña.
  const accountButtons = ['logout', 'theme-toggle'];
  // En celular la lista es otra sección. La barra derecha es una sola parada: dentro se usan las flechas.
  const sideButtons = [`symbol-favorite-${SYMBOL}`, 'tab-watchlist'];

  await test.step('terminal', async () => {
    await loginReady(page, codeOf(testInfo, 'keyboard'));
    await expectVisibleFocus(page, 'terminal', [
      ...(isMobile(testInfo) ? [] : [...accountButtons, ...sideButtons]),
      'chart-interval-1m',
      'ticket-amount',
      'ticket-quick-1000',
      'ticket-buy',
      'tab-positions',
    ]);
  });

  if (isMobile(testInfo)) {
    await test.step('cuenta', async () => {
      // Con el teclado: Safari no le da el foco a un botón al tocarlo, y Tab seguiría desde otro lado.
      await page.getByTestId('nav-account').press('Enter');
      await expectVisibleFocus(page, 'cuenta', accountButtons);
    });
  }

  await test.step('comprar y cerrar solo con el teclado', async () => {
    await showPanel(page, testInfo, 'trade');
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

test('muestra de componentes: cada pieza cabe, se lee, se puede tocar y muestra el foco', async ({
  page,
}, testInfo) => {
  // Fuera del build: solo la sirve Vite, que es con lo que corre la web del E2E.
  await page.goto('/src/components/ui/muestra.html');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await checkScreen(page, testInfo, 'muestra');
  expect.soft(await unreadablePlaceholders(page), 'texto de ejemplo en la muestra').toEqual([]);
  await expectVisibleFocus(page, 'muestra', ['theme-toggle']);
  // El nombre de un botón de ícono sale con el cursor o el teclado, nunca con el dedo.
  if (isMobile(testInfo)) return;
  await page.getByRole('button', { name: 'Ajustes', exact: true }).hover();
  await expect(page.getByText('Ajustes', { exact: true })).toBeVisible();
  await checkScreen(page, testInfo, 'muestra con el nombre de un botón a la vista');
});

test('tema: abre en oscuro, el botón lo cambia y la elección sigue al recargar', async ({
  page,
}, testInfo) => {
  const toggle = page.getByTestId('theme-toggle');
  /** El botón y la página dicen lo mismo. En celular, el botón se alcanza desde "Cuenta". */
  const expectTheme = async (theme: Theme) => {
    if (isMobile(testInfo)) await page.getByTestId('nav-account').click();
    await expect(toggle).toHaveAttribute('data-state', theme);
    await expect(page.locator('html')).toHaveCSS('color-scheme', theme);
  };

  // El tema del sistema no cuenta: cada vez que la página abre, es el contrario del que debe verse.
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/ingreso');
  await page.getByTestId('login-guest').click();
  await expectTheme('dark');

  for (const theme of ['light', 'dark'] as const) {
    await toggle.click();
    await expectTheme(theme);
    expect(await page.evaluate(() => localStorage.getItem('coin.theme'))).toBe(theme);
    await page.emulateMedia({ colorScheme: theme === 'light' ? 'dark' : 'light' });
    await page.reload();
    await expectTheme(theme);
  }
});

test('DEF-009: Esc cierra la confirmación aunque antes se toque su texto', async ({
  page,
}, testInfo) => {
  await loginReady(page, codeOf(testInfo, 'escape'));
  await page.getByTestId('ticket-buy').click();
  await page.getByRole('dialog').getByRole('heading').click();
  await page.keyboard.press('Escape');
  // Cerrar es inmediato: no hace falta esperar los 15 s de siempre.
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
  await checkScreen(page, testInfo, 'posiciones con LLY');
});

test('DEF-011: el texto de ejemplo de los campos se lee en los dos temas', async ({
  page,
}, testInfo) => {
  await page.goto('/ingreso');
  await expect(page.getByTestId('login-code')).toBeVisible();
  const problems = await unreadablePlaceholders(page);
  await page.getByTestId('login-guest').click();
  if (isMobile(testInfo)) await page.getByTestId('nav-markets').click();
  await expect(page.getByTestId('symbols-search')).toBeVisible();
  problems.push(...(await unreadablePlaceholders(page)));
  expect(problems).toEqual([]);
});

test('DEF-012: con la letra al 150 %, la página no es más ancha que la pantalla', async ({
  page,
}) => {
  await enterAsGuest(page);
  await page.addStyleTag({ content: 'html { font-size: 150% }' });
  const [pageWidth, screenWidth] = await page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    return [scrollWidth, clientWidth];
  });
  // En un celular la confirmación de la compra toma el ancho de la página: lo que sobra se corta.
  expect(pageWidth).toBe(screenWidth);
});

test('DEF-013: con tres paneles de indicadores, la leyenda no tapa el logo de TradingView', async ({
  page,
}, testInfo) => {
  // Lo que le queda a la página en un portátil de 1366×768. En celular no hay paneles.
  if (!isMobile(testInfo)) await page.setViewportSize({ width: 1366, height: 633 });
  await openReferenceChart(page, [{ id: 'rsi' }, { id: 'macd' }, { id: 'volume' }]);
  test.fail(!isMobile(testInfo), 'DEF-013: la leyenda del último panel queda encima');
  await expectChartLogos(page);
});
