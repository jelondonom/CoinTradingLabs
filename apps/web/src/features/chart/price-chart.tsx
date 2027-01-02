import { CANDLES_MAX_LIMIT, getInstrument, type Candle } from '@coin/shared';
import {
  AreaSeries,
  CandlestickSeries,
  CrosshairMode,
  LineSeries,
  createChart,
  type IChartApi,
} from 'lightweight-charts';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { t } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { api } from '../../lib/api/index.js';
import { formatPrice } from '../../lib/format.js';
import { DESKTOP_QUERY, useMediaQuery } from '../../lib/use-media-query.js';
import { candleBuffer, setChartSubscription } from '../../lib/ws/market-feed.js';
import { useChartStore } from '../../stores/chart-store.js';
import { useMarketStore } from '../../stores/market-store.js';
import { useThemeStore } from '../../stores/theme-store.js';
import { useUiStore } from '../../stores/ui-store.js';
import { cachedFormat } from './cached-format.js';
import { toBar, toPoint } from './candle-data.js';
import { areaColors, candleColors, layoutColors, lineColors, readColors } from './chart-colors.js';
import { ChartPanes } from './chart-panes.js';
import { createDrawingLayer, type DrawingLayer } from './drawing-layer.js';
import { DrawingToolbar } from './drawing-toolbar.js';
import { createIndicatorLayer, type IndicatorLayer } from './indicator-layer.js';
import { createHistoryLoader, isReconnect } from './load-history.js';
import { ObjectsSheet } from './objects-tree.js';
import { findSoloPane, placeIndicators } from './placed-indicator.js';
import { createExtremes, createLastPrice, type PriceSeries } from './price-marks.js';
import { createReadings } from './readings.js';
import { useDrawings } from './use-drawings.js';
import { usePanesFit } from './use-panes-fit.js';

/** Velas de margen entre la última y el eje. */
const RIGHT_OFFSET = 6;

/**
 * Los altos con el panel de un indicador ampliado. El del precio no se puede quitar, porque sus velas
 * ponen las horas: queda en los 2 px que la librería da como mínimo.
 */
const SOLO_WEIGHTS = [1e-4, 1];

