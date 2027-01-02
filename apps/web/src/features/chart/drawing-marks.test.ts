import type { IChartApi } from 'lightweight-charts';
import { describe, expect, it } from 'vitest';
import type { DrawingTool } from '../../lib/drawings/drawing.js';
import type { ChartColors } from './chart-colors.js';
import { viewsOf } from './draw.js';
import { drawCross, drawCrossPrice, drawSketch } from './drawing-marks.js';
import { drawOn } from './fake-canvas.js';

const colors = {
  text: 'texto',
  surface: 'fondo',
  accent: 'azul',
  muted: 'gris',
  raised: 'realce',
} as ChartColors;
const chart = {
  options: () => ({ layout: { fontSize: 11, fontFamily: 'sistema' } }),
} as unknown as IChartApi;
/** Un panel de 400 de ancho donde la hora es la `x` y el precio sube desde `y` = 300. */
const scale = { width: 400, toX: (time: number) => time, toY: (price: number) => 300 - price };
const pen = { chart, scale, colors, format: (price: number) => `$${price.toFixed(1)}` };

type Point = [time: number, price: number];
type Look = { ratio?: number; isSelected?: boolean };

/** Lo que pinta un dibujo con esos puntos. */
function draw(tool: DrawingTool, { ratio = 1, isSelected = false }: Look, ...points: Point[]) {
  const sketch = { tool, points: points.map(([time, price]) => ({ time, price })) };
  const views = viewsOf((scope) => drawSketch(scope, pen, sketch, isSelected));
  return drawOn({ width: 400, height: 300, ratio }, views);
}

/** Las líneas, como `[x1, y1, x2, y2]`. */
const lines = (...args: Parameters<typeof draw>) =>
  draw(...args).flatMap((item) => (item.shape === 'line' ? [[...item.from, ...item.to]] : []));

