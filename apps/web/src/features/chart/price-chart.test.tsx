import { CANDLES_MAX_LIMIT, type Candle } from '@coin/shared';
import type { ISeriesPrimitive } from 'lightweight-charts';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoreApi } from 'zustand';
import type { CandlesRequest } from '../../lib/api/coin-api.js';
import { candleBuffer } from '../../lib/ws/market-feed.js';
import { useChartStore, type ChartIndicator, type ChartType } from '../../stores/chart-store.js';
import { useMarketStore } from '../../stores/market-store.js';
import { useThemeStore } from '../../stores/theme-store.js';
import { useUiStore } from '../../stores/ui-store.js';
import { mount } from '../../testing/fake-dom.js';
import { drawOn } from './fake-canvas.js';
import { RECONNECT_JITTER_MS } from './load-history.js';
import { PriceChart } from './price-chart.js';

// La librería necesita un canvas. Aquí se anota lo que la gráfica le pide; el dibujo lo prueba el E2E.
const { library, screen, getCandles } = vi.hoisted(() => ({
  library: {
    /** Opciones con las que se crea y las que se aplican después, a la gráfica y a su serie. */
    created: [] as object[],
    chart: [] as object[],
    series: [] as object[],
    primitives: [] as ISeriesPrimitive[],
    /** Las series, en el orden en que quedan pintadas, y cuántas velas tiene cada una. */
    drawn: [] as { type: string; pane: number | undefined; candles: number }[],
    /** El alto que se le dio a cada panel, y si se queda aunque no tenga series. */
    weights: [] as number[],
    kept: [] as boolean[],
    width: 0,
    sizeListeners: [] as (() => void)[],
    scrollToPosition: vi.fn(),
  },
  screen: { desktop: false },
  getCandles: vi.fn<(request: CandlesRequest) => Promise<unknown>>(),
}));

vi.mock('lightweight-charts', () => ({
  AreaSeries: 'area',
  CandlestickSeries: 'candles',
  HistogramSeries: 'bars',
  LineSeries: 'line',
  createChart: (_container: unknown, options: object) => {
    library.created.push(options);
    return {
      options: () => options,
      applyOptions: (changes: object) => library.chart.push(changes),
      addSeries: (type: string, seriesOptions: object, pane?: number) => {
        library.series.push(seriesOptions);
        const drawn = { type, pane, candles: 0 };
        library.drawn.push(drawn);
        return {
          drawn,
          setData: ({ length }: unknown[]) => (drawn.candles = length),
          update: () => undefined,
          applyOptions: (changes: object) => library.series.push(changes),
          attachPrimitive: (primitive: ISeriesPrimitive) => library.primitives.push(primitive),
          priceToCoordinate: () => 50,
          priceFormatter: () => ({ format: String }),
          priceScale: () => ({
            applyOptions: () => undefined,
            options: () => ({ scaleMargins: { top: 0.2, bottom: 0.1 } }),
          }),
        };
      },
      removeSeries: ({ drawn }: { drawn: (typeof library.drawn)[number] }) =>
        library.drawn.splice(library.drawn.indexOf(drawn), 1),
      panes: () =>
        [0, 1].map((pane) => ({
          setPreserveEmptyPane: (keep: boolean) => (library.kept[pane] = keep),
          setStretchFactor: (weight: number) => (library.weights[pane] = weight),
        })),
      paneSize: () => ({ width: library.width, height: 200 }),
      subscribeCrosshairMove: () => undefined,
      unsubscribeCrosshairMove: () => undefined,
      timeScale: () => ({
        height: () => 28,
        timeToIndex: () => 0,
        scrollToRealTime: () => undefined,
        scrollToPosition: library.scrollToPosition,
        width: () => library.width,
        subscribeSizeChange: (listener: () => void) => library.sizeListeners.push(listener),
        unsubscribeSizeChange: (listener: () => void) => {
          library.sizeListeners = library.sizeListeners.filter((other) => other !== listener);
        },
      }),
      remove: () => undefined,
    };
  },
}));
vi.mock('../../lib/api/index.js', () => ({ api: { getCandles } }));
vi.mock('../../lib/use-media-query.js', () => ({
  DESKTOP_QUERY: '',
  useMediaQuery: () => screen.desktop,
}));

const MINUTE = 60_000;

function candle(minute: number): Candle {
  const price = { open: 100, high: 110, low: 90, close: 105 };
  return { symbol: 'BTCUSD', interval: '1m', openTime: minute * MINUTE, ...price, volume: 1 };
}

/** El próximo pedido de historial responde con las velas de esos minutos. */
function respondWith(...minutes: number[]): void {
  getCandles.mockResolvedValueOnce({
    ok: true,
    status: 200,
    data: { symbol: 'BTCUSD', interval: '1m', candles: minutes.map(candle) },
  });
}

