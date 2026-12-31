/**
 * Un punto de un dibujo: hora en milisegundos UTC y precio. No depende de la temporalidad, del zoom ni
 * de la zona horaria, así que el dibujo queda en su lugar en todas (G12).
 */
export type DrawingPoint = Readonly<{ time: number; price: number }>;

/** Las herramientas y cuántos puntos pide cada una. Su nombre sale en los `data-testid`. */
export const DRAWING_TOOLS = { trend: 2, horizontal: 1, rectangle: 2, fibonacci: 2 } as const;

export type DrawingTool = keyof typeof DRAWING_TOOLS;

/** Lo que se necesita para pintar un dibujo, también mientras se está haciendo. */
export type Sketch = Readonly<{
  tool: DrawingTool;
  /** En el orden en que se marcaron. */
  points: readonly DrawingPoint[];
}>;

/** Un dibujo terminado. */
export type Drawing = Sketch &
  Readonly<{
    /** No se repite entre los dibujos de un símbolo, y no cambia aunque se borren otros. */
    id: number;
    /** El que le puso el usuario, como "Soporte". */
    name?: string;
    /** Sigue en el árbol de objetos, pero no se pinta. */
    hidden?: boolean;
  }>;
