import type { CandleInterval } from '@coin/shared';
import { create } from 'zustand';
import { INDICATORS, type IndicatorId } from '../lib/indicators/catalog.js';
import { isAllowed, type IndicatorParams } from '../lib/indicators/indicator.js';

export type ChartType = 'candles' | 'line' | 'area';

/** Los colores de indicador de `index.css`: el 1 es `--chart-1`. */
const COLORS = [1, 2, 3, 4, 5, 6] as const;
type ChartColor = (typeof COLORS)[number];

/** Un indicador puesto en la gráfica. */
export type ChartIndicator = Readonly<{
  id: IndicatorId;
  params: IndicatorParams;
  /** No cambia aunque se quiten otros. */
  color: ChartColor;
}>;

/** Clave de `localStorage` con los indicadores y los altos de sus paneles. */
export const CHART_KEY = 'coin.chart';

/** Alto inicial del panel del precio, si el de cada indicador es 1. */
const PRICE_WEIGHT = 3;

type SavedChart = {
  /** En el orden en que se pusieron. Hasta seis: uno por color. */
  indicators: readonly ChartIndicator[];
  /** Alto de cada panel frente a los demás. El primero es el del precio. */
  paneWeights: readonly number[];
};

type ChartState = SavedChart & {
  interval: CandleInterval;
  chartType: ChartType;
  setInterval: (interval: CandleInterval) => void;
  setChartType: (chartType: ChartType) => void;
  /** Cambia los altos y los guarda en el navegador. */
  setPaneWeights: (paneWeights: readonly number[]) => void;
};

/** Los indicadores guardados que se pueden pintar. Lo que falta o no sirve toma su valor inicial. */
function readIndicators(saved: unknown): ChartIndicator[] {
  const indicators: ChartIndicator[] = [];
  for (const entry of Array.isArray(saved) ? saved.map(Object) : []) {
    const free = COLORS.filter((color) => !indicators.some((other) => other.color === color));
    if (free.length === 0) break;
    if (typeof entry.id !== 'string' || !Object.hasOwn(INDICATORS, entry.id)) continue;
    const id = entry.id as IndicatorId;
    const given = Object(entry.params);
    const params = Object.entries(INDICATORS[id].params).map(([name, spec]) => [
      name,
      isAllowed(spec, given[name]) ? given[name] : spec.default,
    ]);
    const color = free.find((option) => option === entry.color) ?? free[0]!;
    indicators.push({ id, params: Object.fromEntries(params), color });
  }
  return indicators;
}

function readWeights(saved: unknown, indicators: readonly ChartIndicator[]): readonly number[] {
  const ownPanes = indicators.filter(({ id }) => INDICATORS[id].place === 'pane');
  const initial = [PRICE_WEIGHT, ...ownPanes.map(() => 1)];
  const valid =
    Array.isArray(saved) &&
    saved.length === initial.length &&
    saved.every((weight) => Number.isFinite(weight) && weight > 0);
  return valid ? saved : initial;
}

/** Lo guardado puede ser de otra versión o estar dañado: siempre devuelve algo que se puede pintar. */
function loadChart(): SavedChart {
  let saved: Partial<Record<keyof SavedChart, unknown>> = {};
  try {
    saved = Object(JSON.parse(localStorage.getItem(CHART_KEY) ?? '{}'));
  } catch {
    // Sin acceso al almacenamiento, o con un texto que no se entiende, empieza sin indicadores.
  }
  const indicators = readIndicators(saved.indicators);
  return { indicators, paneWeights: readWeights(saved.paneWeights, indicators) };
}

function saveChart({ indicators, paneWeights }: SavedChart): void {
  try {
    localStorage.setItem(CHART_KEY, JSON.stringify({ indicators, paneWeights }));
  } catch {
    // Sin acceso al almacenamiento, el cambio dura hasta recargar.
  }
}

/** Estado propio de la gráfica. El símbolo activo es de toda la app: vive en `ui-store.ts`. */
export const useChartStore = create<ChartState>((set, get) => ({
  interval: '1m',
  chartType: 'candles',
  ...loadChart(),
  setInterval: (interval) => set({ interval }),
  setChartType: (chartType) => set({ chartType }),
  setPaneWeights: (paneWeights) => {
    set({ paneWeights });
    saveChart(get());
  },
}));
