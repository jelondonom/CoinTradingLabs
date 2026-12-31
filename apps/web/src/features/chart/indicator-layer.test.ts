import type { Candle } from '@coin/shared';
import type { AutoscaleInfo, IChartApi, ISeriesPrimitive } from 'lightweight-charts';
import { describe, expect, it, vi } from 'vitest';
import { INDICATORS, calculate, type IndicatorId } from '../../lib/indicators/catalog.js';
import { randomCandles } from '../../lib/indicators/test-candles.js';
import { toChartTime } from './candle-data.js';
import type { ChartColors } from './chart-colors.js';
import { drawOn } from './fake-canvas.js';
import { createIndicatorLayer } from './indicator-layer.js';
import { placeIndicators } from './placed-indicator.js';
import { createReadings } from './readings.js';

vi.mock('lightweight-charts', () => ({ HistogramSeries: 'barras', LineSeries: 'línea' }));

type Data = { time: number; value: number; color?: string };
type SeriesOptions = {
  visible: boolean;
  color?: string;
  priceFormat: { tickmarksFormatter?: (values: number[]) => string[] };
  autoscaleInfoProvider: (original: () => object | null) => AutoscaleInfo | null;
};

const MINUTE = 60_000;
const offset = new Date().getTimezoneOffset();
const candles = randomCandles(120).map((candle, i, all): Candle => {
  const open = all[i - 1]?.close ?? candle.close;
  return { symbol: 'BTCUSD', interval: '1m', openTime: i * MINUTE, open, ...candle };
});
const timeOf = (index: number) => toChartTime(candles[index]!.openTime, offset) as number;

/** Una serie que guarda sus datos, sus opciones y lo que se le agrega. */
function fakeSeries(type: string, options: SeriesOptions, pane: number) {
  const primitives: ISeriesPrimitive[] = [];
  let data: Data[] = [];
  return {
    type,
    pane,
    options,
    primitives,
    getData: () => data,
    setData: vi.fn((all: Data[]) => void (data = all)),
    update(item: Data) {
      const same = data.at(-1)?.time === item.time;
      data = [...(same ? data.slice(0, -1) : data), item];
    },
    applyOptions: (changes: object) => Object.assign(options, changes),
    priceScale: () => ({ applyOptions: () => undefined }),
    attachPrimitive: (primitive: ISeriesPrimitive) => primitives.push(primitive),
    priceToCoordinate: () => 50,
  };
}

/** Una gráfica que anota lo que se le pide. La primera vela de la prueba está en `first`. */
function fakeChart(first = 0, paneCount = 3) {
  const drawn: ReturnType<typeof fakeSeries>[] = [];
  let onMove: ((event: { logical?: number }) => void) | undefined;
  const chart = {
    addSeries(...args: Parameters<typeof fakeSeries>) {
      drawn.push(fakeSeries(...args));
      return drawn.at(-1);
    },
    removeSeries: (series: (typeof drawn)[number]) => drawn.splice(drawn.indexOf(series), 1),
    options: () => ({ layout: { fontSize: 11, fontFamily: 'sistema' } }),
    panes: () => Array(paneCount),
    paneSize: () => ({ width: 400, height: 100 }),
    timeScale: () => ({ timeToIndex: (time: number) => first + (time - timeOf(0)) / 60 }),
    subscribeCrosshairMove: (listener: typeof onMove) => (onMove = listener),
    unsubscribeCrosshairMove: () => (onMove = undefined),
  };
  return {
    chart: chart as unknown as IChartApi,
    drawn,
    /** El cursor señala la posición `logical` de la gráfica, o sale de ella. */
    point: (logical?: number) => onMove?.({ logical }),
  };
}

