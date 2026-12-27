import { createStore, type StoreApi } from 'zustand';
import type { IndicatorPoint } from '../../lib/indicators/indicator.js';

/** Lo que la leyenda escribe de un indicador. */
export type Reading = Readonly<{
  /** `false` si a la última vela todavía le falta algún valor. */
  ready: boolean;
  /** Los valores de la última vela o, con el cursor sobre la gráfica, de la que señala. */
  point: IndicatorPoint | null;
}>;

/**
 * La lectura de cada indicador, por su `key`. La gráfica la cambia con cada precio y cada movimiento
 * del cursor; la leyenda la escribe en la página sin que React vuelva a dibujar.
 */
export type Readings = StoreApi<Readonly<Record<string, Reading>>>;

export const createReadings = (): Readings => createStore(() => ({}));
