import type { Candle } from '@coin/shared';
import type { IChartApi } from 'lightweight-charts';
import { describe, expect, it } from 'vitest';
import type { ChartColors } from './chart-colors.js';
import { drawOn } from './fake-canvas.js';
import { createExtremes, createLastPrice, type PriceSeries } from './price-marks.js';

const PANE = { width: 400, height: 200 };
const AXIS = { width: 60, height: 200 };
const colors = { up: 'verde', down: 'rojo', text: 'texto', surface: 'fondo' } as ChartColors;
const getColors = () => colors;

/** Una gráfica con velas cada 10 px y el precio 0 abajo: un punto del precio es un píxel. */
function chartWith(
  bars: object[],
  { from = 0, to = 39, height = PANE.height, panes = 1, visible = true } = {},
) {
  const chart = {
    options: () => ({ layout: { fontSize: 11, fontFamily: 'sistema' } }),
    panes: () => Array(panes),
    paneSize: () => ({ ...PANE, height }),
    timeScale: () => ({
      getVisibleLogicalRange: () => ({ from, to }),
      logicalToCoordinate: (index: number) => (index - from) * 10,
    }),
  } as unknown as IChartApi;
  const series = {
    options: () => ({ visible }),
    dataByIndex: (index: number) => bars[index] ?? null,
    priceToCoordinate: (price: number) => height - price,
    priceFormatter: () => ({ format: (price: number) => `$${price}` }),
    priceScale: () => ({ options: () => ({ scaleMargins: { top: 0.2, bottom: 0.1 } }) }),
  } as unknown as PriceSeries;
  return { chart, series };
}

const text = (content: string, x: number, y: number, look: object = {}) => ({
  shape: 'text',
  color: 'texto',
  text: content,
  at: [x, y],
  align: 'left',
  font: '600 11px sistema',
  ...look,
});

describe('último precio', () => {
  function drawLast(last: Candle | undefined, ratio = 1, visible = true) {
    const { chart, series } = chartWith([], { visible });
    const primitive = createLastPrice(chart, series, () => last, getColors);
    return {
      line: drawOn({ ...PANE, ratio }, primitive.paneViews?.()),
      label: drawOn({ ...AXIS, ratio }, primitive.priceAxisPaneViews?.()),
    };
  }
  const candle = (open: number, close: number) => ({ open, close }) as Candle;

  it('la línea y la etiqueta van a la altura del precio y del mismo color', () => {
    for (const [open, color] of [
      [90, 'verde'],
      [100, 'verde'],
      [110, 'rojo'],
    ] as const) {
      expect(drawLast(candle(open, 100))).toEqual({
        line: [
          { shape: 'line', color, from: [0, 100.5], to: [400, 100.5], width: 1, dash: [2, 3] },
        ],
        label: [
          { shape: 'rect', color, at: [0, 91], size: [60, 18] },
          text('$100', 10, 104, { color: 'fondo' }),
        ],
      });
    }
  });

  it('con el zoom al 125 % los bordes siguen cayendo en píxeles enteros', () => {
    const { line, label } = drawLast(candle(90, 98), 1.25);
    // Un trazo de 1 px va centrado en medio píxel.
    expect(line[0]).toMatchObject({ from: [0, 128.5], width: 1 });
    expect(label[0]).toMatchObject({ at: [0, 116], size: [75, 23] });
    expect(label[1]).toMatchObject({ font: '600 13.75px sistema' });
  });

  it('cerca del borde, la etiqueta se ve entera', () => {
    expect(drawLast(candle(0, 199)).label[0]).toMatchObject({ at: [0, 0], size: [60, 18] });
    expect(drawLast(candle(0, 1)).label[0]).toMatchObject({ at: [0, 182], size: [60, 18] });
  });

  it('si el precio no cabe en la escala, o no hay velas, no dibuja nada', () => {
    for (const last of [candle(0, -1), candle(0, 201), undefined]) {
      expect(drawLast(last)).toEqual({ line: [], label: [] });
    }
  });

  it('con el precio oculto, tampoco', () => {
    expect(drawLast(candle(90, 100), 1, false)).toEqual({ line: [], label: [] });
  });
});