/** Pone esos indicadores, con sus números por defecto y los colores del 1 en adelante. */
function open(ids: IndicatorId[], first?: number, hidden?: boolean, isDesktop = true) {
  const fake = fakeChart(first);
  const readings = createReadings();
  const palette = { theme: 'oscuro' };
  const layer = createIndicatorLayer({
    ...fake,
    indicators: placeIndicators(
      ids.map((id, i) => {
        const params = Object.entries(INDICATORS[id].params).map(([name, spec]) => [
          name,
          spec.default,
        ]);
        return { id, params: Object.fromEntries(params), color: (i + 1) as 1, hidden };
      }),
      true,
    ),
    symbol: 'BTCUSD',
    readings,
    // Cada color es el nombre de su variable con el tema.
    getColors: () => {
      const { theme } = palette;
      return new Proxy({}, { get: (_, name) => `${theme}-${String(name)}-` }) as ChartColors;
    },
    isDesktop,
  });
  return { ...fake, layer, readings, palette };
}

/** Los datos que debe tener la línea `line`: uno por cada vela que ya tiene valor. */
function expectedData(id: IndicatorId, line: string, count = candles.length) {
  return calculate(id, {}, candles.slice(0, count)).flatMap((point, index) => {
    const value = point?.[line] ?? null;
    return value === null ? [] : [{ time: timeOf(index), value }];
  });
}

const ids = Object.keys(INDICATORS) as IndicatorId[];
/** Las líneas en el orden en que se pintan: las barras del MACD van detrás de sus líneas. */
const linesOf = (id: IndicatorId) =>
  id === 'macd' ? ['histogram', 'macd', 'signal'] : INDICATORS[id].lines;

describe.each(ids)('indicador %s en la gráfica', (id) => {
  it('pinta el mismo valor que da su cálculo, a la hora de cada vela', () => {
    const { layer, drawn } = open([id]);
    layer.setHistory(candles, false);
    const data = drawn.map((series) =>
      series.getData().map(({ time, value }) => ({ time, value })),
    );
    expect(data).toEqual(linesOf(id).map((line) => expectedData(id, line)));
  });

  it('con precios en vivo queda igual que si se calculara todo otra vez', () => {
    const live = open([id]);
    // La última vela del historial todavía está en curso.
    live.layer.setHistory(candles.slice(0, 60), false);
    for (const candle of candles.slice(59)) {
      live.layer.update({ ...candle, close: candle.high });
      live.layer.update({ ...candle, close: candle.low });
      live.layer.update(candle);
    }
    const whole = open([id]);
    whole.layer.setHistory(candles, false);
    const data = ({ drawn }: typeof live) => drawn.map((series) => series.getData());
    expect(data(live)).toEqual(data(whole));
    expect(live.readings.getState()).toEqual(whole.readings.getState());
    // Cada precio cambió solo la última vela.
    for (const { setData } of live.drawn) expect(setData.mock.calls.length).toBeLessThanOrEqual(2);
  });
});

describe('sin velas suficientes', () => {
  it('no pinta nada ni da un valor', () => {
    const { layer, drawn, readings } = open(['rsi']);
    layer.setHistory(candles.slice(0, 14), false);
    expect(drawn[0]!.getData()).toEqual([]);
    expect(readings.getState()).toEqual({ 'rsi-1': { ready: false, point: null } });
    layer.update(candles[14]!);
    expect(drawn[0]!.getData()).toHaveLength(1);
    expect(readings.getState()['rsi-1']?.ready).toBe(true);
  });

  it('no está listo hasta que tiene todas sus líneas: +DI y −DI empiezan antes que el ADX', () => {
    const { layer, drawn, readings } = open(['adx']);
    layer.setHistory(candles.slice(0, 20), false);
    expect(drawn.map((series) => series.getData().length)).toEqual([0, 6, 6]);
    expect(readings.getState()).toEqual({ 'adx-1': { ready: false, point: null } });
  });

  it('si faltan velas más viejas, deja vacío el inicio que depende de ellas', () => {
    const { layer, drawn } = open(['ema']);
    layer.setHistory(candles, true);
    const calculator = INDICATORS.ema.create({}, { truncated: true });
    const values = candles.flatMap((candle) => calculator.next(candle)?.value ?? []);
    expect(values.length).toBeLessThan(candles.length - 19);
    expect(drawn[0]!.getData().map(({ value }) => value)).toEqual(values);
  });
});