/** Lo que se le ha pedido al servidor: desde qué minuto (`undefined`, todo) y hasta cuántas velas. */
const requests = () =>
  getCandles.mock.calls.map(([{ from, limit }]) => ({
    from: from === undefined ? undefined : from / MINUTE,
    limit,
  }));

function reset<T>(store: Pick<StoreApi<T>, 'setState' | 'getInitialState'>): void {
  store.setState(store.getInitialState(), true);
}

const everything = { from: undefined, limit: CANDLES_MAX_LIMIT };

const setConnection = (connection: 'live' | 'reconnecting') =>
  act(async () => useMarketStore.getState().setConnection(connection));

const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));

let page: Awaited<ReturnType<typeof mount>>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const nothing = { created: [], chart: [], series: [], primitives: [], sizeListeners: [] };
  Object.assign(library, nothing, { drawn: [], weights: [], kept: [], width: 360 });
  screen.desktop = false;
  library.scrollToPosition.mockReset();
  getCandles.mockReset().mockResolvedValue({ ok: false, failure: { kind: 'network' } });
  reset(useChartStore);
  reset(useMarketStore);
  reset(useThemeStore);
  reset(useUiStore);
  candleBuffer.reset('1m');
  // Cada variable vale su nombre con el tema: `--up` en claro es `light--up`.
  vi.stubGlobal('getComputedStyle', () => ({
    fontFamily: 'sistema',
    fontSize: '11px',
    getPropertyValue: (name: string) => ` ${useThemeStore.getState().theme}${name}`,
  }));
});

