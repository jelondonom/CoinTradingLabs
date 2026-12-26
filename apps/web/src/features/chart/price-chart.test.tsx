import { CANDLES_MAX_LIMIT, type Candle } from '@coin/shared';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoreApi } from 'zustand';
import type { CandlesRequest } from '../../lib/api/coin-api.js';
import { candleBuffer } from '../../lib/ws/market-feed.js';
import { useChartStore, type ChartType } from '../../stores/chart-store.js';
import { useMarketStore } from '../../stores/market-store.js';
import { useThemeStore } from '../../stores/theme-store.js';
import { useUiStore } from '../../stores/ui-store.js';
import { mount } from '../../testing/fake-dom.js';
import { RECONNECT_JITTER_MS } from './load-history.js';
import { PriceChart } from './price-chart.js';

// La librería necesita un canvas. Aquí se anota lo que la gráfica le pide; el dibujo lo prueba el E2E.
const { library, getCandles } = vi.hoisted(() => ({
  library: { created: 0, chart: [] as object[], series: [] as object[] },
  getCandles: vi.fn<(request: CandlesRequest) => Promise<unknown>>(),
}));

vi.mock('lightweight-charts', () => ({
  AreaSeries: 'area',
  CandlestickSeries: 'candles',
  LineSeries: 'line',
  createChart: () => {
    library.created += 1;
    return {
      applyOptions: (options: object) => library.chart.push(options),
      addSeries: () => ({
        setData: () => undefined,
        update: () => undefined,
        applyOptions: (options: object) => library.series.push(options),
      }),
      removeSeries: () => undefined,
      timeScale: () => ({ scrollToRealTime: () => undefined }),
      remove: () => undefined,
    };
  },
}));
vi.mock('../../lib/api/index.js', () => ({ api: { getCandles } }));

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
  Object.assign(library, { created: 0, chart: [], series: [] });
  getCandles.mockReset().mockResolvedValue({ ok: false, failure: { kind: 'network' } });
  reset(useChartStore);
  reset(useMarketStore);
  reset(useThemeStore);
  reset(useUiStore);
  candleBuffer.reset('1m');
  // Cada variable vale su nombre con el tema: `--up` en claro es `light--up`.
  vi.stubGlobal('getComputedStyle', () => ({
    getPropertyValue: (name: string) => ` ${useThemeStore.getState().theme}${name}`,
  }));
});

afterEach(async () => {
  await page.unmount();
  vi.unstubAllGlobals();
  vi.useRealTimers();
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

      expect(library.created).toBe(1);
      expect(getCandles).toHaveBeenCalledTimes(1);
      expect(library.series.at(-1)).toEqual(colors);
      // Justo estas opciones: repetir aquí `rightOffset` mandaría la vista a la última vela.
      expect(library.chart.at(-1)).toEqual({
        layout: { textColor: 'light--muted' },
        grid: { vertLines: { color: 'light--line' }, horzLines: { color: 'light--line' } },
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