describe('drawSketch', () => {
  it('una inclinada va donde le toca, sin redondear: así no tiembla al desplazar', () => {
    expect(draw('trend', {}, [10.2, 50.5], [200.3, 80])).toEqual([
      { shape: 'line', color: 'texto', from: [10.2, 249.5], to: [200.3, 220], width: 1 },
    ]);
  });

  it('una recta cae en píxeles enteros: un trazo de 1 px va centrado en la mitad de uno', () => {
    const start: Point = [10.2, 50.75];
    expect(lines('trend', {}, start, [200.3, 50.75])).toEqual([[10.2, 249.5, 200.3, 249.5]]);
    expect(lines('trend', {}, start, [10.2, 80.5])).toEqual([[10.5, 249.25, 10.5, 219.5]]);
    // Uno de 2 px va centrado entre dos.
    const sharp = lines('trend', { ratio: 2 }, start, [200.25, 50.75]);
    expect(sharp).toEqual([[20.4, 499, 400.5, 499]]);
  });

  it('la horizontal es punteada', () => {
    const line = { shape: 'line', color: 'texto', from: [0, 250.5], to: [400, 250.5], width: 1 };
    expect(draw('horizontal', {}, [100, 50])).toEqual([{ ...line, dash: [6, 4] }]);
    const sharp = draw('horizontal', { ratio: 2 }, [100, 50]);
    expect(sharp).toMatchObject([{ width: 2, dash: [12, 8] }]);
  });

  it('el rectángulo tiene un fondo suave, debajo de sus lados', () => {
    const [fill, ...sides] = draw('rectangle', { ratio: 2 }, [100, 50], [200, 80]);
    expect(fill).toEqual({ shape: 'rect', color: 'texto14', at: [200, 500], size: [200, -60] });
    expect(sides.map(({ shape }) => shape)).toEqual(['line', 'line', 'line', 'line']);
  });

  describe('Fibonacci', () => {
    /** Los nombres de los niveles, con su lugar. */
    const names = (look: Look, ...points: Point[]) =>
      draw('fibonacci', look, ...points).flatMap((item) =>
        item.shape === 'text' ? [[item.text, ...item.at]] : [],
      );

    it('cada nivel dice su porcentaje y su precio, encima de donde empieza', () => {
      expect(lines('fibonacci', {}, [100, 0], [200, 200])).toHaveLength(8);
      expect(names({}, [100, 0], [200, 200])).toEqual([
        ['0\u00a0%  $200.0', 104, 96],
        ['23,6\u00a0%  $152.8', 104, 143],
        ['38,2\u00a0%  $123.6', 104, 172],
        ['50\u00a0%  $100.0', 104, 196],
        ['61,8\u00a0%  $76.4', 104, 220],
        ['78,6\u00a0%  $42.8', 104, 253],
        ['100\u00a0%  $0.0', 104, 296],
      ]);
      expect(names({ ratio: 2 }, [100, 0], [200, 200])[0]).toEqual(['0\u00a0%  $200.0', 208, 192]);
    });

    it('cada nombre lleva debajo un borde del color del fondo', () => {
      const [outline, name] = draw('fibonacci', {}, [100, 0], [200, 200]).slice(8);
      expect(outline).toMatchObject({ shape: 'outline', color: 'fondo', at: [104, 96] });
      expect(name).toMatchObject({ shape: 'text', color: 'texto', font: '600 11px sistema' });
    });

    it('los nombres se ven enteros si empieza antes del panel o junto al eje', () => {
      const lefts = (...points: Point[]) => names({}, ...points).map(([, x]) => x);
      expect(lefts([-500, 0], [200, 200])).toEqual(Array(7).fill(4));
      // "0 %  $200.0" mide 88 px, y "23,6 %  $152.8", 112. A la derecha también quedan 4 libres.
      expect(lefts([350, 0], [600, 200]).slice(0, 2)).toEqual([308, 284]);
      expect(lefts([400, 0], [600, 200])).toEqual([]);
    });

    it('si es muy bajo, salta los nombres que se encimarían', () => {
      const texts = (...points: Point[]) =>
        names({}, ...points).map(([text]) => String(text).split('\u00a0')[0]);
      // Cada nombre pide 13 px. Con 50 de alto, los niveles van en 0, 11,8, 19,1, 25, 30,9, 39,3 y 50.
      expect(texts([100, 0], [200, 50])).toEqual(['0', '38,2', '78,6']);
      // Trazado hacia abajo, el de arriba es el 100 %.
      expect(texts([100, 50], [200, 0])).toEqual(['100', '61,8', '23,6']);
      expect(texts([100, 0], [200, 0])).toHaveLength(1);
    });
  });

  it('el elegido lleva un punto en cada punta', () => {
    const [line, ...grips] = draw('trend', { isSelected: true, ratio: 2 }, [100, 50], [200, 80]);
    expect(line).toMatchObject({ shape: 'line' });
    expect(grips).toEqual([
      { shape: 'circle', color: 'fondo', at: [200, 500], radius: 9 },
      { shape: 'ring', color: 'azul', at: [200, 500], radius: 9, width: 4 },
      { shape: 'circle', color: 'fondo', at: [400, 440], radius: 9 },
      { shape: 'ring', color: 'azul', at: [400, 440], radius: 9, width: 4 },
    ]);
  });
});

describe('la cruz del dedo', () => {
  const paint = (draw: typeof drawCross, [time, price]: Point, ratio = 1) =>
    drawOn(
      { width: 400, height: 300, ratio },
      viewsOf((scope) => draw(scope, pen, { time, price })),
    );

  it('va de lado a lado y de arriba abajo, punteada', () => {
    const look = { shape: 'line', color: 'gris', width: 1, dash: [6, 4] };
    expect(paint(drawCross, [100.2, 50])).toEqual([
      { ...look, from: [0, 250.5], to: [400, 250.5] },
      { ...look, from: [100.5, 0], to: [100.5, 300] },
    ]);
    expect(paint(drawCross, [100.2, 50], 2)).toMatchObject([
      { from: [0, 500], to: [800, 500], width: 2 },
      { from: [200, 0], to: [200, 600], width: 2 },
    ]);
  });

  it('su precio sale en el eje, entero aunque esté junto al borde', () => {
    // La etiqueta mide 18 px: 11 de la letra y 7 más.
    expect(paint(drawCrossPrice, [100, 50])).toEqual([
      { shape: 'rect', color: 'realce', at: [0, 241], size: [400, 18] },
      expect.objectContaining({ shape: 'text', color: 'texto', text: '$50.0' }),
    ]);
    expect(paint(drawCrossPrice, [100, 299])[0]).toMatchObject({ at: [0, 0] });
    expect(paint(drawCrossPrice, [100, 1])[0]).toMatchObject({ at: [0, 282] });
  });
});
