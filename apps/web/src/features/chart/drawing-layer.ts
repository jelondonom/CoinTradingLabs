import type { ISeriesPrimitive, Time } from 'lightweight-charts';
import { DRAWING_TOOLS, type DrawingTool, type Sketch } from '../../lib/drawings/drawing.js';
import { findTouched, type Position } from '../../lib/drawings/shape.js';
import { useChartStore } from '../../stores/chart-store.js';
import type { ChartColors } from './chart-colors.js';
import { viewsOf } from './draw.js';
import { drawSketch } from './drawing-marks.js';
import { createDrawingScale, type DrawingScaleOptions } from './drawing-scale.js';

/** A cuántos píxeles de una línea se la puede tocar con el ratón. */
const REACH = 6;

/** Lo que se puede correr el ratón durante un clic, en píxeles. Desde ahí es un arrastre. */
const CLICK_SLOP = 4;

/** Lo del estado que cambia lo que se pinta aquí. */
const PAINTED = ['drawings', 'drawingTool', 'selectedDrawing'] as const;

/** Los dibujos de un símbolo, sobre la serie del precio. */
export type DrawingLayer = {
  /** Lo que pinta: va en la serie, y se va con ella. */
  primitive: ISeriesPrimitive<Time>;
  /** Pone un dibujo en el centro de lo que se ve. Devuelve si pudo: necesita velas, y el precio a la vista. */
  insert: (tool: DrawingTool) => boolean;
  /** Deja de escuchar. */
  remove: () => void;
};

/**
 * Pinta los dibujos, los hace con el ratón y elige el que se toca. Lee y cambia el estado de la gráfica sin
 * pasar por React.
 */
