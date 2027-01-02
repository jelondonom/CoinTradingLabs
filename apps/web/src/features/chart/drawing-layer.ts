import type { ISeriesPrimitive, Time } from 'lightweight-charts';
import { DRAWING_TOOLS, type DrawingTool, type Sketch } from '../../lib/drawings/drawing.js';
import { findTouched, type Position } from '../../lib/drawings/shape.js';
import { useChartStore } from '../../stores/chart-store.js';
import type { ChartColors } from './chart-colors.js';
import { viewsOf } from './draw.js';
import { drawCross, drawCrossPrice, drawSketch } from './drawing-marks.js';
import { createDrawingScale, type DrawingScaleOptions } from './drawing-scale.js';

/**
 * A cuántos píxeles de una línea se la puede tocar, y cuánto se puede correr un clic: desde ahí es un
 * arrastre. Con el dedo o con un lápiz, lo que se toca de una línea mide 44 px, como un botón.
 */
type Pointer = Readonly<{ reach: number; slop: number }>;
const MOUSE: Pointer = { reach: 6, slop: 4 };
const FINGER: Pointer = { reach: 22, slop: 10 };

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
 * Pinta los dibujos, los hace con el ratón o con el dedo y elige el que se toca. Lee y cambia el estado de la
 * gráfica sin pasar por React.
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

  /** El dibujo que se está haciendo. Su última punta sigue al cursor o al dedo. */
  let sketch: Sketch | undefined;
  /** Desde dónde está hundido el botón o el dedo, y cómo estaba `sketch` antes. */
  let press: (Position & { by: Pointer; before: Sketch | undefined; moved: boolean }) | undefined;

  const findAt = (at: Position, { reach }: Pointer) => {
    const scale = getScale();
    return scale && findTouched(getState().drawings[symbol], scale, at, reach);
  };

  /** Lo que se necesita para pintar, si se ve el precio. */
  const getPen = () => {
    const scale = getScale();
    const format = (price: number) => series.priceFormatter().format(price);
    return scale && { chart, scale, colors: getColors(), format };
  };

  /** El punto que se está marcando con el dedo. Con el ratón ya está la cruz de la librería. */
  const getAim = () => (press?.by === FINGER ? sketch?.points.at(-1) : undefined);

  // En la capa de encima: al señalar una vela, la librería las trae todas al frente. Además, se pinta con
  // cada movimiento del cursor, y así la línea lo sigue.
  const views = viewsOf((scope) => {
    const pen = getPen();
    if (!pen) return;
    const { drawings, selectedDrawing } = getState();
    for (const drawing of drawings[symbol]) {
      if (!drawing.hidden) drawSketch(scope, pen, drawing, drawing.id === selectedDrawing);
    }
    const aim = getAim();
    if (aim) drawCross(scope, pen, aim);
    if (sketch) drawSketch(scope, pen, sketch, true);
  }, 'top');

  const axisViews = viewsOf((scope) => {
    const aim = getAim();
    if (!aim) return;
    const pen = getPen();
    if (pen) drawCrossPrice(scope, pen, aim);
  }, 'top');

  /** El lugar en el panel del precio, que es el primero. Si está fuera, el borde más cercano. */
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

  /** Si sus dos puntas caen en el mismo sitio. La horizontal tiene una sola. */
  const isDot = ({ points: [start, end] }: Sketch, { slop }: Pointer) => {
    const scale = getScale();
    if (!scale || !start || !end) return false;
    const run = scale.toX(end.time) - scale.toX(start.time);
    return Math.hypot(run, scale.toY(end.price) - scale.toY(start.price)) < slop;
  };

  /** Todo queda como antes de hundir el botón o el dedo. */
  const onCancel = () => {
    if (!press) return;
    sketch = press.before;
    press = undefined;
    repaint();
  };

  const onDown = (event: PointerEvent) => {
    // Con otro dedo ya no es un dibujo, es un zoom. Y el botón se pudo soltar sin que aquí se supiera.
    onCancel();
    const { x, y, isInside } = placeOf(event);
    const target = event.target as Element;
    // Ni en los ejes, ni en otro panel, ni en el enlace del logo.
    const isOnPrice = isInside && target.tagName === 'CANVAS';
    if (!event.isPrimary || event.button !== 0 || !isOnPrice) return;
    const by = event.pointerType === 'mouse' ? MOUSE : FINGER;
    press = { x, y, by, before: sketch, moved: false };
    const tool = getState().drawingTool;
    if (!tool) return;
    // Un toque largo de antes pudo dejar puesta la de la librería, y se verían dos.
    if (by === FINGER) chart.clearCrosshairPosition();
    const point = pointAt({ x, y });
    // Las dos puntas empiezan juntas.
    if (!sketch && point) sketch = { tool, points: Array(DRAWING_TOOLS[tool]).fill(point) };
    stretchTo({ x, y });
    // Si el arrastre sale de la gráfica, la línea sigue por el borde.
    target.setPointerCapture(event.pointerId);
    repaint();
  };

  const onMove = (event: PointerEvent) => {
    // Sin nada hundido, la línea sigue al ratón. Un dedo que se mueve entonces está haciendo zoom.
    if (!press && (!sketch || event.pointerType !== 'mouse')) return;
    const at = placeOf(event);
    if (press) press.moved ||= Math.hypot(at.x - press.x, at.y - press.y) >= press.by.slop;
    if (!sketch || (press && !press.moved)) return;
    stretchTo(at);
    // Con el ratón repinta la cruz de la librería, al seguirlo. Al dedo no lo sigue.
    if (press?.by === FINGER) repaint();
  };

  const onUp = (event: PointerEvent) => {
    if (!press) return;
    const { by, moved } = press;
    press = undefined;
    const at = placeOf(event);
    const { drawingTool, addDrawing, selectDrawing } = getState();
    if (!drawingTool && !moved) selectDrawing(findAt(at, by)?.id ?? null);
    if (moved) stretchTo(at);
    if (!sketch) return;
    // Arrastrando salen las dos puntas. Con un clic sale la primera, que se queda esperando a la otra.
    if (!isDot(sketch, by)) addDrawing(symbol, sketch);
    // La cruz se va con el dedo.
    else repaint();
  };

  const isDrawing = () => press !== undefined && getState().drawingTool !== null;

  /**
   * Arrastrar con una herramienta dibuja, y la gráfica no se mueve: la librería no se entera de que se hundió
   * el botón, ni de que el dedo se corre. El zoom con dos dedos sí le llega.
   */
  const keepFromLibrary = (event: Event) => {
    if (!isDrawing()) return;
    event.stopPropagation();
    // El navegador tampoco hace nada con ese dedo: si no, Chrome se queda con el toque siguiente.
    if (event.type === 'touchmove') event.preventDefault();
  };

  /** Con un toque largo, la librería pondría su cruz, que no se movería. Así deja de esperarlo. */
  const skipLongTap = ({ target }: Event) => {
    if (isDrawing()) target?.dispatchEvent(new Event('touchcancel'));
  };

  const { signal } = listening;
  const listeners = {
    pointerdown: onDown,
    pointermove: onMove,
    pointerup: onUp,
    pointercancel: onCancel,
    mousedown: keepFromLibrary,
    touchmove: keepFromLibrary,
  };
  for (const [type, listener] of Object.entries(listeners)) {
    // `capture`: antes que la librería, que escucha en sus lienzos.
    const how = { capture: true, passive: false, signal };
    element.addEventListener(type, listener as EventListener, how);
  }
  // Este va después de ella: la espera empieza con el toque.
  element.addEventListener('touchstart', skipLongTap, { passive: true, signal });

  const unsubscribe = useChartStore.subscribe((state, before) => {
    if (state.drawingTool !== before.drawingTool) sketch = press = undefined;
    if (PAINTED.some((key) => state[key] !== before[key])) repaint();
  });

  return {
    primitive: {
      attached: ({ requestUpdate }) => {
        repaint = requestUpdate;
      },
      paneViews: () => views,
      priceAxisPaneViews: () => axisViews,
      hitTest: (x, y) => {
        const touched = getState().drawingTool ? undefined : findAt({ x, y }, MOUSE);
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