/** Gráfica del símbolo activo. Los precios en vivo entran con `series.update()`, sin React. */
export function PriceChart() {
  const { symbol, drawings, selected } = useDrawings();
  const interval = useChartStore((state) => state.interval);
  const chartType = useChartStore((state) => state.chartType);
  const saved = useChartStore((state) => state.indicators);
  const soloPane = useChartStore((state) => state.soloPane);
  const withPanes = usePanesFit();
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  /** Con las posiciones o el historial, la gráfica es tan baja que del árbol se vería una fila. */
  const objectsFit = useUiStore((state) => state.chartExpanded || state.mobileTab === 'trade');
  const setObjectsOpen = useChartStore((state) => state.setObjectsOpen);
  const objectsOpen = useChartStore((state) => state.objectsOpen) && !isDesktop;
  const drawingTool = useChartStore((state) => state.drawingTool);
  const setDrawingTool = useChartStore((state) => state.setDrawingTool);
  const removeDrawing = useChartStore((state) => state.removeDrawing);
  const indicators = useMemo(() => placeIndicators(saved, withPanes), [saved, withPanes]);
  const solo = findSoloPane(indicators, soloPane);
  /** Los que se pintan. */
  const shown = useMemo(
    () => (solo === null ? indicators : indicators.filter(({ pane }) => pane === solo)),
    [indicators, solo],
  );
  const [readings] = useState(createReadings);
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const layerRef = useRef<IndicatorLayer | null>(null);
  const priceRef = useRef<PriceSeries | null>(null);
  const drawingRef = useRef<DrawingLayer | null>(null);
  const legendHeightRef = useRef(0);
  const [axes, setAxes] = useState({ paneWidth: 0, timeAxis: 0 });
  const [hasHistory, setHasHistory] = useState(false);
  /** Símbolo y temporalidad con el historial completo en el buffer: cambiar el tipo no lo repide. */
  const loadedRef = useRef<string | null>(null);

  // Quien cambia de símbolo quiere ver su gráfica.
  useEffect(() => setObjectsOpen(false), [symbol, setObjectsOpen]);
  // El dibujo elegido era del otro símbolo.
  useEffect(() => setDrawingTool(null), [symbol, setDrawingTool]);
  // Sin la barra no habría cómo soltar la herramienta.
  useEffect(() => {
    if (!withPanes) setDrawingTool(null);
  }, [withPanes, setDrawingTool]);
  useEffect(() => {
    if (!objectsFit) setObjectsOpen(false);
  }, [objectsFit, setObjectsOpen]);

  const resizePanes = useCallback((weights: readonly number[]) => {
    chartRef.current?.panes().forEach((pane, i) => pane.setStretchFactor(weights[i] ?? 1));
  }, []);

  /** Las velas le dejan su lugar a la leyenda, también cuando se pliega o se despliega. */
  const followLegend = useCallback((legend: HTMLDivElement | null) => {
    if (!legend) return;
    const observer = new ResizeObserver(() => {
      legendHeightRef.current = legend.offsetHeight;
      // Aunque no cambie nada, la librería calcula otra vez la escala.
      priceRef.current?.applyOptions({});
    });
    observer.observe(legend);
    return () => {
      observer.disconnect();
      legendHeightRef.current = 0;
    };
  }, []);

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
        // El divisor es propio: el de la librería no sirve con el dedo ni con el teclado.
        panes: { enableResize: false },
      },
      grid: { vertLines: { visible: false } },
      // Con letra de 11 px, la separación por defecto entre las líneas de la rejilla queda corta.
      rightPriceScale: { tickMarkDensity: 3 },
      timeScale: { timeVisible: true, secondsVisible: false, rightOffset: RIGHT_OFFSET },
    });
    chartRef.current = chart;
    // Al cambiar de símbolo se quita la serie del precio. Sin esto se iría también su panel, y el de
    // un indicador quedaría de primero.
    chart.panes()[0]?.setPreserveEmptyPane(true);

    // Creada sin tamaño (en celular, con otra sección abierta), la librería pierde el margen
    // derecho. Se le devuelve cuando se ve por primera vez.
    const timeScale = chart.timeScale();
    const restoreMargin = () => {
      timeScale.unsubscribeSizeChange(restoreMargin);
      timeScale.scrollToPosition(RIGHT_OFFSET, false);
    };
    if (timeScale.width() === 0) timeScale.subscribeSizeChange(restoreMargin);

    const measure = () => setAxes({ paneWidth: timeScale.width(), timeAxis: timeScale.height() });
    measure();
    timeScale.subscribeSizeChange(measure);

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
      formatter: cachedFormat((price) => formatPrice(price, pricePrecision)),
    };
    // El último precio lo dibuja `createLastPrice`.
    const seriesOptions = { priceFormat, lastValueVisible: false, priceLineVisible: false };
    const offset = new Date().getTimezoneOffset();
    const history = candleBuffer.get(symbol);
    let colors = readColors(container);
    const addMarks = (series: PriceSeries) => {
      priceRef.current = series;
      const getCandles = () => candleBuffer.get(symbol);
      const getColors = () => colors;
      series.attachPrimitive(createLastPrice(chart, series, () => getCandles().at(-1), getColors));
      const layer = { chart, series, symbol, interval, getCandles, getColors };
      drawingRef.current = createDrawingLayer(layer);
      series.attachPrimitive(drawingRef.current.primitive);
      const getLegendHeight = () => legendHeightRef.current;
      series.attachPrimitive(createExtremes(chart, series, getColors, getLegendHeight));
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
        const all = candleBuffer.get(symbol);
        setData(all);
        layerRef.current?.setHistory(all, all.length >= CANDLES_MAX_LIMIT);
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
      drawingRef.current?.remove();
      drawingRef.current = null;
      // Al desmontar, la gráfica ya fue destruida por el otro efecto y se llevó sus series.
      if (chartRef.current === chart) remove();
    };
  }, [symbol, interval, chartType]);

  // De fábrica, la cruz se pega al cierre de la vela. Para dibujar va donde está el cursor.
  useEffect(() => {
    const mode = drawingTool ? CrosshairMode.Normal : CrosshairMode.Magnet;
    chartRef.current?.applyOptions({ crosshair: { mode } });
  }, [drawingTool]);

  // Va después del precio y con él: así sus líneas quedan encima de las velas.
  useEffect(() => {
    const chart = chartRef.current;
    const container = containerRef.current;
    if (!chart || !container) return;

    const getColors = () => readColors(container);
    const options = { chart, indicators: shown, symbol, readings, getColors, isDesktop };
    const layer = createIndicatorLayer(options);
    layerRef.current = layer;
    priceRef.current?.applyOptions({ visible: !solo });
    resizePanes(solo ? SOLO_WEIGHTS : useChartStore.getState().paneWeights);
    const candles = candleBuffer.get(symbol);
    // Mientras no llegue el historial faltan velas: los valores que dependen de ellas serían falsos.
    const loaded = loadedRef.current === `${symbol}:${interval}`;
    layer.setHistory(candles, !loaded || candles.length >= CANDLES_MAX_LIMIT);

    const unsubscribeTheme = useThemeStore.subscribe(layer.repaint);
    const unsubscribe = candleBuffer.subscribe((candle) => {
      if (candle.symbol === symbol) layer.update(candle);
    });
    return () => {
      unsubscribeTheme();
      unsubscribe();
      layerRef.current = null;
      if (chartRef.current === chart) layer.remove();
    };
  }, [symbol, interval, chartType, shown, solo, readings, resizePanes, isDesktop]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') setDrawingTool(null);
    if (event.key === 'Delete' || event.key === 'Backspace') {
      // En algunos navegadores, Retroceso vuelve a la página anterior.
      event.preventDefault();
      if (selected) removeDrawing(symbol, selected.id);
    }
    // Con Enter hundido en una herramienta, cada repetición pondría otro dibujo.
    if (event.key === 'Enter' && event.repeat) event.preventDefault();
  };

  const toolbar = withPanes && (
    <DrawingToolbar onInsert={(tool) => drawingRef.current?.insert(tool) ?? false} />
  );

  return (
    <div
      // Un clic en la gráfica le da el foco, y así le llegan Esc y Suprimir.
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className={cx('flex h-full outline-none!', !isDesktop && 'flex-col')}
    >
      {isDesktop && toolbar}
      {/* `isolate`: el `z-index` del divisor no sale de aquí, y no tapa un menú abierto encima.
          `invisible`: con los objetos en su lugar, la gráfica conserva su tamaño y no recibe el foco. */}
      <div className={cx('relative isolate min-w-0 flex-1', objectsOpen && 'invisible')}>
        <div
          ref={containerRef}
          // `isolate`: los lienzos de la librería llevan `z-index` y taparían la leyenda.
          className={cx('absolute inset-0 isolate text-11', drawingTool && 'cursor-crosshair')}
          role="img"
          aria-label={t('chart.label', { symbol })}
          data-testid="chart"
          data-state={hasHistory ? 'ready' : 'building'}
          data-interval={interval}
          data-drawings={drawings.length}
        />
        <ChartPanes
          indicators={indicators}
          solo={solo}
          symbol={symbol}
          readings={readings}
          axes={axes}
          priceLegendRef={followLegend}
          onResize={resizePanes}
        >
          {/* A los lados queda libre más que el ancho del logo de TradingView. */}
          {!hasHistory && (
            <p className="mx-12 mt-3 text-center text-muted">{t('chart.building')}</p>
          )}
        </ChartPanes>
        {objectsOpen && <ObjectsSheet />}
      </div>
      {!isDesktop && toolbar}
    </div>
  );
}