export function createDrawingLayer({
  getColors,
  ...options
}: DrawingScaleOptions & { getColors: () => ChartColors }): DrawingLayer {
  const { chart, series, symbol } = options;
  const { getState } = useChartStore;
  const { getScale, pointAt } = createDrawingScale(options);
  const element = chart.chartElement();
  const listening = new AbortController();
  let repaint = () => {};

  /** El dibujo que se está haciendo. Su última punta sigue al cursor. */
  let sketch: Sketch | undefined;
  /** Desde dónde está hundido el botón, y si ahí empezó `sketch`. */
  let press: (Position & { isFirst: boolean; moved: boolean }) | undefined;

  const findAt = (at: Position) => {
    const scale = getScale();
    return scale && findTouched(getState().drawings[symbol], scale, at, REACH);
  };

  // En la capa de encima: al señalar una vela, la librería las trae todas al frente. Además, se pinta con
  // cada movimiento del cursor, y así la línea lo sigue.
  const views = viewsOf((scope) => {
    const scale = getScale();
    if (!scale) return;
    const { drawings, selectedDrawing } = getState();
    const format = (price: number) => series.priceFormatter().format(price);
    const marks = { chart, scale, colors: getColors(), format };
    for (const drawing of drawings[symbol]) {
      if (!drawing.hidden) drawSketch(scope, marks, drawing, drawing.id === selectedDrawing);
    }
    if (sketch) drawSketch(scope, marks, sketch, true);
  }, 'top');

  /** Dónde está el cursor en el panel del precio, que es el primero. Si está fuera, el borde más cercano. */
  const placeOf = ({ clientX, clientY }: PointerEvent) => {
    const { left, top } = element.getBoundingClientRect();
    const { width, height } = chart.paneSize();
    const at = { x: clientX - left, y: clientY - top };
    const x = Math.min(Math.max(at.x, 0), width - 1);
    const y = Math.min(Math.max(at.y, 0), height - 1);
    return { x, y, isInside: x === at.x && y === at.y };
  };

  /** Lleva la última punta hasta ahí. */
  const stretchTo = (at: Position) => {
    const point = pointAt(at);
    if (sketch && point) sketch = { ...sketch, points: [...sketch.points.slice(0, -1), point] };
  };

  /** Si sus dos puntas caen en el mismo sitio. */
  const isDot = ({ points: [start, end] }: Sketch) => {
    const scale = getScale();
    if (!scale || !start || !end) return false;
    const run = scale.toX(end.time) - scale.toX(start.time);
    return Math.hypot(run, scale.toY(end.price) - scale.toY(start.price)) < CLICK_SLOP;
  };

  const onDown = (event: PointerEvent) => {
    // El botón se pudo soltar fuera de la gráfica, sin que aquí se supiera.
    press = undefined;
    const { x, y, isInside } = placeOf(event);
    const target = event.target as Element;
    // Ni en los ejes, ni en otro panel, ni en el enlace del logo.
    if (event.button !== 0 || !isInside || target.tagName !== 'CANVAS') return;
    press = { x, y, isFirst: !sketch, moved: false };
    const tool = getState().drawingTool;
    if (!tool) return;
    const point = pointAt({ x, y });
    // Las dos puntas empiezan juntas.
    if (!sketch && point) sketch = { tool, points: Array(DRAWING_TOOLS[tool]).fill(point) };
    stretchTo({ x, y });
    // Si el arrastre sale de la gráfica, la línea sigue por el borde.
    target.setPointerCapture(event.pointerId);
    repaint();
  };

  const onMove = (event: PointerEvent) => {
    if (!press && !sketch) return;
    const at = placeOf(event);
    if (press && Math.hypot(at.x - press.x, at.y - press.y) >= CLICK_SLOP) press.moved = true;
    stretchTo(at);
  };

  const onUp = (event: PointerEvent) => {
    if (!press) return;
    const { isFirst, moved } = press;
    press = undefined;
    const at = placeOf(event);
    const { drawingTool, addDrawing, selectDrawing } = getState();
    if (!drawingTool && !moved) selectDrawing(findAt(at)?.id ?? null);
    stretchTo(at);
    if (!sketch) return;
    // Con dos clics, cada uno marca una punta. Arrastrando salen las dos de una vez.
    if (sketch.points.length > 1 && ((isFirst && !moved) || isDot(sketch))) return;
    addDrawing(symbol, sketch);
  };

  /** El navegador se quedó con el gesto. */
  const onCancel = () => {
    if (press?.isFirst) sketch = undefined;
    press = undefined;
    repaint();
  };

  /** Con una herramienta puesta, arrastrar dibuja: la librería no se entera, y la gráfica no se mueve. */
  const onLibraryDown = (event: Event) => {
    if (press && getState().drawingTool) event.stopPropagation();
  };

  const listeners = {
    pointerdown: onDown,
    pointermove: onMove,
    pointerup: onUp,
    pointercancel: onCancel,
    mousedown: onLibraryDown,
    touchstart: onLibraryDown,
  };
  for (const [type, listener] of Object.entries(listeners)) {
    // `capture`: antes que la librería, que escucha en sus lienzos.
    const how = { capture: true, passive: true, signal: listening.signal };
    element.addEventListener(type, listener as EventListener, how);
  }

  const unsubscribe = useChartStore.subscribe((state, before) => {
    if (state.drawingTool !== before.drawingTool) sketch = undefined;
    if (PAINTED.some((key) => state[key] !== before[key])) repaint();
  });

  return {
    primitive: {
      attached: ({ requestUpdate }) => {
        repaint = requestUpdate;
      },
      paneViews: () => views,
      hitTest: (x, y) => {
        const touched = getState().drawingTool ? undefined : findAt({ x, y });
        if (!touched) return null;
        return { cursorStyle: 'pointer', externalId: `drawing-${touched.id}`, zOrder: 'top' };
      },
    },
    insert(tool) {
      const { width, height } = chart.paneSize();
      const at = (x: number, y: number) => pointAt({ x: x * width, y: y * height });
      const asked =
        DRAWING_TOOLS[tool] === 1 ? [at(1 / 2, 1 / 2)] : [at(1 / 3, 2 / 3), at(2 / 3, 1 / 3)];
      const points = asked.filter((point) => point !== undefined);
      if (points.length < asked.length) return false;
      getState().addDrawing(symbol, { tool, points });
      return true;
    },
    remove() {
      listening.abort();
      unsubscribe();
    },
  };
}