describe('máximo y mínimo', () => {
  const bar = (high: number, low: number) => ({ high, low });

  type View = { from?: number; to?: number; height?: number; visible?: boolean };
  function drawExtremes(bars: object[], view?: View) {
    const { chart, series } = chartWith(bars, view);
    return drawOn(PANE, createExtremes(chart, series, getColors, () => 0).paneViews?.());
  }
  /** Solo los números escritos: primero el máximo. */
  const numbers = (...args: Parameters<typeof drawExtremes>) =>
    drawExtremes(...args).flatMap((item) => (item.shape === 'text' ? [item.text] : []));

  it('escribe cada número al lado de su vela, unido por una línea', () => {
    expect(drawExtremes([bar(120, 110), bar(150, 100), bar(130, 50)])).toEqual([
      { shape: 'rect', color: 'texto', at: [10, 50], size: [20, 1] },
      { shape: 'outline', color: 'fondo', text: '$150', at: [34, 54] },
      text('$150', 34, 54),
      { shape: 'rect', color: 'texto', at: [20, 150], size: [20, 1] },
      { shape: 'outline', color: 'fondo', text: '$50', at: [44, 154] },
      text('$50', 44, 154),
    ]);
  });

  it('en la mitad derecha, el número va a la izquierda de la vela', () => {
    const bars = Array.from({ length: 40 }, (_, index) => bar(index === 30 ? 150 : 100, 90));
    const [line, , number] = drawExtremes(bars);
    expect(line).toMatchObject({ at: [300, 50], size: [-20, 1] });
    expect(number).toEqual(text('$150', 276, 54, { align: 'right' }));
  });

  it('solo cuentan las velas con el centro a la vista', () => {
    const bars = [bar(190, 10), bar(150, 50), bar(140, 60), bar(180, 20)];
    expect(numbers(bars, { from: 0.6, to: 2.4 })).toEqual(['$150', '$50']);
    expect(numbers(bars, { from: 0.4, to: 2.4 })).toEqual(['$190', '$10']);
    expect(numbers(bars, { from: 0.6, to: 2.6 })).toEqual(['$180', '$20']);
  });

  it('si empatan, queda la primera: el número no salta a la vela que se está formando', () => {
    const [high, , , low] = drawExtremes([bar(150, 50), bar(120, 80), bar(150, 50)]);
    expect(high).toMatchObject({ shape: 'rect', at: [0, 50] });
    expect(low).toMatchObject({ shape: 'rect', at: [0, 150] });
  });

  it('en línea y área cuenta el cierre', () => {
    expect(numbers([{ value: 100 }, { value: 160 }, { value: 40 }])).toEqual(['$160', '$40']);
  });

  it('si los dos números se pisarían, queda el máximo', () => {
    expect(numbers([bar(100, 88)])).toEqual(['$100']);
    expect(numbers([bar(100, 87)])).toEqual(['$100', '$87']);
  });

  it('si solo se ve el lugar vacío antes o después de las velas, no dibuja nada', () => {
    expect(numbers([bar(100, 50)], { from: 5, to: 20 })).toEqual([]);
    expect(numbers([bar(100, 50)], { from: -20, to: -5 })).toEqual([]);
    expect(numbers([bar(100, 50)], { from: -20, to: 5 })).toEqual(['$100', '$50']);
  });

  it('con el precio oculto no quedan números sueltos', () => {
    expect(numbers([bar(100, 50)], { visible: false })).toEqual([]);
  });

  it('va encima de las líneas de los indicadores', () => {
    const { chart, series } = chartWith([]);
    const views = createExtremes(chart, series, getColors, () => 0).paneViews?.();
    expect(views?.map((view) => view.zOrder?.())).toEqual(['top']);
  });

  /** Lo que la escala deja libre, además de su 20 % de arriba y su 10 % de abajo. */
  function margins({ legend = 0, ...size }: { height: number; panes?: number; legend?: number }) {
    const { chart, series } = chartWith([], size);
    const primitive = createExtremes(chart, series, getColors, () => legend);
    return primitive.autoscaleInfo?.(0 as never, 9 as never);
  }

  it('en una gráfica baja deja libre la franja del logo de TradingView', () => {
    // 30 px del logo y 7,5 del número, menos el 10 %.
    expect(margins({ height: 200 })).toEqual({
      priceRange: null,
      margins: { above: 0, below: 17.5 },
    });
    expect(margins({ height: 500 })?.margins).toEqual({ above: 0, below: 0 });
  });

  it('con más paneles el logo está en el último: aquí solo estorba el divisor', () => {
    expect(margins({ height: 80, panes: 2 })?.margins?.below).toBe(3.5);
    expect(margins({ height: 200, panes: 2 })?.margins?.below).toBe(0);
  });

  it('si es tan baja que las velas quedarían aplastadas, la franja del logo no se aparta', () => {
    // Los 37,5 px de abajo y el 20 % de arriba les dejarían menos de un tercio.
    expect(margins({ height: 80 })?.margins).toEqual({ above: 0, below: 0 });
    expect(margins({ height: 81 })?.margins?.below).toBeCloseTo(29.4);
    // La leyenda sí conserva la suya.
    expect(margins({ height: 110, legend: 44 })?.margins).toEqual({ above: 29.5, below: 0 });
  });

  it('sin esa franja el logo taparía el mínimo: queda el máximo', () => {
    expect(numbers([bar(60, 10)], { height: 80 })).toEqual(['$60']);
    expect(numbers([bar(60, 10)], { height: 81 })).toEqual(['$60', '$10']);
  });

  it('deja libre la franja de la leyenda, sin quitarles a las velas más de la mitad', () => {
    // 52 px de la leyenda y 7,5 del número, menos el 20 %.
    expect(margins({ height: 200, legend: 52 })?.margins?.above).toBe(19.5);
    expect(margins({ height: 200, legend: 150 })?.margins?.above).toBe(60);
    expect(margins({ height: 500, legend: 52 })?.margins?.above).toBe(0);
  });
});
