/**
 * Los niveles del retroceso de Fibonacci: qué parte de un movimiento devuelve el precio. El 0 % queda
 * donde el movimiento terminó y el 100 %, donde empezó.
 *
 * Un número de Fibonacci dividido entre el siguiente se acerca a 0,618; entre el que va dos puestos
 * después, a 0,382, y tres puestos después, a 0,236. El 78,6 % es la raíz de 0,618. El 50 % no sale de
 * Fibonacci: viene de la teoría de Dow, y se usa igual.
 *
 * Fuentes, en ese orden: el 0 % y el 100 %, las divisiones y el 50 %, y el 78,6 %.
 * https://en.wikipedia.org/wiki/Fibonacci_retracement
 * https://chartschool.stockcharts.com/table-of-contents/chart-analysis/chart-annotation-tools/fibonacci-retracements
 * https://corporatefinanceinstitute.com/resources/career-map/sell-side/capital-markets/fibonacci-retracements/
 */
export const FIBONACCI_RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] as const;

/** El precio al que se devuelve la parte `ratio` de un movimiento que fue de `start` a `end`. */
export function retracement(start: number, end: number, ratio: number): number {
  return end + (start - end) * ratio;
}