describe('valores de la leyenda', () => {
  const points = calculate('rsi', {}, candles);

  it('son los de la vela que señala el cursor y, fuera de ellas, los de la última', () => {
    // Las 40 primeras velas de la gráfica son más viejas que las del indicador.
    const { layer, readings, point } = open(['rsi'], 40);
    layer.setHistory(candles, false);
    const shown = () => readings.getState()['rsi-1']?.point;
    expect(shown()).toEqual(points.at(-1));
    point(40 + 50);
    expect(shown()).toEqual(points[50]);
    // Con el cursor quieto, un precio nuevo no cambia la vela señalada.
    layer.update({ ...candles.at(-1)!, openTime: 120 * MINUTE });
    expect(shown()).toEqual(points[50]);
    for (const outside of [40 + 125, undefined]) {
      point(outside);
      expect(shown()).toEqual(readings.getState()['rsi-1']?.point);
      expect(shown()).not.toEqual(points[50]);
    }
  });

  it('en una vela que todavía no tenía valor no hay nada que leer', () => {
    const { layer, readings, point } = open(['rsi']);
    layer.setHistory(candles, false);
    point(5);
    expect(readings.getState()).toEqual({ 'rsi-1': { ready: true, point: null } });
  });
});

describe('colores', () => {
  it('cada línea lleva el suyo; las barras, verde o rojo', () => {
    const { layer, drawn } = open(['ema', 'macd', 'volume']);
    layer.setHistory(candles, false);
    const [ema, histogram, macd, signal, volume] = drawn;
    const lines = [ema, macd, signal].map((series) => series!.options.color);
    expect(lines).toEqual(['oscuro-chart-1-', 'oscuro-chart-2-', 'oscuro-chart-6-']);
    for (const { value, color } of histogram!.getData()) {
      expect(color).toBe(value >= 0 ? 'oscuro-up-bf' : 'oscuro-down-bf');
    }
    const directions = candles.map(({ open, close }) => (close >= open ? 'up' : 'down'));
    expect(volume!.getData().map(({ color }) => color)).toEqual(
      directions.map((direction) => `oscuro-${direction}-80`),
    );
    expect(new Set(directions).size).toBe(2);
  });

  it('con otro tema, repinta lo que ya estaba', () => {
    const { layer, drawn, palette } = open(['macd']);
    layer.setHistory(candles, false);
    const values = () => drawn.map((series) => series.getData().map(({ value }) => value));
    const before = values();
    palette.theme = 'claro';
    layer.repaint();
    const [histogram, ...lines] = drawn;
    expect(histogram!.getData().every(({ color }) => color?.startsWith('claro-'))).toBe(true);
    expect(lines.map(({ options }) => options.color)).toEqual(['claro-chart-1-', 'claro-chart-6-']);
    expect(values()).toEqual(before);
  });
});

