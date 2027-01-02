/**
 * Indicadores en la gráfica (D-40): el número de la leyenda es el de las fórmulas de control de QA, y los
 * paneles cambian de alto.
 */
import { expect, test, type Page } from '@playwright/test';
import * as control from '../indicators/control.js';
import type { Line } from '../indicators/ta-lib.js';
import { dataValue, isMobile } from './helpers.js';
import { openReferenceChart, referenceCandles } from './reference-chart.js';

type Expected = {
  id: string;
  params?: Record<string, number>;
  /** Su nombre en los `data-testid`. */
  key: string;
  /** `data-params`. */
  numbers: string;
  /** 0 es sobre el precio. */
  pane: number;
  /** Sus líneas, vela a vela. `null` si le faltan velas. */
  lines: Record<string, Line> | null;
};

/** Sobre el precio, y dos paneles. Dos medias, para ver que cada una lleva su número. */
const FIRST: readonly Expected[] = [
  { id: 'sma', params: { period: 200 }, key: 'sma-1', numbers: '200', pane: 0, lines: null },
  {
    id: 'sma',
    key: 'sma-2',
    numbers: '20',
    pane: 0,
    lines: { value: control.sma(referenceCandles, { period: 20 }).sma },
  },
  {
    id: 'ema',
    params: { period: 50 },
    key: 'ema-1',
    numbers: '50',
    pane: 0,
    lines: { value: control.ema(referenceCandles, { period: 50 }).ema },
  },
  {
    id: 'bollinger',
    key: 'bollinger-1',
    numbers: '20,2',
    pane: 0,
    lines: control.bollinger(referenceCandles, { period: 20, width: 2 }),
  },
  {
    id: 'rsi',
    key: 'rsi-1',
    numbers: '14',
    pane: 1,
    lines: { value: control.rsi(referenceCandles, { period: 14 }).rsi },
  },
  {
    id: 'macd',
    key: 'macd-1',
    numbers: '12,26,9',
    pane: 2,
    lines: control.macd(referenceCandles, { fast: 12, slow: 26, signal: 9 }),
  },
];

const squeeze = control.squeeze(referenceCandles, { period: 20, bands: 2, channel: 1.5 });
const volumes = referenceCandles.map(({ volume }) => volume);

/** Los demás. El volumen, además, dice qué vela señala el cursor: no se repite. */
const SECOND: readonly Expected[] = [
  { id: 'volume', key: 'volume-1', numbers: '', pane: 1, lines: { value: volumes } },
  {
    id: 'adx',
    key: 'adx-1',
    numbers: '14',
    pane: 2,
    lines: control.adx(referenceCandles, { period: 14 }),
  },
  {
    id: 'squeeze',
    key: 'squeeze-1',
    numbers: '20,2,1.5',
    pane: 3,
    lines: { momentum: squeeze.momentum },
  },
];

/** Los números escritos son los de esa vela, contada desde 0. Los de estos indicadores y ninguno más. */
async function expectValues(
  page: Page,
  indicators: readonly Expected[],
  index: number,
): Promise<void> {
  const expected = indicators.flatMap(({ key, lines }) =>
    Object.entries(lines ?? {}).map(([line, values]) => [
      `indicator-value-${key}-${line}`,
      expect.closeTo(values[index]!, 8),
    ]),
  );
  const shown = page.locator('[data-testid^="indicator-value-"][data-value]');
  await expect
    .poll(
      () =>
        shown.evaluateAll((all) =>
          Object.fromEntries(all.map((el) => [el.dataset.testid, Number(el.dataset.value)])),
        ),
      `los valores de la vela ${index}`,
    )
    .toEqual(Object.fromEntries(expected));
}

