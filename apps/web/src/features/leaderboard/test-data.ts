import type { LeaderboardResponse, LeaderboardRow } from '@coin/shared';

/** Fila del ranking de ejemplo, con los nombres del boceto. */
export function aRow(rank: number, overrides: Partial<LeaderboardRow> = {}): LeaderboardRow {
  return {
    rank,
    displayName: `Participante ${rank}`,
    returnPct: 5 - rank,
    equity: 100_000 + (5 - rank) * 1_000,
    isMe: false,
    ...overrides,
  };
}

/**
 * Respuesta de `GET /leaderboard` que cumple `leaderboardResponseSchema`: `rows` con los puestos
 * dados y `me` en el puesto `meRank` (marcado en `rows` si está en el top), o `null`.
 */
export function aBoard(
  ranks: readonly number[],
  meRank: number | null,
  overrides: Partial<LeaderboardResponse> = {},
): LeaderboardResponse {
  const rows = ranks.map((rank) => aRow(rank, { isMe: rank === meRank }));
  const mine = rows.find((row) => row.isMe);
  return {
    cutoff: 'live',
    asOf: Date.UTC(2027, 1, 10, 19, 32),
    rows,
    me: meRank === null ? null : { ...(mine ?? aRow(meRank)), isMe: true },
    ...overrides,
  };
}
