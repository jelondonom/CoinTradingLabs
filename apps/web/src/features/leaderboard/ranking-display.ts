import type { LeaderboardCutoff, LeaderboardResponse } from '@coin/shared';
import { t } from '../../i18n/index.js';
import { errorMessage } from '../../lib/api/error-message.js';
import type { ApiFailure } from '../../lib/api/api-client.js';
import { formatTime } from '../../lib/format.js';
import type { CutoffEntry } from '../../stores/leaderboard-store.js';
import type { SessionStatus } from '../../stores/session-store.js';

/** Qué muestra la vista del ranking (boceto `ranking-v1`, estados A a H). */
export type RankingDisplay =
  /** G: sin sesión. El ranking la exige (401). */
  | { kind: 'guest' }
  /** H: primer pedido de este corte, todavía sin respuesta. */
  | { kind: 'loading' }
  /** C: 404, la foto de ese corte aún no se ha tomado. No es un error y no hay "Tu puesto". */
  | { kind: 'not-taken' }
  /**
   * F sin datos: la falla ocupa el lugar de la lista. Sigue ahí mientras se vuelve a pedir: si se quitara
   * y volviera con cada pedido, el lector de pantalla la repetiría cada 30 s.
   */
  | { kind: 'error'; message: string }
  /** A, B, D y E: la lista. Si el último pedido falló, se conserva lo anterior con el aviso arriba. */
  | { kind: 'board'; board: LeaderboardResponse; failureMessage: string | null };

function failureText(failure: ApiFailure): string {
  return `${t('ranking.error')} ${errorMessage(failure) ?? t('errors.unknown')}`;
}

export function rankingDisplay(session: SessionStatus, entry: CutoffEntry): RankingDisplay {
  if (session === 'anonymous') return { kind: 'guest' };
  if (entry.data) {
    return {
      kind: 'board',
      board: entry.data,
      failureMessage: entry.failure ? failureText(entry.failure) : null,
    };
  }
  if (entry.notTaken) return { kind: 'not-taken' };
  if (entry.failure) return { kind: 'error', message: failureText(entry.failure) };
  return { kind: 'loading' };
}

/**
 * Hora junto al selector: "Actualizado 14:32" en vivo, "Tomado 10 dic. 18:00" en una foto
 * (`asOf`). `updating` es la señal discreta de "Actualizando…" mientras llega lo nuevo y se ve lo
 * anterior (B3 del Gerente).
 */
export function rankingStamp(
  cutoff: LeaderboardCutoff,
  entry: CutoffEntry,
  now: number = Date.now(),
): { time: string | null; updating: boolean } {
  const time = entry.data
    ? t(cutoff === 'live' ? 'ranking.updatedAt' : 'ranking.takenAt', {
        time: formatTime(entry.data.asOf, now),
      })
    : null;
  const showing = entry.data !== null || entry.notTaken || entry.failure !== null;
  return { time, updating: entry.loading && showing };
}
