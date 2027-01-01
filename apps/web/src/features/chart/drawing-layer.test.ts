import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DrawingTool } from '../../lib/drawings/drawing.js';
import { useChartStore } from '../../stores/chart-store.js';
import type { ChartColors } from './chart-colors.js';
import { createDrawingLayer } from './drawing-layer.js';
import { drawOn } from './fake-canvas.js';
import { CORNER, PANE, fakeChart } from './fake-chart.js';

const MINUTE = 60_000;

/** Velas del minuto 100 al 130: la `x` de un minuto es `(minuto - 95) * 10`. */
const MINUTES = Array.from({ length: 31 }, (_, i) => 100 + i);

const colors = { text: 'texto', surface: 'fondo', accent: 'azul' } as ChartColors;

const state = () => useChartStore.getState();
const setTool = (tool: DrawingTool | null) => state().setDrawingTool(tool);

/** Los dibujos hechos: la herramienta y cada punto como `[minuto, precio]`. */
const drawings = () =>
  state().drawings.BTCUSD.map(({ tool, points }) => [
    tool,
    ...points.map(({ time, price }) => [time / MINUTE, price]),
  ]);

const line = (tool: DrawingTool, ...points: [minute: number, price: number][]) => ({
  tool,
  points: points.map(([minute, price]) => ({ time: minute * MINUTE, price })),
});

let layer: ReturnType<typeof createDrawingLayer>;

/** Abre la gráfica. El ratón se mueve en píxeles del panel del precio. */
function open(...[minutes, look]: Partial<Parameters<typeof fakeChart>>) {
  const { element, options } = fakeChart(minutes ?? MINUTES, look);
  layer = createDrawingLayer({ ...options, getColors: () => colors });
  const requestUpdate = vi.fn();
  layer.primitive.attached?.({ requestUpdate } as never);
  const canvas = { tagName: 'CANVAS', setPointerCapture: vi.fn() };
  const send = (type: string, x = 0, y = 0, { target = canvas as object, ...details } = {}) => {
    const place = { clientX: CORNER.left + x, clientY: CORNER.top + y };
    const event = Object.assign(new Event(type), { button: 0, pointerId: 7 }, place, details);
    Object.defineProperty(event, 'target', { value: target });
    element.dispatchEvent(event);
    return event;
  };
  const press = (x: number, y: number, details = {}) => send('pointerdown', x, y, details);
  const move = (x: number, y: number) => send('pointermove', x, y);
  const release = (x: number, y: number) => send('pointerup', x, y);
  const painted = () => drawOn(PANE, layer.primitive.paneViews?.());
  return {
    canvas,
    requestUpdate,
    send,
    press,
    move,
    release,
    click: (x: number, y: number, details = {}) => {
      press(x, y, details);
      release(x, y);
    },
    /** Las líneas pintadas, como `[x1, y1, x2, y2]`. */
    lines: () =>
      painted().flatMap((item) => (item.shape === 'line' ? [[...item.from, ...item.to]] : [])),
    /** Los puntos de lo que está elegido o se está haciendo. */
    grips: () => painted().flatMap((item) => (item.shape === 'ring' ? [item.at] : [])),
  };
}

afterEach(() => {
  layer.remove();
  useChartStore.setState(useChartStore.getInitialState(), true);
});

