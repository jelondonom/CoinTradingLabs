import { getInstrument, type Candle } from '@coin/shared';
import {
  AreaSeries,
  CandlestickSeries,
  LineSeries,
  createChart,
  type IChartApi,
} from 'lightweight-charts';
import { useEffect, useRef, useState } from 'react';
import { t } from '../../i18n/index.js';
import { api } from '../../lib/api/index.js';
import { formatPrice } from '../../lib/format.js';
import { candleBuffer, setChartSubscription } from '../../lib/ws/market-feed.js';
import { useChartStore } from '../../stores/chart-store.js';
import { useMarketStore } from '../../stores/market-store.js';
import { useThemeStore } from '../../stores/theme-store.js';
import { useUiStore } from '../../stores/ui-store.js';
import { toBar, toPoint } from './candle-data.js';
import { areaColors, candleColors, layoutColors, lineColors, readColors } from './chart-colors.js';
import { createHistoryLoader, isReconnect } from './load-history.js';
import { createExtremes, createLastPrice, type PriceSeries } from './price-marks.js';

/** Velas de margen entre la última y el eje. */
const RIGHT_OFFSET = 6;

/** Gráfica del símbolo activo. Los precios en vivo entran con `series.update()`, sin React. */
export function PriceChart() {
  const symbol = useUiStore((state) => state.symbol);
  const interval = useChartStore((state) => state.interval);
  const chartType = useChartStore((state) => state.chartType);
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const [hasHistory, setHasHistory] = useState(false);
  /** Símbolo y temporalidad con el historial completo en el buffer: cambiar el tipo no lo repide. */
  const loadedRef = useRef<string | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // La letra sale de la hoja de estilos: la del sistema, y crece con ella.
    const { fontFamily, fontSize } = getComputedStyle(container);
    const chart = createChart(container, {
      autoSize: true,
      localization: { locale: 'es-CO' },
      layout: {
        background: { color: 'transparent' },
        // Atribución a TradingView: la exige la licencia de Lightweight Charts. No quitar.
        attributionLogo: true,
        fontFamily,
        fontSize: parseFloat(fontSize),
      },
      // Con letra de 11 px, la separación por defecto entre las líneas de la rejilla queda corta.
      rightPriceScale: { tickMarkDensity: 3 },
      timeScale: { timeVisible: true, secondsVisible: false, rightOffset: RIGHT_OFFSET },
    });
    chartRef.current = chart;

    // Creada sin tamaño (en celular, con otra sección abierta), la librería pierde el margen
    // derecho. Se le devuelve cuando se ve por primera vez.
    const timeScale = chart.timeScale();
    const restoreMargin = () => {
      timeScale.unsubscribeSizeChange(restoreMargin);
      timeScale.scrollToPosition(RIGHT_OFFSET, false);
    };
    if (timeScale.width() === 0) timeScale.subscribeSizeChange(restoreMargin);

    return () => {
      chart.remove();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    const container = containerRef.current;
    if (!chart || !container) return;

    setChartSubscription(symbol, interval);
    const { pricePrecision } = getInstrument(symbol);
    const priceFormat = {
      type: 'custom' as const,
      minMove: 1 / 10 ** pricePrecision,
      // Mismo formato de precio que el resto de la interfaz.
      formatter: (price: number) => formatPrice(price, pricePrecision),
    };
    // El último precio lo dibuja `createLastPrice`.
    const seriesOptions = { priceFormat, lastValueVisible: false, priceLineVisible: false };
    const offset = new Date().getTimezoneOffset();
    const history = candleBuffer.get(symbol);
    let colors = readColors(container);
    const addMarks = (series: PriceSeries) => {
      const getLast = () => candleBuffer.get(symbol).at(-1);
      series.attachPrimitive(createLastPrice(chart, series, getLast, () => colors));
      series.attachPrimitive(createExtremes(chart, series, () => colors));
    };

    let setData: (candles: readonly Candle[]) => void;
    let update: (candle: Candle) => void;
    let paint: () => void;
    let remove: () => void;

    if (chartType === 'candles') {
      const series = chart.addSeries(CandlestickSeries, seriesOptions);
      addMarks(series);
      setData = (candles) => series.setData(candles.map((candle) => toBar(candle, offset)));
      update = (candle) => series.update(toBar(candle, offset));
      paint = () => series.applyOptions(candleColors(colors));
      remove = () => chart.removeSeries(series);
    } else {
      const series = chart.addSeries(chartType === 'line' ? LineSeries : AreaSeries, {
        ...seriesOptions,
        lineWidth: 2,
      });
      addMarks(series);
      setData = (candles) => series.setData(candles.map((candle) => toPoint(candle, offset)));
      update = (candle) => series.update(toPoint(candle, offset));
      paint = () =>
        series.applyOptions(chartType === 'line' ? lineColors(colors) : areaColors(colors));
      remove = () => chart.removeSeries(series);
    }

    // El tema cambia los colores de la misma gráfica: quedan el zoom y las velas.
    const repaint = () => {
      colors = readColors(container);
      chart.applyOptions(layoutColors(colors));
      paint();
    };
    repaint();
    const unsubscribeTheme = useThemeStore.subscribe(repaint);

    setData(history);
    chart.timeScale().scrollToRealTime();
    let shown = false;
    const refreshShown = () => {
      const next = candleBuffer.get(symbol).length >= 2;
      if (next !== shown) {
        shown = next;
        setHasHistory(next);
      }
    };
    shown = history.length >= 2;
    setHasHistory(shown);

    const unsubscribe = candleBuffer.subscribe((candle) => {
      if (candle.symbol !== symbol) return;
      update(candle);
      refreshShown();
    });

    // Historial por REST; las velas en vivo que llegaron mientras tanto se conservan.
    const key = `${symbol}:${interval}`;
    const loader = createHistoryLoader({
      symbol,
      interval,
      getCandles: api.getCandles,
      onHistory: (candles) => {
        candleBuffer.replaceHistory(symbol, candles);
        loadedRef.current = key;
        setData(candleBuffer.get(symbol));
        refreshShown();
      },
    });
    if (loadedRef.current !== key) loader.load();
    // Tras una caída del WebSocket se piden solo las velas que faltan. Hasta que lleguen, el
    // historial no está completo: otra caída o un cambio de tipo lo piden entero.
    const unsubscribeConnection = useMarketStore.subscribe((state, previous) => {
      if (!isReconnect(previous.connection, state.connection)) return;
      const from = loadedRef.current === key ? candleBuffer.lastBeforeGap(symbol) : undefined;
      loadedRef.current = null;
      loader.reloadAfterReconnect(from);
    });

    return () => {
      unsubscribeConnection();
      unsubscribeTheme();
      loader.stop();
      unsubscribe();
      // Al desmontar, la gráfica ya fue destruida por el otro efecto y se llevó sus series.
      if (chartRef.current === chart) remove();
    };
  }, [symbol, interval, chartType]);

  return (
    <div className="relative h-full w-full">
      <div
        ref={containerRef}
        className="absolute inset-0 text-11"
        role="img"
        aria-label={t('chart.label', { symbol })}
        data-testid="chart"
        data-state={hasHistory ? 'ready' : 'building'}
        data-interval={interval}
      />
      {!hasHistory && (
        <p className="pointer-events-none absolute inset-x-4 top-3 text-center text-xs text-muted">
          {t('chart.building')}
        </p>
      )}
    </div>
  );
}