for (const [title, indicators] of [
  ['medias, Bollinger, RSI y MACD', FIRST],
  ['volumen, ADX y Squeeze', SECOND],
] as const) {
  test(`indicadores: ${title} dicen en pantalla el número de control`, async ({
    page,
  }, testInfo) => {
    await openReferenceChart(page, indicators);
    // En celular no caben los paneles: solo sale lo que va sobre el precio.
    const shown = indicators.filter(({ pane }) => pane === 0 || !isMobile(testInfo));

    for (const { key, pane, numbers, lines } of indicators) {
      const row = page.getByTestId(`indicator-${key}`);
      if (!shown.some((other) => other.key === key)) {
        await expect(row).toHaveCount(0);
        continue;
      }
      await expect(row).toHaveAttribute('data-state', lines ? 'ready' : 'insufficient');
      await expect(row).toHaveAttribute('data-pane', String(pane));
      await expect(row).toHaveAttribute('data-params', numbers);
    }
    await expectValues(page, shown, referenceCandles.length - 1);
  });
}

test('indicadores: con el cursor en una vela, la leyenda da los valores de esa vela', async ({
  page,
}, testInfo) => {
  await openReferenceChart(page, SECOND);
  // Con el dedo no hay cursor, y sin paneles no hay nada que leer.
  if (isMobile(testInfo)) return;

  /** La vela que da la leyenda, contada desde 0. */
  const shownIndex = async () =>
    volumes.indexOf(await dataValue(page.getByTestId('indicator-value-volume-1-value')));
  const momentum = page.getByTestId('indicator-value-squeeze-1-momentum');
  const { x, y, width } = (await page.getByTestId('chart').boundingBox())!;
  /** Señala ese punto, a la izquierda del anterior, y devuelve su vela, que es más vieja. */
  const pointAt = async (place: number, previous: number) => {
    await expect
      .poll(async () => {
        // En Safari, la gráfica ignora el ratón durante los primeros 500 ms de la página.
        await page.mouse.move(x + width * place, y + 60);
        return shownIndex();
      })
      .toBeLessThan(previous);
    const index = await shownIndex();
    await expect(momentum).toHaveAttribute('data-squeeze', squeeze.on[index] ? 'on' : /off|none/);
    await expectValues(page, SECOND, index);
    return index;
  };

  // Sin cursor sale la última vela: cada punto tiene que dar una más vieja que el de antes.
  const near = await pointAt(0.82, referenceCandles.length - 1);
  const middle = await pointAt(0.61, near);
  const far = await pointAt(0.4, middle);
  const states = [near, far].map((index) => squeeze.on[index]);
  expect(states, 'una vela con compresión y otra sin ella').toEqual([1, 0]);
  // A igual distancia en la pantalla, igual cantidad de velas, o una de diferencia.
  expect(Math.abs(near - middle - (middle - far))).toBeLessThanOrEqual(1);
});

test('paneles: el divisor cambia el alto con el teclado y con el ratón, y sigue al recargar', async ({
  page,
}, testInfo) => {
  await openReferenceChart(page, [{ id: 'rsi' }, { id: 'macd' }]);
  const dividers = page.locator('[data-testid^="pane-divider-"]');
  await expect(dividers).toHaveCount(isMobile(testInfo) ? 0 : 2);
  if (isMobile(testInfo)) return;

  /** El alto de los dos paneles, en %. */
  const heights = () =>
    dividers.evaluateAll((all) => all.map((divider) => Number(divider.ariaValueNow)));
  const [rsi, macd] = await heights();

  await page.getByTestId('pane-divider-1').press('ArrowUp');
  await page.getByTestId('pane-divider-1').press('ArrowUp');
  const [taller] = await heights();
  expect(taller).toBeGreaterThan(rsi!);
  expect((await heights())[1]).toBe(macd);

  const box = (await page.getByTestId('pane-divider-2').boundingBox())!;
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.down();
  await page.mouse.move(middle.x, middle.y - 30, { steps: 3 });
  await page.mouse.up();
  const after = await heights();
  expect(after[1]).toBeGreaterThan(macd!);

  await page.reload();
  await expect(dividers).toHaveCount(2);
  expect(await heights()).toEqual(after);
});
