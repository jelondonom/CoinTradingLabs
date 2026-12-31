import { describe, expect, it } from 'vitest';
import type { Drawing, DrawingTool } from './drawing.js';
import { findTouched, gripsOf, linesOf, type Scale } from './shape.js';

/** Un panel de 500 de ancho donde la hora es la `x` y el precio sube desde `y` = 300. */
const scale: Scale = { width: 500, toX: (time) => time, toY: (price) => 300 - price };

type Point = [time: number, price: number];

const sketch = (tool: DrawingTool, ...points: Point[]) => ({
  tool,
  points: points.map(([time, price]) => ({ time, price })),
});

/** Cada línea como `[x1, y1, x2, y2]`. */
const lines = (tool: DrawingTool, ...points: Point[]) =>
  linesOf(sketch(tool, ...points), scale).map(({ from, to }) => [from.x, from.y, to.x, to.y]);

describe('líneas de un dibujo', () => {
  it('tendencia: de un punto al otro', () => {
    expect(lines('trend', [100, 50], [200, 80])).toEqual([[100, 250, 200, 220]]);
  });

  it('horizontal: de lado a lado del panel', () => {
    expect(lines('horizontal', [100, 50])).toEqual([[0, 250, 500, 250]]);
  });

  it('rectángulo: sus cuatro lados', () => {
    expect(lines('rectangle', [100, 50], [200, 80])).toEqual([
      [100, 250, 200, 250],
      [100, 220, 200, 220],
      [100, 250, 100, 220],
      [200, 250, 200, 220],
    ]);
  });

  describe('Fibonacci', () => {
    it('los siete niveles hasta el borde derecho, y la línea que une los puntos', () => {
      const [levels, join] = [lines('fibonacci', [100, 0], [200, 100]), [100, 300, 200, 200]];
      expect(levels.pop()).toEqual(join);
      expect(levels.map(([left, , right]) => [left, right])).toEqual(Array(7).fill([100, 500]));
      const heights = levels.map(([, y]) => Number(y!.toFixed(1)));
      expect(heights).toEqual([200, 223.6, 238.2, 250, 261.8, 278.6, 300]);
    });

    it('trazado hacia atrás empieza en el punto de la izquierda, y el 0 % sigue en el segundo', () => {
      expect(lines('fibonacci', [200, 0], [100, 100])[0]).toEqual([100, 200, 500, 200]);
    });

    it('con un punto más allá del borde, los niveles llegan hasta él', () => {
      expect(lines('fibonacci', [450, 0], [600, 100])[0]).toEqual([450, 200, 600, 200]);
    });
  });

  it.each(['trend', 'rectangle', 'fibonacci'] as const)('%s con un solo punto: ninguna', (tool) => {
    expect(lines(tool, [100, 50])).toEqual([]);
  });

  it('sin puntos no hay ninguna', () => {
    expect(lines('horizontal')).toEqual([]);
  });
});

describe('puntos de un dibujo elegido', () => {
  const grips = (tool: DrawingTool, ...points: Point[]) =>
    gripsOf(sketch(tool, ...points), scale).map(({ x, y }) => [x, y]);

  it.each(['trend', 'rectangle', 'fibonacci'] as const)('%s: uno en cada punta', (tool) => {
    expect(grips(tool, [100, 50], [200, 80])).toEqual([
      [100, 250],
      [200, 220],
    ]);
  });

  it('horizontal: en la mitad del panel, aunque su vela ya no se vea', () => {
    expect(grips('horizontal', [-900, 50])).toEqual([[250, 250]]);
  });
});

describe('qué dibujo se tocó', () => {
  const drawing = (id: number, tool: DrawingTool, ...points: Point[]): Drawing => ({
    id,
    ...sketch(tool, ...points),
  });
  /** El `id` del que se toca en ese lugar, con 10 píxeles de alcance. */
  const touch = (x: number, y: number, ...drawings: Drawing[]) =>
    findTouched(drawings, scale, { x, y }, 10)?.id;

  // Sube de (100, 250) a (200, 150), a 45 grados.
  const slope = drawing(1, 'trend', [100, 50], [200, 150]);

  it.each([
    ['encima', 150, 200, 1],
    // A 45 grados, 14 píxeles de lado son 9,9 de distancia, y 15 son 10,6.
    ['cerca', 164, 200, 1],
    ['muy lejos', 165, 200, undefined],
    ['cerca de la punta', 206, 144, 1],
    ['después de la punta, aunque siga su dirección', 210, 140, undefined],
    ['antes del comienzo', 90, 260, undefined],
  ])('una línea: %s', (_case, x, y, expected) => {
    expect(touch(x, y, slope)).toBe(expected);
  });

  it('una línea parada, con los dos puntos en la misma vela', () => {
    const upright = drawing(1, 'trend', [100, 50], [100, 150]);
    expect(touch(109, 200, upright)).toBe(1);
    expect(touch(111, 200, upright)).toBeUndefined();
  });

  it('dos puntos iguales, en ese lugar', () => {
    const dot = drawing(1, 'trend', [100, 50], [100, 50]);
    expect(touch(106, 258, dot)).toBe(1);
    expect(touch(108, 258, dot)).toBeUndefined();
  });

  it('gana el que está más cerca, sin importar el orden', () => {
    const [low, high] = [drawing(1, 'horizontal', [0, 100]), drawing(2, 'horizontal', [0, 110])];
    expect(touch(300, 198, low, high)).toBe(1);
    expect(touch(300, 192, low, high)).toBe(2);
    expect(touch(300, 192, high, low)).toBe(2);
  });

  it('entre dos iguales, el último, que se ve encima', () => {
    const same = [1, 2].map((id) => drawing(id, 'horizontal', [0, 100]));
    expect(touch(300, 200, ...same)).toBe(2);
  });

  describe('un rectángulo', () => {
    // De (100, 100) a (300, 250).
    const box = drawing(1, 'rectangle', [100, 50], [300, 200]);

    it.each([
      ['adentro, lejos de los lados', 200, 180, 1],
      ['afuera, cerca de un lado', 308, 180, 1],
      ['afuera, a la derecha', 320, 180, undefined],
      ['afuera, abajo', 200, 270, undefined],
    ])('%s', (_case, x, y, expected) => {
      expect(touch(x, y, box)).toBe(expected);
    });

    it('trazado al revés es el mismo', () => {
      expect(touch(200, 180, drawing(1, 'rectangle', [300, 200], [100, 50]))).toBe(1);
    });

    it('deja tocar una línea que tiene adentro, aunque se haya hecho antes', () => {
      expect(touch(200, 180, drawing(2, 'horizontal', [0, 125]), box)).toBe(2);
      expect(touch(200, 150, drawing(2, 'horizontal', [0, 125]), box)).toBe(1);
    });

    it('encima de otro, el último', () => {
      expect(touch(200, 180, box, { ...box, id: 2 })).toBe(2);
    });
  });

  it('entre dos niveles de Fibonacci no hay nada', () => {
    const levels = drawing(1, 'fibonacci', [100, 0], [200, 200]);
    // El 23,6 % va en 147,2 y el 38,2 %, en 176,4.
    expect(touch(400, 150, levels)).toBe(1);
    expect(touch(400, 162, levels)).toBeUndefined();
  });

  it('uno oculto no se toca', () => {
    expect(touch(150, 200, { ...slope, hidden: true })).toBeUndefined();
    const box = { ...drawing(2, 'rectangle', [100, 50], [300, 200]), hidden: true };
    expect(touch(200, 180, box)).toBeUndefined();
  });
});
