import { CANDLES_MAX_LIMIT, type Candle } from '@coin/shared';
import type { AutoscaleInfoProvider, ISeriesPrimitive } from 'lightweight-charts';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoreApi } from 'zustand';
import type { CandlesRequest } from '../../lib/api/coin-api.js';
import { candleBuffer } from '../../lib/ws/market-feed.js';
import {
  PRICE_PANE,
  useChartStore,
  type ChartIndicator,
  type ChartType,
  type SoloPane,
} from '../../stores/chart-store.js';
import { useMarketStore } from '../../stores/market-store.js';
import { useThemeStore } from '../../stores/theme-store.js';
import { useUiStore } from '../../stores/ui-store.js';
import { mountWithDialogs } from '../../components/ui/fake-dialog.js';
import { mount } from '../../testing/fake-dom.js';
import { drawOn } from './fake-canvas.js';
import { stubSize } from './fake-size.js';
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
    drawn: [] as {
      type: string;
      pane: number | undefined;
      candles: number;
      options: { visible: boolean; autoscaleInfoProvider?: AutoscaleInfoProvider };
    }[],
    /** El alto que se le dio a cada panel, y si se queda aunque no tenga series. */
    weights: [] as number[],
    kept: [] as boolean[],
    width: 0,
    /** Donde la librería escucha el ratón. */
    element: Object.assign(new EventTarget(), {
      getBoundingClientRect: () => ({ left: 0, top: 0 }),
    }),
    sizeListeners: [] as (() => void)[],
    scrollToPosition: vi.fn(),
  },
  screen: { desktop: false },
  getCandles: vi.fn<(request: CandlesRequest) => Promise<unknown>>(),
}));