describe('dibujar con el ratón', () => {
  it('con dos clics: desde el primero, la línea sigue al cursor', () => {
    const { click, move, lines, grips, requestUpdate } = open();
    setTool('trend');
    move(50, 50);
    expect(lines()).toEqual([]);
    requestUpdate.mockClear();
    click(100, 200);
    // La primera punta se ve sin mover el ratón.
    expect(requestUpdate).toHaveBeenCalled();
    move(160, 150);
    expect(lines()).toEqual([[100, 200, 160, 150]]);
    expect(grips().flat()).toEqual([100, 200, 160, 150]);
    expect(drawings()).toEqual([]);

    click(200, 100);
    expect(drawings()).toEqual([['trend', [105, 100], [115, 200]]]);
    // Ya no sigue al cursor, y queda elegido.
    move(300, 20);
    expect(lines()).toEqual([[100, 200, 200, 100]]);
    expect(state()).toMatchObject({ drawingTool: null, selectedDrawing: 1 });
  });

  it('arrastrando, de una vez', () => {
    const { press, move, release, lines } = open();
    setTool('rectangle');
    press(100, 200);
    move(160, 150);
    expect(lines()).toHaveLength(4);
    release(200, 100);
    expect(drawings()).toEqual([['rectangle', [105, 100], [115, 200]]]);
  });

  it('la horizontal, con un clic. Si se arrastra, queda donde se suelta', () => {
    const { click, press, move, release } = open();
    setTool('horizontal');
    click(100, 200);
    setTool('horizontal');
    press(100, 200);
    move(120, 150);
    release(120, 150);
    expect(drawings()).toEqual([
      ['horizontal', [105, 100]],
      ['horizontal', [107, 150]],
    ]);
  });

  it('un temblor de la mano no es un arrastre', () => {
    const { press, move, release, click } = open();
    setTool('trend');
    // Aunque pase a la vela de al lado: ahí las dos puntas ya no caen en el mismo sitio.
    press(104, 200);
    move(106, 199);
    release(106, 199);
    expect(drawings()).toEqual([]);
    click(200, 100);
    expect(drawings()).toEqual([['trend', [105, 100], [115, 200]]]);
  });

  it.each([
    ['vertical', [100, 100], [105, 200]],
    ['plana', [200, 200], [115, 100]],
  ] as const)('una línea %s también vale', (_name, [x, y], end) => {
    const { press, move, release } = open();
    setTool('trend');
    press(100, 200);
    move(x, y);
    release(x, y);
    expect(drawings()).toEqual([['trend', [105, 100], end]]);
  });

  it('empezar encima de otro dibujo no lo elige', () => {
    const { click } = open();
    state().addDrawing('BTCUSD', line('horizontal', [105, 100]));
    setTool('trend');
    click(100, 200);
    expect(state().selectedDrawing).toBeNull();
  });

  it('con las dos puntas en el mismo lugar no hay dibujo: sigue esperando la segunda', () => {
    const { press, move, release, click } = open();
    setTool('fibonacci');
    press(100, 200);
    move(200, 100);
    release(100, 200);
    click(101, 198);
    expect(drawings()).toEqual([]);
    click(200, 100);
    expect(drawings()).toEqual([['fibonacci', [105, 100], [115, 200]]]);
  });

  it('si el arrastre se sale de la gráfica, la punta queda en el borde', () => {
    const { canvas, press, move, release, lines } = open();
    setTool('trend');
    press(100, 200);
    expect(canvas.setPointerCapture).toHaveBeenCalledWith(7);
    move(-500, -500);
    expect(lines()).toEqual([[100, 200, 0, 0]]);
    release(900, 900);
    expect(drawings()).toEqual([['trend', [105, 100], [135, 1]]]);
  });

  it.each([
    ['en el eje de precios', 400, 100, {}],
    ['en otro panel', 100, 300, {}],
    ['en el enlace del logo', 20, 280, { target: { tagName: 'A' } }],
    ['con el botón derecho', 100, 100, { button: 2 }],
  ])('%s no empieza nada', (_case, x, y, details) => {
    const { click, lines } = open();
    setTool('horizontal');
    click(x, y, details);
    expect([...lines(), ...drawings()]).toEqual([]);
    expect(state().drawingTool).toBe('horizontal');
  });

  it('al soltar la herramienta se borra lo que estaba a medias, sin esperar al ratón', () => {
    const { click, move, lines, requestUpdate } = open();
    setTool('trend');
    click(100, 200);
    requestUpdate.mockClear();
    setTool(null);
    expect(requestUpdate).toHaveBeenCalled();
    move(200, 100);
    expect(lines()).toEqual([]);
    // La siguiente herramienta empieza de cero.
    setTool('rectangle');
    move(200, 100);
    expect(lines()).toEqual([]);
  });

  it('si el navegador se queda con el gesto, se pierde solo la punta de ese gesto', () => {
    const { press, click, send, lines, requestUpdate } = open();
    setTool('trend');
    press(100, 200);
    requestUpdate.mockClear();
    send('pointercancel');
    expect(lines()).toEqual([]);
    expect(requestUpdate).toHaveBeenCalled();
    click(100, 200);
    press(150, 150);
    send('pointercancel');
    click(200, 100);
    expect(drawings()).toEqual([['trend', [105, 100], [115, 200]]]);
  });

  it('la librería no se entera, y la gráfica no se mueve', () => {
    const { press, send } = open();
    const reachesLibrary = () =>
      ['mousedown', 'touchstart'].map((type) => !send(type).cancelBubble);
    press(100, 200);
    expect(reachesLibrary()).toEqual([true, true]);
    // Ese botón se soltó fuera de la gráfica. El eje de precios se sigue pudiendo arrastrar.
    setTool('trend');
    press(410, 200);
    expect(reachesLibrary()).toEqual([true, true]);
    press(100, 200);
    expect(reachesLibrary()).toEqual([false, false]);
  });

  it('sin velas no se puede', () => {
    const { click, lines } = open([]);
    setTool('horizontal');
    click(100, 200);
    expect([...lines(), ...drawings()]).toEqual([]);
  });
});

