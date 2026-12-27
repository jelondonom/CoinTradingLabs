import type { IChartApi } from 'lightweight-charts';
import { describe, expect, it } from 'vitest';
import type { ChartColors } from './chart-colors.js';
import { drawOn } from './fake-canvas.js';
import {
  createPaneMarks,
  createSqueezeDots,
  spreadLabels,
  type IndicatorSeries,
} from './indicator-marks.js';

const PANE = { width: 400, height: 100 };
const AXIS = { width: 60, height: 100 };
const names = { line: 'raya', raised: 'caja', text: 'texto', muted: 'gris', surface: 'fondo' };
const colors = names as ChartColors;

/** Una serie con el valor `bottom` en el borde de abajo del panel: un punto es un píxel. */
const seriesFrom = (bottom: number) =>
  ({ priceToCoordinate: (value: number) => 100 - value + bottom }) as unknown as IndicatorSeries;

describe('spreadLabels', () => {
  const spread = (...centers: number[]) => spreadLabels(centers, 16, { top: 4, bottom: 96 });

  it('si no se tapan, cada una queda en su lugar', () => {
    expect(spread(20, 60)).toEqual([20, 60]);
    expect(spread(20, 36)).toEqual([20, 36]);
  });

  it('las que se tapan se separan, y siguen en su orden', () => {
    expect(spread(50, 52)).toEqual([50, 66]);
    expect(spread(52, 50)).toEqual([66, 50]);
    expect(spread(50, 50, 50)).toEqual([50, 66, 82]);
  });

  it('cerca de un borde se ven enteras', () => {
    expect(spread(0, 3)).toEqual([12, 28]);
    expect(spread(97, 95)).toEqual([88, 72]);
  });
});

describe('eje de un panel', () => {
  const chart = {
    options: () => ({ layout: { fontSize: 11, fontFamily: 'sistema' } }),
  } as unknown as IChartApi;

  function draw(levels: number[], values: number[]) {
    const labels = values.map((value) => ({ value, text: `v${value}`, color: `color-${value}` }));
    const getColors = () => colors;
    const marks = createPaneMarks(chart, seriesFrom(0), levels, () => labels, getColors);
    return { ...marks, axis: drawOn(AXIS, marks.priceAxisPaneViews?.()) };
  }
  /** Lo escrito en el eje. */
  const texts = (...args: Parameters<typeof draw>) =>
    draw(...args).axis.flatMap((item) => (item.shape === 'text' ? [item.text] : []));

  it('los niveles van detrás de las líneas, del color de la rejilla', () => {
    const views = draw([70, 30], []).paneViews?.();
    expect(views?.map((view) => view.zOrder?.())).toEqual(['bottom']);
    expect(drawOn(PANE, views)).toEqual([
      { shape: 'rect', color: 'raya99', at: [0, 30], size: [400, 1] },
      { shape: 'rect', color: 'raya99', at: [0, 70], size: [400, 1] },
    ]);
  });

  it('escribe los niveles y, en una caja con el borde de su línea, el último valor', () => {
    const text = { shape: 'text', align: 'left' };
    expect(draw([70, 30], [50]).axis).toEqual([
      { ...text, color: 'gris', text: '70', at: [10, 34], font: '400 11px sistema' },
      { ...text, color: 'gris', text: '30', at: [10, 74], font: '400 11px sistema' },
      { shape: 'rect', color: 'caja', at: [0, 42], size: [60, 16] },
      { shape: 'rect', color: 'color-50', at: [0, 42], size: [3, 16] },
      { ...text, color: 'texto', text: 'v50', at: [10, 54], font: '600 11px sistema' },
    ]);
  });

  it('no escribe un nivel que quedaría debajo de una caja', () => {
    expect(texts([70, 30], [60])).toEqual(['30', 'v60']);
    expect(texts([70, 30], [54])).toEqual(['70', '30', 'v54']);
    // La segunda caja se corre hacia abajo, hasta el 30.
    expect(texts([70, 30], [50, 49])).toEqual(['70', 'v50', 'v49']);
  });

  it('lo que no cabe en la escala no se dibuja', () => {
    expect(texts([70, -1], [101, 40])).toEqual(['70', 'v40']);
  });
});

describe('puntos del Squeeze', () => {
  const dotColors = () => ({ dot: 'morado', surface: 'fondo' });

  /** Dibuja una vela cada `spacing` px, con el cero a media altura. */
  function draw(squeeze: (number | null)[], spacing: number, ratio = 1) {
    const chart = {
      timeScale: () => ({
        getVisibleLogicalRange: () => ({ from: 0.4, to: squeeze.length - 0.6 }),
        logicalToCoordinate: (logical: number) => logical * spacing,
        options: () => ({ barSpacing: spacing }),
      }),
    } as unknown as IChartApi;
    const at = () => (logical: number) => squeeze[logical];
    const dots = createSqueezeDots(chart, seriesFrom(-50), at, dotColors);
    return drawOn({ ...PANE, ratio }, dots.paneViews?.());
  }
  const circle = (color: string, x: number, radius: number) => ({
    shape: 'circle',
    color,
    at: [x, 50.5],
    radius,
  });

  it('lleno con compresión, hueco sin ella, y nada donde faltan velas', () => {
    expect(draw([null, 1, -1, 0], 10)).toEqual([
      circle('fondo', 10.5, 3.5),
      circle('fondo', 20.5, 3.5),
      circle('fondo', 30.5, 3.5),
      circle('morado', 10.5, 2.5),
      circle('morado', 20.5, 2.5),
      circle('morado', 30.5, 2.5),
      circle('fondo', 20.5, 1.5),
      circle('fondo', 30.5, 1.5),
    ]);
  });

  it('con las velas más juntas se achica, para no montarse', () => {
    expect(draw([1], 5)).toEqual([circle('fondo', 0.5, 3.1), circle('morado', 0.5, 2.1)]);
  });

  it('en una pantalla de 2 píxeles por punto mide el doble', () => {
    expect(draw([1], 10, 2)[1]).toEqual({
      shape: 'circle',
      color: 'morado',
      at: [0.5, 100.5],
      radius: 5,
    });
  });

  it('si no cabe un punto por vela es una franja: gruesa con compresión y fina sin ella', () => {
    expect(draw([1, 1, -1, 0, 1], 2)).toEqual([
      { shape: 'rect', color: 'morado', at: [-1, 49], size: [4, 3] },
      { shape: 'rect', color: 'morado', at: [3, 50], size: [4, 1] },
      { shape: 'rect', color: 'morado', at: [7, 49], size: [2, 3] },
    ]);
  });
});
