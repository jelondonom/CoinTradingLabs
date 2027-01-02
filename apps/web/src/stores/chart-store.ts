import { CANDLE_INTERVALS, type CandleInterval, type InstrumentSymbol } from '@coin/shared';
import { create } from 'zustand';
import type { Drawing, DrawingTool, Sketch } from '../lib/drawings/drawing.js';
import {
  MAX_DRAWINGS,
  nextDrawingId,
  readDrawings,
  type SavedDrawings,
} from '../lib/drawings/saved-drawings.js';
import { INDICATORS, type IndicatorId } from '../lib/indicators/catalog.js';
import { isAllowed, type IndicatorParams } from '../lib/indicators/indicator.js';
import { saveChoice, savedChoice } from '../lib/saved-choice.js';

export type ChartType = 'candles' | 'line' | 'area';

/** Los colores de indicador de `index.css`: el 1 es `--chart-1`. */
const COLORS = [1, 2, 3, 4, 5, 6] as const;
export type ChartColor = (typeof COLORS)[number];

/** Cuántos indicadores caben: uno por color. */
export const MAX_INDICATORS = COLORS.length;

/** Un indicador puesto en la gráfica. */
export type ChartIndicator = Readonly<{
  id: IndicatorId;
  params: IndicatorParams;
  /** No cambia aunque se quiten otros. Como no se repite, también dice cuál es. */
  color: ChartColor;
  /** Sigue en la leyenda, pero no se pinta. */
  hidden?: boolean;
}>;

/** Clave de `localStorage` con los indicadores y los altos de sus paneles. */
export const CHART_KEY = 'coin.chart';

/** Clave de `localStorage` con la temporalidad: al recargar sigue ahí (DEF-019). */
export const INTERVAL_KEY = 'coin.interval';

/** Clave de `localStorage` con los dibujos: una lista por símbolo. */
export const DRAWINGS_KEY = 'coin.drawings';

/** Alto inicial del panel del precio, si el de cada indicador es 1. */
const PRICE_WEIGHT = 3;

type SavedChart = {
  /** En el orden en que se pusieron. */
  indicators: readonly ChartIndicator[];
  /** Alto de cada panel frente a los demás. El primero es el del precio. */
  paneWeights: readonly number[];
};

/** El panel del precio, donde se espera el color del indicador que tiene el suyo. */
export const PRICE_PANE = 0;
export type SoloPane = ChartColor | typeof PRICE_PANE;

/** Si el panel ampliado es el de un indicador: ahí no se ven ni el precio ni los dibujos. */
const hidesPrice = (soloPane: SoloPane | null) => soloPane !== null && soloPane !== PRICE_PANE;

type ChartState = SavedChart & {
  interval: CandleInterval;
  chartType: ChartType;
  /** El panel ampliado, que se ve solo, o `null` si se ven todos. No se guarda. */
  soloPane: SoloPane | null;
  /** En celular, el árbol de objetos está en el lugar de la gráfica. No se guarda. */
  objectsOpen: boolean;
  /** Se ven en todas las temporalidades (G12). */
  drawings: SavedDrawings;
  /** La herramienta de dibujo puesta, o `null` si está el cursor. No se guarda. */
  drawingTool: DrawingTool | null;
  /** El `id` del dibujo elegido. No se guarda. */
  selectedDrawing: number | null;
  /** Cambia la temporalidad y, si no se veía la gráfica, la muestra. */
  setInterval: (interval: CandleInterval) => void;
  setChartType: (chartType: ChartType) => void;
  setSoloPane: (soloPane: SoloPane | null) => void;
  setObjectsOpen: (objectsOpen: boolean) => void;
  /** Pone una herramienta o el cursor. Ningún dibujo queda elegido. */
  setDrawingTool: (drawingTool: DrawingTool | null) => void;
  selectDrawing: (id: number | null) => void;
  // Lo que sigue también queda guardado en el navegador.
  /** Agrega uno con sus números iniciales. Con `MAX_INDICATORS` puestos no hace nada. */
  addIndicator: (id: IndicatorId) => void;
  removeIndicator: (color: ChartColor) => void;
  /** Cambia los números de un indicador, o lo oculta. */
  changeIndicator: (
    color: ChartColor,
    changes: Partial<Pick<ChartIndicator, 'params' | 'hidden'>>,
  ) => void;
  setPaneWeights: (paneWeights: readonly number[]) => void;
  /**
   * Agrega un dibujo encima de los demás. Queda elegido, y vuelve el cursor. Con `MAX_DRAWINGS` en ese
   * símbolo no hace nada.
   */
  addDrawing: (symbol: InstrumentSymbol, sketch: Sketch) => void;
  removeDrawing: (symbol: InstrumentSymbol, id: number) => void;
  /** Borra todos los de un símbolo. */
  clearDrawings: (symbol: InstrumentSymbol) => void;
  /** Mueve un dibujo, le cambia el nombre o lo oculta. */
  changeDrawing: (
    symbol: InstrumentSymbol,
    id: number,
    changes: Partial<Pick<Drawing, 'points' | 'name' | 'hidden'>>,
  ) => void;
};

