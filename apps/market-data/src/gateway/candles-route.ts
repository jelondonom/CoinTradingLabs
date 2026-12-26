import {
  API_ERROR_HTTP_STATUS,
  CANDLES_PATH,
  candlesQuerySchema,
  type ApiError,
  type Candle,
  type CandleInterval,
  type CandlesResponse,
  type InstrumentSymbol,
} from '@coin/shared';
import type { FastifyInstance } from 'fastify';
import type { CandleQuery, CandleStore } from '../candles/candle-store.js';

export type CandlesRouteDeps = {
  store: CandleStore;
  /** Vela en curso del símbolo e intervalo, si ya hubo ticks. */
  currentCandle: (symbol: InstrumentSymbol, interval: CandleInterval) => Candle | undefined;
};

/**
 * Las últimas `limit` velas del rango, terminadas y en curso, en orden ascendente y sin repetir. La
 * usa también el resumen de 24 h, para que salga de las mismas velas que la gráfica.
 */
export async function candlesInRange(
  deps: CandlesRouteDeps,
  query: CandleQuery,
): Promise<Candle[]> {
  const closed = await deps.store.query(query);
  const { symbol, interval, from, to, limit } = query;
  const current = deps.currentCandle(symbol, interval);
  const currentInRange =
    current !== undefined &&
    (from === undefined || current.openTime >= from) &&
    (to === undefined || current.openTime <= to);
  // La vela en curso es la más nueva: se descarta cualquier guardada con su `openTime` o después.
  return currentInRange
    ? [...closed.filter((candle) => candle.openTime < current.openTime), current].slice(-limit)
    : closed;
}

/**
 * `GET /candles` (contrato v2; el navegador la llama `/market/candles`, ADR-0004): las últimas
 * `limit` velas con `openTime` entre `from` y `to`, en orden ascendente y sin repetir. La vela en
 * curso va al final si cae en el rango.
 */
export function registerCandlesRoute(server: FastifyInstance, deps: CandlesRouteDeps): void {
  server.get(CANDLES_PATH, async (request, reply) => {
    const parsed = candlesQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const where = issue?.path.length ? `${issue.path.join('.')}: ` : '';
      const body: ApiError = {
        error: {
          code: 'validation_error',
          message: `${where}${issue?.message ?? 'parámetros fuera de contrato'}`,
        },
      };
      return reply.code(API_ERROR_HTTP_STATUS.validation_error).send(body);
    }

    const { symbol, interval, from, to, limit } = parsed.data;
    let candles: Candle[];
    try {
      candles = await candlesInRange(deps, { symbol, interval, from, to, limit });
    } catch (error) {
      // Base caída o lenta: error del contrato, no la respuesta genérica de Fastify.
      request.log.error({ err: error, symbol, interval }, 'no se pudieron leer las velas');
      const body: ApiError = {
        error: { code: 'internal', message: 'No se pudieron leer las velas. Intenta de nuevo.' },
      };
      return reply.code(API_ERROR_HTTP_STATUS.internal).send(body);
    }

    const body: CandlesResponse = { symbol, interval, candles };
    return body;
  });
}
