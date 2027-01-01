import type { IPrimitivePaneView } from 'lightweight-charts';

type Point = [x: number, y: number];

/** Algo pintado, en píxeles del lienzo. */
export type Drawn =
  | { shape: 'rect'; color: string; at: Point; size: Point }
  | { shape: 'line'; color: string; from: Point; to: Point; width: number; dash?: number[] }
  | { shape: 'circle'; color: string; at: Point; radius: number }
  | { shape: 'ring'; color: string; at: Point; radius: number; width: number }
  | { shape: 'outline'; color: string; text: string; at: Point }
  | { shape: 'text'; color: string; text: string; at: Point; align: string; font: string };

/** Pinta unas piezas en un lienzo que solo anota. Para las pruebas: en Node no hay canvas. */
export function drawOn(
  { width, height, ratio = 1 }: { width: number; height: number; ratio?: number },
  views: readonly IPrimitivePaneView[] | undefined,
): Drawn[] {
  const drawn: Drawn[] = [];
  let last: Point = [0, 0];
  let lines: { from: Point; to: Point }[] = [];
  let circles: { at: Point; radius: number }[] = [];
  let dash: number[] = [];
  const context = {
    fillStyle: '',
    strokeStyle: '',
    font: '',
    textAlign: '',
    lineWidth: 1,
    lineJoin: '',
    lineCap: '',
    setLineDash: (next: number[]) => (dash = next),
    beginPath: () => {
      lines = [];
      circles = [];
    },
    moveTo: (...point: Point) => (last = point),
    lineTo: (...point: Point) => {
      lines.push({ from: last, to: point });
      last = point;
    },
    arc: (x: number, y: number, radius: number) => circles.push({ at: [x, y], radius }),
    fill() {
      for (const circle of circles) {
        drawn.push({ shape: 'circle', color: this.fillStyle, ...circle });
      }
    },
    stroke() {
      const { strokeStyle: color, lineWidth: width } = this;
      for (const line of lines) {
        drawn.push({ shape: 'line', color, ...line, width, ...(dash.length > 0 && { dash }) });
      }
      for (const circle of circles) drawn.push({ shape: 'ring', color, ...circle, width });
    },
    measureText: (text: string) => ({ width: 8 * text.length }),
    fillRect(x: number, y: number, w: number, h: number) {
      drawn.push({ shape: 'rect', color: this.fillStyle, at: [x, y], size: [w, h] });
    },
    strokeText(text: string, ...at: Point) {
      drawn.push({ shape: 'outline', color: this.strokeStyle, text, at });
    },
    fillText(text: string, ...at: Point) {
      const { fillStyle: color, textAlign: align, font } = this;
      drawn.push({ shape: 'text', color, text, at, align, font });
    },
  };
  const scope = {
    context,
    mediaSize: { width, height },
    bitmapSize: { width: width * ratio, height: height * ratio },
    horizontalPixelRatio: ratio,
    verticalPixelRatio: ratio,
  };
  const target = { useBitmapCoordinateSpace: (draw: (on: typeof scope) => void) => draw(scope) };
  for (const view of views ?? []) view.renderer()?.draw(target as never);
  return drawn;
}