/** Los colores que no usa ningún indicador, en orden. */
const freeColors = (indicators: readonly ChartIndicator[]) =>
  COLORS.filter((color) => !indicators.some((other) => other.color === color));

/** Los que van en su propio panel, de arriba abajo. */
const withOwnPane = (indicators: readonly ChartIndicator[]) =>
  indicators.filter(({ id }) => INDICATORS[id].place === 'pane');

/** Los números de un indicador: los de `given` que sirven y, para los demás, los iniciales. */
function readParams(id: IndicatorId, given: Record<string, unknown> = {}): IndicatorParams {
  const params = Object.entries(INDICATORS[id].params).map(([name, spec]) => {
    const value = given[name];
    return [name, isAllowed(spec, value) ? value : spec.default];
  });
  return Object.fromEntries(params);
}

/** Los indicadores guardados que se pueden pintar. Lo que falta o no sirve toma su valor inicial. */
function readIndicators(saved: unknown): ChartIndicator[] {
  const indicators: ChartIndicator[] = [];
  for (const entry of Array.isArray(saved) ? saved.map(Object) : []) {
    const free = freeColors(indicators);
    if (free.length === 0) break;
    if (typeof entry.id !== 'string' || !Object.hasOwn(INDICATORS, entry.id)) continue;
    const id = entry.id as IndicatorId;
    const params = readParams(id, Object(entry.params));
    const color = free.find((option) => option === entry.color) ?? free[0]!;
    indicators.push({ id, params, color, ...(entry.hidden === true && { hidden: true }) });
  }
  return indicators;
}

function readWeights(saved: unknown, indicators: readonly ChartIndicator[]): readonly number[] {
  const initial = [PRICE_WEIGHT, ...withOwnPane(indicators).map(() => 1)];
  const valid =
    Array.isArray(saved) &&
    saved.length === initial.length &&
    saved.every((weight) => Number.isFinite(weight) && weight > 0);
  return valid ? saved : initial;
}

/** Lo guardado, sin revisar. Si no se puede leer o no se entiende, nada. */
function load(key: string): Record<string, unknown> {
  try {
    return Object(JSON.parse(localStorage.getItem(key) ?? '{}'));
  } catch {
    return {};
  }
}

function save(key: string, value: object): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Sin acceso al almacenamiento, el cambio dura hasta recargar.
  }
}

/** Lo guardado puede ser de otra versión o estar dañado: siempre devuelve algo que se puede pintar. */
function loadChart(): SavedChart {
  const saved = load(CHART_KEY);
  const indicators = readIndicators(saved.indicators);
  return { indicators, paneWeights: readWeights(saved.paneWeights, indicators) };
}