vi.mock('lightweight-charts', () => ({
  AreaSeries: 'area',
  CandlestickSeries: 'candles',
  CrosshairMode: { Normal: 'libre', Magnet: 'pegada' },
  HistogramSeries: 'bars',
  LineSeries: 'line',
  createChart: (_container: unknown, options: object) => {
    library.created.push(options);
    return {
      options: () => options,
      applyOptions: (changes: object) => library.chart.push(changes),
      chartElement: () => library.element,
      addSeries: (type: string, seriesOptions: object, pane?: number) => {
        library.series.push(seriesOptions);
        const drawn = { type, pane, candles: 0, options: { visible: true, ...seriesOptions } };
        library.drawn.push(drawn);
        return {
          drawn,
          options: () => drawn.options,
          setData: ({ length }: unknown[]) => (drawn.candles = length),
          update: () => undefined,
          applyOptions: (changes: object) => {
            library.series.push(changes);
            Object.assign(drawn.options, changes);
          },
          attachPrimitive: (primitive: ISeriesPrimitive) => library.primitives.push(primitive),
          priceToCoordinate: () => 50,
          coordinateToPrice: () => 100,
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
        coordinateToLogical: () => 0,
        logicalToCoordinate: () => 0,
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
let resize: ReturnType<typeof stubSize>;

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
  resize = stubSize({ clientHeight: 500, offsetHeight: 52 });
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

describe('PriceChart: objetos', () => {
  const isOpen = () => page.testIds().includes('objects-tree');
  const openObjects = () => act(async () => useChartStore.getState().setObjectsOpen(true));

  it('en celular ocupan el lugar de la gráfica, que sigue siendo la misma', async () => {
    page = await mount(<PriceChart />);
    expect(isOpen()).toBe(false);
    /** Una clase de lo que contiene la gráfica: oculta, no se ve ni recibe el foco. */
    const isHidden = () =>
      page.byTestId('chart')!.parentNode!.attributes.get('class')!.includes('invisible');
    await openObjects();
    expect([isOpen(), isHidden()]).toEqual([true, true]);
    await act(async () => useChartStore.getState().setObjectsOpen(false));
    expect([isOpen(), isHidden()]).toEqual([false, false]);
    expect(library.created).toHaveLength(1);
  });

  it('se cierran al elegir otro símbolo, o al pasar a las posiciones', async () => {
    page = await mount(<PriceChart />);
    const { selectSymbol, setTab } = useUiStore.getState();
    for (const choose of [() => setTab('positions'), () => selectSymbol('ETHUSD')]) {
      // A la vez, como el botón de la barra: desde las posiciones también se abren.
      await act(async () => {
        setTab('trade');
        useChartStore.getState().setObjectsOpen(true);
      });
      expect(isOpen()).toBe(true);
      await act(async () => choose());
      expect(isOpen()).toBe(false);
    }
  });

  it('con la gráfica ampliada caben en cualquier pestaña, hasta que se reduce', async () => {
    page = await mount(<PriceChart />);
    const { setTab, toggleChart } = useUiStore.getState();
    await act(async () => {
      setTab('positions');
      toggleChart();
    });
    await openObjects();
    expect(isOpen()).toBe(true);
    await act(async () => toggleChart());
    expect(isOpen()).toBe(false);
  });

  it('en escritorio no salen aquí: van en la columna derecha', async () => {
    screen.desktop = true;
    page = await mount(<PriceChart />);
    await openObjects();
    expect(isOpen()).toBe(false);
  });
});

describe('PriceChart: dibujos', () => {
  const state = () => useChartStore.getState();
  const line = { tool: 'horizontal', points: [{ time: MINUTE, price: 100 }] } as const;

  /** Abre la gráfica con dos velas. `press` manda una tecla y dice si nadie la canceló. */
  async function open({ desktop = true } = {}) {
    screen.desktop = desktop;
    respondWith(1, 2);
    const opened = await mountWithDialogs(<PriceChart />);
    page = opened;
    return {
      press: (key: string, details = {}) =>
        opened.send('keydown', opened.byTestId('chart')!, { key, ...details }),
      pressEnterOn: (testId: string) =>
        opened.send('click', opened.byTestId(testId)!, { detail: 0 }),
    };
  }

  const clickOnChart = () =>
    act(async () => {
      const target = { tagName: 'CANVAS', setPointerCapture: () => undefined };
      for (const type of ['pointerdown', 'pointerup']) {
        const pointer = { button: 0, isPrimary: true, pointerType: 'mouse' };
        const event = Object.assign(new Event(type), pointer, { clientX: 9, clientY: 9 });
        library.element.dispatchEvent(Object.defineProperty(event, 'target', { value: target }));
      }
    });

  /** Si la cruz se pega al cierre de la vela. */
  const crosshair = () =>
    library.chart
      .flatMap((changes) => ('crosshair' in changes ? [Object(changes.crosshair).mode] : []))
      .findLast((mode) => mode !== undefined);
  const attribute = (name: string) => page.byTestId('chart')!.attributes.get(name);

  /** La gráfica y la barra, en el orden en que están en la página. */
  const order = () => page.testIds().filter((id) => id === 'chart' || id === 'drawings-toolbar');
  const toggleChart = () => act(async () => useUiStore.getState().toggleChart());

  it('en escritorio la barra va antes de la gráfica, que dice cuántos dibujos hay', async () => {
    await open();
    expect(order()).toEqual(['drawings-toolbar', 'chart']);
    expect(attribute('data-drawings')).toBe('0');
    await act(async () => state().addDrawing('BTCUSD', line));
    expect(attribute('data-drawings')).toBe('1');
    await act(async () => useUiStore.setState({ symbol: 'ETHUSD' }));
    expect(attribute('data-drawings')).toBe('0');
  });

  it('en celular sale debajo de la gráfica ampliada, y al reducirla se va con la herramienta', async () => {
    await open({ desktop: false });
    expect(order()).toEqual(['chart']);
    await act(async () => state().addDrawing('BTCUSD', line));
    await toggleChart();
    expect(order()).toEqual(['chart', 'drawings-toolbar']);
    // Se pudo elegir antes de ampliarla, para borrarlo con la papelera.
    expect(state().selectedDrawing).toBe(1);
    await act(async () => state().setDrawingTool('trend'));
    await toggleChart();
    expect(order()).toEqual(['chart']);
    expect(state().drawingTool).toBeNull();
  });

  it('se dibuja con el ratón, también después de cambiar el tipo. Al cerrarse, ya no', async () => {
    await open();
    await act(async () => state().setChartType('line'));
    await act(async () => state().setDrawingTool('horizontal'));
    await clickOnChart();
    const drawn = [{ tool: 'horizontal', points: [{ time: 2 * MINUTE, price: 100 }] }];
    expect(state().drawings.BTCUSD).toMatchObject(drawn);
    await page.unmount();
    state().setDrawingTool('horizontal');
    await clickOnChart();
    expect(state().drawings.BTCUSD).toMatchObject(drawn);
  });

  it('se dibuja con el teclado, desde la barra', async () => {
    const { pressEnterOn } = await open();
    await pressEnterOn('drawing-tool-trend');
    expect(state().drawings.BTCUSD).toMatchObject([{ tool: 'trend' }]);
    expect(state().drawingTool).toBeNull();
  });

  it('con Enter hundido sale uno solo', async () => {
    const { press } = await open();
    expect(await press('Enter')).toBe(true);
    expect(await press('Enter', { repeat: true })).toBe(false);
    expect(await press('ArrowDown', { repeat: true })).toBe(true);
  });

  it('Esc suelta la herramienta', async () => {
    const { press } = await open();
    await act(async () => state().setDrawingTool('trend'));
    await press('a');
    expect(state().drawingTool).toBe('trend');
    await press('Escape');
    expect(state().drawingTool).toBeNull();
  });

  it.each(['Delete', 'Backspace'])('%s borra solo el elegido', async (key) => {
    const { press } = await open();
    await act(async () => {
      state().addDrawing('BTCUSD', line);
      state().addDrawing('BTCUSD', line);
      state().selectDrawing(1);
    });
    // Siempre cancelada: en algunos navegadores, Retroceso vuelve a la página anterior.
    expect([await press(key), await press(key)]).toEqual([false, false]);
    expect(state().drawings.BTCUSD).toMatchObject([{ id: 2 }]);
  });

  it('con una herramienta, la cruz va donde está el cursor, y no en el cierre', async () => {
    await open();
    const isCross = () => attribute('class')!.includes('cursor-crosshair');
    expect([crosshair(), isCross()]).toEqual(['pegada', false]);
    await act(async () => state().setDrawingTool('trend'));
    expect([crosshair(), isCross()]).toEqual(['libre', true]);
    await act(async () => state().setDrawingTool(null));
    expect([crosshair(), isCross()]).toEqual(['pegada', false]);
  });

  it('la herramienta sigue en otra temporalidad, y se suelta en otro símbolo o sin la barra', async () => {
    await open();
    const choose = () => act(async () => state().setDrawingTool('trend'));
    await choose();
    await act(async () => state().setInterval('5m'));
    expect(state().drawingTool).toBe('trend');
    await act(async () => useUiStore.setState({ symbol: 'ETHUSD' }));
    expect([state().drawingTool, crosshair()]).toEqual([null, 'pegada']);
    await choose();
    screen.desktop = false;
    await page.render(<PriceChart />);
    expect([state().drawingTool, crosshair()]).toEqual([null, 'pegada']);
  });

  it('los números del máximo y el mínimo quedan encima de los dibujos', async () => {
    await open();
    const drawings = library.primitives.findIndex(({ hitTest }) => hitTest);
    const extremes = library.primitives.findIndex(({ autoscaleInfo }) => autoscaleInfo);
    expect(drawings).toBeGreaterThan(-1);
    expect(extremes).toBeGreaterThan(drawings);
  });
});

describe('PriceChart: indicadores', () => {
  const ema: ChartIndicator = { id: 'ema', params: { period: 3 }, color: 2 };
  const volume: ChartIndicator = { id: 'volume', params: {}, color: 4 };
  const ema1 = () => page.byTestId('indicator-ema-1')?.attributes.get('data-state');
  const value = () => page.byTestId('indicator-value-ema-1-value')?.attributes.get('data-value');

  /** Tipo y panel de cada serie que se ve. */
  const drawn = () =>
    library.drawn.filter(({ options }) => options.visible).map(({ type, pane }) => [type, pane]);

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

  it('lo que va encima no tapa el eje de precios', async () => {
    page = await mount(<PriceChart />);
    const pane = page.byTestId('indicators-legend')!.parentNode!.parentNode!;
    expect(pane.style.width).toBe('360px');
    library.width = 700;
    await act(async () => library.sizeListeners.forEach((listener) => listener()));
    expect(pane.style.width).toBe('700px');
  });

  it('las velas le dejan su lugar a la leyenda mientras esté', async () => {
    page = await mount(<PriceChart />);
    const extremes = library.primitives.find(({ autoscaleInfo }) => autoscaleInfo);
    const above = () => extremes!.autoscaleInfo!(0 as never, 9 as never)!.margins?.above;
    // 52 px de la leyenda y 7,5 del número del máximo, menos el 20 % que ya queda libre.
    expect(above()).toBe(19.5);
    await resize({ clientHeight: 500, offsetHeight: 42 });
    expect(above()).toBe(9.5);
    // Con esto la librería calcula otra vez la escala, sin esperar un precio.
    expect(library.series.at(-1)).toEqual({});
    await act(async () => useChartStore.getState().removeIndicator(ema.color));
    expect(above()).toBe(0);
  });

  it('al cerrarse, ya nadie mide la leyenda ni los paneles', async () => {
    page = await mount(<PriceChart />);
    expect(await resize({ clientHeight: 400, offsetHeight: 52 })).toBe(2);
    await page.unmount();
    expect(await resize({ clientHeight: 300, offsetHeight: 52 })).toBe(0);
  });

  it('uno oculto no se pinta, y sigue en la leyenda con su valor', async () => {
    respondWith(1, 2, 3, 4);
    page = await mount(<PriceChart />);
    await act(async () => useChartStore.getState().changeIndicator(ema.color, { hidden: true }));
    expect(drawn()).toEqual([['candles', undefined]]);
    expect([ema1(), value()]).toEqual(['ready', '105']);
  });

  it('al ampliar un panel queda solo el suyo, también después de cambiar el tipo', async () => {
    screen.desktop = true;
    page = await mount(<PriceChart />);
    const show = (pane: SoloPane | null) =>
      act(async () => useChartStore.getState().setSoloPane(pane));
    const all = [
      ['candles', undefined],
      ['line', 0],
      ['bars', 1],
    ];
    expect(drawn()).toEqual(all);

    await show(volume.color);
    expect(drawn()).toEqual([['bars', 1]]);
    // El del precio no se puede quitar: queda en el mínimo de la librería.
    expect(library.weights[0]! / library.weights[1]!).toBeLessThan(0.001);
    await act(async () => useChartStore.getState().setChartType('line'));
    expect(drawn()).toEqual([['bars', 1]]);
    await act(async () => useChartStore.getState().setChartType('candles'));

    await show(null);
    expect(drawn()).toEqual(all);
    expect(library.weights).toEqual([2, 1.5]);

    await show(PRICE_PANE);
    expect(drawn()).toEqual(all.slice(0, 2));
    expect(library.weights).toEqual([2, 1.5]);
  });

  it('en celular, los paneles salen con la gráfica ampliada y se van al reducirla', async () => {
    page = await mount(<PriceChart />);
    /** Las series, y lo que va encima de la gráfica. */
    const shown = () => [
      drawn().slice(1),
      page.testIds().filter((testId) => /^(pane-.*|indicator-[a-z]+-\d)$/.test(testId)),
    ];
    const onlyPrice = [[['line', 0]], ['indicator-ema-1']];
    expect(shown()).toEqual(onlyPrice);
    const toggle = () => act(async () => useUiStore.getState().toggleChart());
    await toggle();
    expect(shown()).toEqual([
      [
        ['line', 0],
        ['bars', 1],
      ],
      [
        'indicator-ema-1',
        'pane-maximize-0',
        'pane-divider-1',
        'indicator-volume-1',
        'pane-maximize-1',
      ],
    ]);
    expect(library.weights).toEqual([2, 1.5]);
    await toggle();
    expect(shown()).toEqual(onlyPrice);
    expect(library.created).toHaveLength(1);
  });

  it.each([
    [true, 26.4],
    [false, 40],
  ])('la leyenda de un panel tiene su lugar (en escritorio: %s)', async (desktop, room) => {
    screen.desktop = desktop;
    useUiStore.getState().toggleChart();
    page = await mount(<PriceChart />);
    const { autoscaleInfoProvider } = library.drawn.at(-1)!.options;
    const scale = autoscaleInfoProvider!(() => ({ priceRange: { minValue: 0, maxValue: 9 } }));
    expect(scale?.margins?.above).toBe(room);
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