describe('panel de un indicador', () => {
  /** Las cajas del eje: el color del borde y el texto de cada una. */
  function labels(id: IndicatorId) {
    const { layer, drawn } = open([id]);
    layer.setHistory(candles, false);
    return drawn
      .flatMap(({ primitives }) => primitives)
      .flatMap((primitive) => drawOn({ width: 60, height: 100 }, primitive.priceAxisPaneViews?.()))
      .flatMap((item) => (item.shape === 'rect' && item.size[0] === 3 ? [item.color] : []));
  }

  it('en el eje, una caja por línea; el histograma no lleva', () => {
    expect(labels('ema')).toEqual([]);
    expect(labels('rsi')).toEqual(['oscuro-chart-1-']);
    expect(labels('macd')).toEqual(['oscuro-chart-1-', 'oscuro-chart-6-']);
    expect(labels('adx')).toEqual(['oscuro-chart-1-', 'oscuro-up-', 'oscuro-down-']);
    expect(labels('volume')).toEqual([
      candles.at(-1)!.close >= candles.at(-1)!.open ? 'oscuro-up-' : 'oscuro-down-',
    ]);
  });

  it('RSI, MACD y Squeeze no llevan números en el eje; ADX y Volumen, sí', () => {
    const quiet = ids.filter((id) => {
      const [series] = open([id]).drawn;
      const marks = series!.options.priceFormat.tickmarksFormatter?.([1, 2]);
      if (marks) expect(marks).toEqual(['', '']);
      return marks;
    });
    expect(quiet).toEqual(['rsi', 'macd', 'squeeze']);
  });

  it('la escala deja lugar a la leyenda, y en el RSI siempre se ven 30 y 70', () => {
    const scale = (ids: IndicatorId[], minValue: number, maxValue: number, isDesktop = true) => {
      const { options } = open(ids, 0, false, isDesktop).drawn.at(-1)!;
      return options.autoscaleInfoProvider(() => ({ priceRange: { minValue, maxValue } }));
    };
    const margins = { above: 26.4, below: 8 };
    expect(scale(['rsi'], 45, 55)).toEqual({ priceRange: { minValue: 30, maxValue: 70 }, margins });
    expect(scale(['rsi'], 20, 90)).toEqual({ priceRange: { minValue: 20, maxValue: 90 }, margins });
    expect(scale(['macd'], 5, 9)).toEqual({ priceRange: { minValue: 5, maxValue: 9 }, margins });
    // El volumen se apoya en el divisor o, en el último de los tres paneles, en el borde.
    expect(scale(['volume'], 0, 9)?.margins).toEqual({ ...margins, below: 4 });
    expect(scale(['rsi', 'volume'], 0, 9)?.margins).toEqual({ ...margins, below: 0 });
    // En celular el nombre se toca, y baja más.
    expect(scale(['macd'], 5, 9, false)?.margins).toEqual({ ...margins, above: 40 });
    // Sobre el precio no cambia nada.
    expect(scale(['ema'], 45, 55)).toEqual({ priceRange: { minValue: 45, maxValue: 55 } });
  });
});

describe('indicador oculto', () => {
  it.each(ids)('%s no pinta nada, ni marcas ni números en el eje, y sigue calculando', (id) => {
    const { layer, drawn, readings } = open([id], 0, true);
    layer.setHistory(candles, false);
    for (const { options, primitives } of drawn) {
      expect(options.visible).toBe(false);
      expect(primitives).toEqual([]);
      expect(options.priceFormat.tickmarksFormatter?.([0.2, 0.4])).toEqual(['', '']);
    }
    expect(readings.getState()[`${id}-1`]?.point).toEqual(calculate(id, {}, candles).at(-1));
  });

  it('a la vista, sí', () => {
    expect(open(['ema', 'rsi']).drawn.map(({ options }) => options.visible)).toEqual([true, true]);
  });
});

it('con su panel ampliado, el tercero queda justo después del precio', () => {
  const { chart, drawn } = fakeChart(0, 1);
  const [, , macd] = placeIndicators(
    [
      { id: 'rsi', params: { period: 14 }, color: 1 },
      { id: 'volume', params: {}, color: 2 },
      { id: 'macd', params: { fast: 12, slow: 26, signal: 9 }, color: 3 },
    ],
    true,
  );
  expect(macd!.pane).toBe(3);
  createIndicatorLayer({
    chart,
    indicators: [macd!],
    symbol: 'BTCUSD',
    readings: createReadings(),
    getColors: () => ({}) as ChartColors,
    isDesktop: true,
  });
  expect(drawn.map(({ pane }) => pane)).toEqual([1, 1, 1]);
});

it('al quitarla no queda nada: ni líneas, ni valores, ni quien escuche el cursor', () => {
  const { layer, drawn, readings, point } = open(['ema', 'macd']);
  layer.setHistory(candles, false);
  layer.remove();
  expect(drawn).toEqual([]);
  point(50);
  expect(readings.getState()).toEqual({});
});