describe('los que ya están', () => {
  it('un clic elige el que toca, y uno en el vacío lo suelta', () => {
    const { press, move, release, click, grips, requestUpdate } = open();
    state().addDrawing('BTCUSD', line('trend', [105, 100], [115, 200]));
    state().addDrawing('BTCUSD', line('horizontal', [105, 40]));
    state().selectDrawing(null);
    requestUpdate.mockClear();
    // También si la mano tiembla.
    press(150, 153);
    move(150, 156);
    release(150, 156);
    expect(state().selectedDrawing).toBe(1);
    expect(requestUpdate).toHaveBeenCalledTimes(1);
    expect(grips().flat()).toEqual([100, 200, 200, 100]);
    click(300, 254);
    expect(state().selectedDrawing).toBe(2);
    click(300, 100);
    expect(state().selectedDrawing).toBeNull();
    expect(grips()).toEqual([]);
  });

  it('desplazar la gráfica no cambia el elegido', () => {
    const { press, move, release } = open();
    state().addDrawing('BTCUSD', line('horizontal', [105, 100]));
    press(300, 20);
    move(304, 20);
    release(304, 20);
    expect(state().selectedDrawing).toBe(1);
  });

  it('el cursor dice dónde hay uno, salvo al dibujar', () => {
    open();
    state().addDrawing('BTCUSD', line('horizontal', [105, 100]));
    const { hitTest } = layer.primitive;
    expect(hitTest?.(300, 206)).toMatchObject({ cursorStyle: 'pointer', zOrder: 'top' });
    expect(hitTest?.(300, 207)).toBeNull();
    setTool('trend');
    expect(hitTest?.(300, 200)).toBeNull();
  });

  it('van encima de las velas, y solo los del símbolo que no están ocultos', () => {
    const { lines } = open();
    state().addDrawing('BTCUSD', line('trend', [105, 100], [115, 200]));
    state().addDrawing('BTCUSD', line('trend', [105, 50], [115, 80]));
    state().addDrawing('AAPL', line('trend', [105, 10], [115, 20]));
    state().changeDrawing('BTCUSD', 2, { hidden: true });
    expect(lines()).toEqual([[100, 200, 200, 100]]);
    expect(layer.primitive.paneViews?.().map((view) => view.zOrder?.())).toEqual(['top']);
  });

  it('se repintan cuando cambian, y no con cualquier cambio del estado', () => {
    const { requestUpdate } = open();
    requestUpdate.mockClear();
    state().setObjectsOpen(true);
    expect(requestUpdate).not.toHaveBeenCalled();
    state().addDrawing('BTCUSD', line('horizontal', [105, 100]));
    expect(requestUpdate).toHaveBeenCalled();
  });

  it('con el precio oculto no se ven ni se tocan', () => {
    const { lines } = open(MINUTES, { visible: false });
    state().addDrawing('BTCUSD', line('horizontal', [105, 100]));
    expect(lines()).toEqual([]);
    expect(layer.primitive.hitTest?.(300, 200)).toBeNull();
  });
});

describe('dibujar con el teclado', () => {
  it('sale en el centro de lo que se ve, ya terminado', () => {
    open();
    expect(layer.insert('horizontal')).toBe(true);
    expect(layer.insert('trend')).toBe(true);
    // El centro es (200, 150); los tercios, 133 y 267 a lo ancho, y 100 y 200 a lo alto.
    expect(drawings()).toEqual([
      ['horizontal', [115, 150]],
      ['trend', [108, 100], [122, 200]],
    ]);
    expect(state().selectedDrawing).toBe(2);
  });

  it('si no se ve el precio, dice que no pudo', () => {
    open(MINUTES, { visible: false });
    expect(layer.insert('horizontal')).toBe(false);
    expect(layer.insert('trend')).toBe(false);
    expect(drawings()).toEqual([]);
  });
});

it('al quitarla deja de escuchar', () => {
  const { click, requestUpdate } = open();
  setTool('horizontal');
  layer.remove();
  requestUpdate.mockClear();
  click(100, 200);
  setTool(null);
  expect(drawings()).toEqual([]);
  expect(requestUpdate).not.toHaveBeenCalled();
});