/** Estado propio de la gráfica. El símbolo activo es de toda la app: vive en `ui-store.ts`. */
export const useChartStore = create<ChartState>((set, get) => {
  const change = (changes: Partial<ChartState>) => {
    set(changes);
    const { indicators, paneWeights } = get();
    save(CHART_KEY, { indicators, paneWeights });
  };
  const editDrawings = (
    symbol: InstrumentSymbol,
    edit: (drawings: readonly Drawing[]) => readonly Drawing[],
  ) => {
    const { drawings: before, selectedDrawing } = get();
    const edited = edit(before[symbol]);
    const drawings = { ...before, [symbol]: edited };
    // Ni el que se borra, porque su `id` lo puede tomar uno nuevo, ni el que se oculta siguen elegidos.
    const isThere = edited.some(({ id, hidden }) => id === selectedDrawing && !hidden);
    set({ drawings, selectedDrawing: isThere ? selectedDrawing : null });
    save(DRAWINGS_KEY, drawings);
  };
  /** Para dibujar, o para ver el que se elige en el árbol, un indicador ampliado deja de estarlo. */
  const showPrice = () => hidesPrice(get().soloPane) && { soloPane: null };
  return {
    interval: savedChoice(INTERVAL_KEY, CANDLE_INTERVALS, '1m'),
    chartType: 'candles',
    soloPane: null,
    objectsOpen: false,
    ...loadChart(),
    drawings: readDrawings(load(DRAWINGS_KEY)),
    drawingTool: null,
    selectedDrawing: null,
    setInterval: (interval) => set({ interval, objectsOpen: false }),
    setChartType: (chartType) => set({ chartType }),
    // Sin el precio a la vista no hay dónde dibujar, ni se sabría qué se borra.
    setSoloPane: (soloPane) =>
      set({ soloPane, ...(hidesPrice(soloPane) && { drawingTool: null, selectedDrawing: null }) }),
    setObjectsOpen: (objectsOpen) => set({ objectsOpen }),
    setDrawingTool: (drawingTool) =>
      set({
        drawingTool,
        selectedDrawing: null,
        // En celular, el árbol está en el lugar de la gráfica.
        ...(drawingTool !== null && { objectsOpen: false, ...showPrice() }),
      }),
    selectDrawing: (selectedDrawing) =>
      set({ selectedDrawing, ...(selectedDrawing !== null && showPrice()) }),
    addIndicator: (id) => {
      const { indicators, paneWeights } = get();
      const [color] = freeColors(indicators);
      if (!color) return;
      const added = [...indicators, { id, params: readParams(id), color }];
      if (INDICATORS[id].place === 'price') return change({ indicators: added });
      // La parte del alto que le tocaría si nadie hubiera movido un divisor.
      const total = paneWeights.reduce((sum, weight) => sum + weight, 0);
      const weight = total / (PRICE_WEIGHT + paneWeights.length - 1);
      // Con otro panel ampliado, el nuevo no se vería.
      change({ indicators: added, paneWeights: [...paneWeights, weight], soloPane: null });
    },
    removeIndicator: (color) => {
      const { indicators, paneWeights, soloPane } = get();
      const pane = 1 + withOwnPane(indicators).findIndex((other) => other.color === color);
      change({
        indicators: indicators.filter((other) => other.color !== color),
        paneWeights: pane ? paneWeights.filter((_, i) => i !== pane) : paneWeights,
        soloPane: soloPane === color ? null : soloPane,
      });
    },
    changeIndicator: (color, changes) =>
      change({
        indicators: get().indicators.map((indicator) =>
          indicator.color === color ? { ...indicator, ...changes } : indicator,
        ),
      }),
    setPaneWeights: (paneWeights) => change({ paneWeights }),
    addDrawing: (symbol, { tool, points }) => {
      const drawings = get().drawings[symbol];
      if (drawings.length === MAX_DRAWINGS) return;
      const id = nextDrawingId(drawings);
      editDrawings(symbol, () => [...drawings, { id, tool, points }]);
      set({ drawingTool: null, selectedDrawing: id });
    },
    removeDrawing: (symbol, id) =>
      editDrawings(symbol, (drawings) => drawings.filter((drawing) => drawing.id !== id)),
    clearDrawings: (symbol) => editDrawings(symbol, () => []),
    changeDrawing: (symbol, id, changes) =>
      editDrawings(symbol, (drawings) =>
        drawings.map((drawing) => (drawing.id === id ? { ...drawing, ...changes } : drawing)),
      ),
  };
});

useChartStore.subscribe(({ interval }, before) => {
  if (interval !== before.interval) saveChoice(INTERVAL_KEY, interval);
});

// Con la página abierta en dos pestañas del navegador, las dos muestran los mismos dibujos. Si no, al
// dibujar en una se borrarían los de la otra. En los tests no hay página.
globalThis.addEventListener?.('storage', ({ key }) => {
  if (key === DRAWINGS_KEY) useChartStore.setState({ drawings: readDrawings(load(DRAWINGS_KEY)) });
});