afterEach(async () => {
  await page.unmount();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('PriceChart: al crearse', () => {
  it('usa la letra de la hoja de estilos y muestra el logo de TradingView', async () => {
    page = await mount(<PriceChart />);
    expect(library.created).toMatchObject([
      { layout: { fontFamily: 'sistema', fontSize: 11, attributionLogo: true } },
    ]);
  });

  /** La gráfica toma ese ancho, y la librería avisa. */
  const resizeTo = (width: number) =>
    act(async () => {
      library.width = width;
      for (const listener of library.sizeListeners) listener();
    });

  it('si estaba oculta, recupera el margen derecho la primera vez que se ve', async () => {
    library.width = 0;
    page = await mount(<PriceChart />);
    expect(library.scrollToPosition).not.toHaveBeenCalled();
    await resizeTo(360);
    expect(library.scrollToPosition.mock.calls).toEqual([[6, false]]);
    // Después ya no: movería la vista de quien está mirando el pasado.
    await resizeTo(700);
    expect(library.scrollToPosition).toHaveBeenCalledTimes(1);
  });

  it('si estaba a la vista, cambiar de tamaño no mueve la vista', async () => {
    page = await mount(<PriceChart />);
    await resizeTo(700);
    expect(library.scrollToPosition).not.toHaveBeenCalled();
  });
});

describe('PriceChart: último precio', () => {
  /** La etiqueta del eje, como la pinta la gráfica en este momento. */
  function label() {
    const [box, price] = library.primitives.flatMap((primitive) =>
      drawOn({ width: 60, height: 100 }, primitive.priceAxisPaneViews?.()),
    );
    return {
      fondo: box?.color,
      letra: price?.color,
      texto: price && 'text' in price && price.text,
    };
  }

  it('es el cierre de la vela más reciente, con los colores del tema', async () => {
    respondWith(1, 2);
    page = await mount(<PriceChart />);
    expect(label()).toEqual({ fondo: 'dark--up', letra: 'dark--surface', texto: '105' });

    candleBuffer.push({ ...candle(3), close: 95 });
    expect(label()).toEqual({ fondo: 'dark--down', letra: 'dark--surface', texto: '95' });

    await act(async () => useThemeStore.setState({ theme: 'light' }));
    expect(label()).toEqual({ fondo: 'light--down', letra: 'light--surface', texto: '95' });
  });

  for (const chartType of ['candles', 'line', 'area'] as const) {
    it(`la librería no dibuja el suyo (${chartType})`, async () => {
      useChartStore.setState({ chartType });
      page = await mount(<PriceChart />);
      expect(library.series[0]).toMatchObject({ lastValueVisible: false, priceLineVisible: false });
    });
  }
});

describe('PriceChart: cambio de tema', () => {
  const up = { upColor: 'light--up', borderUpColor: 'light--up', wickUpColor: 'light--up' };
  const down = {
    downColor: 'light--down',
    borderDownColor: 'light--down',
    wickDownColor: 'light--down',
  };
  const cases: Record<ChartType, object> = {
    candles: { ...up, ...down },
    line: { color: 'light--accent' },
    area: {
      lineColor: 'light--accent',
      topColor: 'light--accent55',
      bottomColor: 'light--accent00',
    },
  };

  for (const [chartType, colors] of Object.entries(cases)) {
    it(`repinta la misma gráfica (${chartType}): ni la crea otra vez ni pide velas`, async () => {
      useChartStore.setState({ chartType: chartType as ChartType });
      page = await mount(<PriceChart />);
      await act(async () => useThemeStore.setState({ theme: 'light' }));

      expect(library.created).toHaveLength(1);
      expect(getCandles).toHaveBeenCalledTimes(1);
      expect(library.series.at(-1)).toEqual(colors);
      const cursor = { color: 'light--muted', labelBackgroundColor: 'light--raised' };
      // Justo estas opciones: repetir aquí `rightOffset` mandaría la vista a la última vela.
      expect(library.chart.at(-1)).toEqual({
        layout: { textColor: 'light--muted', panes: { separatorColor: 'light--line' } },
        grid: { horzLines: { color: 'light--line99' } },
        crosshair: { vertLine: cursor, horzLine: cursor },
        rightPriceScale: { borderColor: 'light--line' },
        timeScale: { borderColor: 'light--line' },
      });
    });
  }

  it('desmontada, ya no escucha el tema', async () => {
    page = await mount(<PriceChart />);
    await page.unmount();
    const painted = library.chart.length;
    useThemeStore.setState({ theme: 'light' });
    expect(library.chart).toHaveLength(painted);
  });
});

describe('PriceChart: indicadores', () => {
  const ema: ChartIndicator = { id: 'ema', params: { period: 3 }, color: 2 };
  const volume: ChartIndicator = { id: 'volume', params: {}, color: 4 };
  const ema1 = () => page.byTestId('indicator-ema-1')?.attributes.get('data-state');
  const value = () => page.byTestId('indicator-value-ema-1-value')?.attributes.get('data-value');

  /** Tipo y panel de cada serie. */
  const drawn = () => library.drawn.map(({ type, pane }) => [type, pane]);

  beforeEach(() => useChartStore.setState({ indicators: [ema, volume], paneWeights: [2, 1.5] }));

  it('van encima de las velas, también después de cambiar el tipo', async () => {
    page = await mount(<PriceChart />);
    expect(drawn()).toEqual([
      ['candles', undefined],
      ['line', 0],
    ]);
    await act(async () => useChartStore.getState().setChartType('area'));
    expect(drawn()).toEqual([
      ['area', undefined],
      ['line', 0],
    ]);
  });

  it('en escritorio salen también los que tienen panel, con los altos guardados', async () => {
    screen.desktop = true;
    page = await mount(<PriceChart />);
    expect(drawn().slice(1)).toEqual([
      ['line', 0],
      ['bars', 1],
    ]);
    expect(library.weights).toEqual([2, 1.5]);
    expect(page.testIds()).toContain('pane-divider-1');
  });

  it('el divisor es el propio, y el panel del precio se queda al cambiar de símbolo', async () => {
    page = await mount(<PriceChart />);
    expect(library.created).toMatchObject([{ layout: { panes: { enableResize: false } } }]);
    expect(library.kept).toEqual([true]);
  });

  it('la leyenda no tapa el eje de precios, y las velas le dejan su lugar', async () => {
    page = await mount(<PriceChart />);
    const legend = page.byTestId('indicator-ema-1')!.parentNode!;
    expect(legend.style).toEqual({ maxWidth: '360px' });
    library.width = 700;
    await act(async () => library.sizeListeners.forEach((listener) => listener()));
    expect(legend.style).toEqual({ maxWidth: '700px' });

    // 52 px de la leyenda y 7,5 del número del máximo, menos el 20 % que ya queda libre.
    Object.assign(legend, { offsetHeight: 52 });
    const [, extremes] = library.primitives;
    const { margins } = extremes!.autoscaleInfo!(0 as never, 9 as never)!;
    expect(margins?.above).toBe(19.5);
  });

  it('en celular no hay paneles ni divisores', async () => {
    page = await mount(<PriceChart />);
    const testIds = page.testIds().filter((testId) => /^(pane|indicator)-/.test(testId));
    expect(testIds).toEqual(['indicator-ema-1', 'indicator-value-ema-1-value']);
  });

  it('esperan el historial: con las velas en vivo solas, el valor sería otro', async () => {
    getCandles.mockReturnValueOnce(new Promise(() => undefined));
    for (const minute of [7, 8, 9, 10]) candleBuffer.push(candle(minute));
    page = await mount(<PriceChart />);
    expect([ema1(), value()]).toEqual(['insufficient', undefined]);
  });

  it('se calculan con el historial y siguen con cada precio', async () => {
    respondWith(1, 2, 3, 4);
    page = await mount(<PriceChart />);
    expect([ema1(), value()]).toEqual(['ready', '105']);
    await act(async () => candleBuffer.push({ ...candle(5), close: 115 }));
    expect(value()).toBe('110');
    await act(async () => candleBuffer.push({ ...candle(5), symbol: 'ETHUSD', close: 500 }));
    expect(value()).toBe('110');
  });

  it('con otro símbolo empiezan de cero', async () => {
    respondWith(1, 2, 3, 4);
    page = await mount(<PriceChart />);
    await act(async () => useUiStore.setState({ symbol: 'ETHUSD' }));
    expect([ema1(), value()]).toEqual(['insufficient', undefined]);
    expect(drawn()).toEqual([
      ['candles', undefined],
      ['line', 0],
    ]);
  });

  it('si el servidor dio todas las que puede, hay más viejas: el inicio queda vacío', async () => {
    const drawnWith = async (count: number) => {
      respondWith(...Array.from({ length: count }, (_, i) => i + 1));
      page = await mount(<PriceChart />);
      const [, line] = library.drawn;
      await page.unmount();
      library.drawn = [];
      candleBuffer.reset('1m');
      return line!.candles;
    };
    // Una EMA de 3 empieza en la tercera vela.
    expect(await drawnWith(CANDLES_MAX_LIMIT - 1)).toBe(CANDLES_MAX_LIMIT - 3);
    expect(await drawnWith(CANDLES_MAX_LIMIT)).toBeLessThan(CANDLES_MAX_LIMIT - 5);
  });

  it('cambian de color con el tema', async () => {
    page = await mount(<PriceChart />);
    expect(library.series).toContainEqual({ color: 'dark--chart-2' });
    await act(async () => useThemeStore.setState({ theme: 'light' }));
    expect(library.series).toContainEqual({ color: 'light--chart-2' });
  });
});

describe('PriceChart: historial', () => {
  /** Abre la gráfica con las velas de esos minutos y conexión en vivo. */
  async function openWith(...minutes: number[]): Promise<void> {
    respondWith(...minutes);
    page = await mount(<PriceChart />);
    await setConnection('live');
  }

  async function reconnect(): Promise<void> {
    await setConnection('reconnecting');
    await setConnection('live');
  }

  it('al abrir pide todas las velas que da el servidor', async () => {
    await openWith(1, 2, 3);
    expect(requests()).toEqual([everything]);
    expect(page.byTestId('chart')?.attributes.get('data-state')).toBe('ready');
  });

  it('al reconectar pide solo desde la última vela, que pudo quedar a medias', async () => {
    await openWith(1, 2, 3);
    await reconnect();
    respondWith(3, 4, 5);
    await wait(RECONNECT_JITTER_MS);
    expect(requests()).toEqual([everything, { ...everything, from: 3 }]);
    expect(candleBuffer.get('BTCUSD').map(({ openTime }) => openTime / MINUTE)).toEqual([
      1, 2, 3, 4, 5,
    ]);

    // Ya está completo: la siguiente vez vuelve a pedir solo el final.
    await reconnect();
    await wait(RECONNECT_JITTER_MS);
    expect(requests().at(-1)).toEqual({ ...everything, from: 5 });
  });

  it('si había un hueco, al reconectar pide desde antes del hueco', async () => {
    await openWith(1, 2, 5, 6);
    await reconnect();
    await wait(RECONNECT_JITTER_MS);
    expect(requests().at(-1)).toEqual({ ...everything, from: 2 });
  });

  it('si el historial nunca llegó, al reconectar lo pide entero', async () => {
    page = await mount(<PriceChart />);
    await setConnection('live');
    candleBuffer.push(candle(7));
    await reconnect();
    await wait(RECONNECT_JITTER_MS);
    expect(requests()).toEqual([everything, everything]);
  });

  it('otra caída antes de la respuesta lo pide entero', async () => {
    await openWith(1, 2, 3);
    await reconnect();
    // La vela 3 quedó a medias, pero ya llegó la 4: pedir solo desde la última la dejaría así.
    candleBuffer.push(candle(4));
    await reconnect();
    await wait(RECONNECT_JITTER_MS);
    expect(requests()).toEqual([everything, everything]);
  });

  it('cambiar el tipo no pide velas, salvo que falte la respuesta de una reconexión', async () => {
    await openWith(1, 2, 3);
    await act(async () => useChartStore.getState().setChartType('line'));
    expect(requests()).toEqual([everything]);

    await reconnect();
    await act(async () => useChartStore.getState().setChartType('area'));
    expect(requests()).toEqual([everything, everything]);
  });
});
