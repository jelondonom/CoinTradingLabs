import { z } from 'zod';
import { moneySchema, timestampSchema } from './primitives.js';
import { emptyAsUndefined } from './query.js';

/**
 * Ranking (D-25). Ruta del servidor `api`; el navegador usa `/api/leaderboard`. Exige sesión: sin
 * cookie válida responde 401 `unauthorized`. Si la foto de un corte todavía no existe responde
 * 404 `not_found`.
 */
export const LEADERBOARD_PATH = '/leaderboard';

/** Filas del top que trae cada respuesta (D-25). */
export const LEADERBOARD_TOP_N = 50;

/**
 * Corte del ranking. `live` se calcula en vivo (con caché de pocos segundos); `two_day` y
 * `thirty_day` son fotos inmutables que se toman a la hora del corte. Las fechas de los cortes
 * viven en la competencia (base del Backend), no en el contrato.
 */
export const LEADERBOARD_CUTOFFS = ['live', 'two_day', 'thirty_day'] as const;
export const leaderboardCutoffSchema = z.enum(LEADERBOARD_CUTOFFS);
export type LeaderboardCutoff = z.infer<typeof leaderboardCutoffSchema>;

/** Query de `GET /leaderboard`. Sin `cutoff`, o con `cutoff=` vacío, es `live`. */
export const leaderboardQuerySchema = z.object({
  cutoff: z.preprocess(emptyAsUndefined, leaderboardCutoffSchema.default('live')),
});
export type LeaderboardQuery = z.infer<typeof leaderboardQuerySchema>;

/**
 * Fila del ranking. El orden lo calcula el Backend con el desempate de D-25:
 * 1. mayor `returnPct`;
 * 2. si empatan, menos órdenes ejecutadas (solo fills);
 * 3. si siguen empatados, la hora más temprana del último fill (sin fills, la creación de la
 *    cuenta).
 */
export const leaderboardRowSchema = z.object({
  /** Puesto, desde 1. */
  rank: z.number().int().positive(),
  displayName: z.string().min(1),
  /**
   * Retorno en porcentaje con 4 decimales, truncado hacia abajo (hacia −∞, en contra del
   * participante como D-01): 5,12349 % viaja como `5.1234` y −5,12341 % como `-5.1235`.
   * Nunca baja de −100 (1:1, sin margen).
   */
  returnPct: z.number().finite().min(-100),
  /** Equity de la cuenta en el momento del corte (`asOf`). Con 1:1 nunca es negativa. */
  equity: moneySchema.nonnegative(),
  /** Es la fila de quien hace la petición. */
  isMe: z.boolean(),
});
export type LeaderboardRow = z.infer<typeof leaderboardRowSchema>;

/** Respuesta de `GET /leaderboard`. */
export const leaderboardResponseSchema = z
  .object({
    cutoff: leaderboardCutoffSchema,
    /** Momento de la foto (`two_day`, `thirty_day`) o del cálculo (`live`). */
    asOf: timestampSchema,
    /** Top `LEADERBOARD_TOP_N`, del puesto 1 en adelante. */
    rows: z.array(leaderboardRowSchema).max(LEADERBOARD_TOP_N),
    /**
     * Fila propia, siempre, esté o no en `rows`. `null` solo si la cuenta no tiene puesto en ese
     * corte (por ejemplo, no existía al tomar la foto).
     */
    me: leaderboardRowSchema.extend({ isMe: z.literal(true) }).nullable(),
  })
  .refine((r) => r.rows.every((row, i) => row.rank === i + 1), {
    message: 'Los puestos de rows van seguidos desde 1, sin repetir',
    path: ['rows'],
  })
  .refine((r) => r.rows.every((row) => row.isMe === (row.rank === r.me?.rank)), {
    message: 'En rows, isMe va solo en la fila con el puesto de me, y si me está en el top, va',
    path: ['rows'],
  })
  .refine(
    (r) => {
      const mine = r.rows.find((row) => row.isMe);
      return (
        mine === undefined ||
        r.me === null ||
        (mine.displayName === r.me.displayName &&
          mine.returnPct === r.me.returnPct &&
          mine.equity === r.me.equity)
      );
    },
    {
      message:
        'Si me está en el top, su fila de rows tiene el mismo displayName, returnPct y equity',
      path: ['me'],
    },
  );
export type LeaderboardResponse = z.infer<typeof leaderboardResponseSchema>;
