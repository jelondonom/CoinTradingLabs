import type { LeaderboardCutoff } from '@coin/shared';
import type { CutoffEntry } from '../../stores/leaderboard-store.js';

/** `live` se vuelve a pedir cada 30 s… */
export const LIVE_REFRESH_MS = 30_000;
/** …más 0 a 5 s al azar, para que cientos de pantallas no pidan todas a la vez. */
export const LIVE_JITTER_MS = 5_000;
/** Pedir `live` antes trae lo mismo: el servidor guarda cada cálculo 5 s, y uno más por la red. */
export const LIVE_REUSE_MS = 6_000;
/** Un corte que dio 404 o falló se vuelve a pedir al reabrir la vista, como mucho una vez por minuto. */
export const SNAPSHOT_RETRY_MS = 60_000;

/** Espera hasta la siguiente vuelta de `live`. `random` va de 0 a 1. */
export function nextLiveDelay(random: number): number {
  return LIVE_REFRESH_MS + random * LIVE_JITTER_MS;
}

/**
 * Al abrir la vista (o al volver a la pestaña del navegador), cuántos ms esperar antes de pedir el
 * corte, o `null` si no hace falta pedirlo:
 * - `live`: enseguida, o cuando el último pedido cumpla 6 s. Ese pedido puede ser el del puesto de
 *   la barra (`my-rank.tsx`), así que no se espera a la vuelta de 30 s: se vería un ranking viejo.
 * - `two_day` y `thirty_day`: una sola vez, porque la foto no cambia. Si dio 404 o falló, otra vez
 *   solo si pasó un minuto desde el último pedido (P1 del Gerente).
 */
export function delayOnOpen(
  cutoff: LeaderboardCutoff,
  entry: CutoffEntry,
  now: number,
): number | null {
  const elapsed = entry.requestedAt === null ? Infinity : now - entry.requestedAt;
  if (cutoff === 'live') {
    // Negativo es que el reloj del equipo se atrasó: se pide igual.
    return elapsed >= 0 && elapsed < LIVE_REUSE_MS ? LIVE_REUSE_MS - elapsed : 0;
  }
  if (entry.loading || entry.data) return null;
  if (entry.notTaken || entry.failure) return elapsed >= SNAPSHOT_RETRY_MS ? 0 : null;
  return 0;
}
