import {
  API_ERROR_HTTP_STATUS,
  CANDLE_INTERVAL_MS,
  MARKET_SUMMARY_MAX_CLOSES,
  MARKET_SUMMARY_PATH,
  SYMBOLS,
  type ApiError,
  type Candle,
  type InstrumentSymbol,
  type MarketSummaryResponse,
  type SymbolSummary,
} from '@coin/shared';
import type { FastifyInstance } from 'fastify';
import { periodStart } from '../candles/derive.js';
import { candlesInRange, type CandlesRouteDeps } from './candles-route.js';

/** El resumen se calcula como mucho una vez en este tiempo (ADR-0007). */
export const SUMMARY_CACHE_MS = 10_000;

const DAY_MS = CANDLE_INTERVAL_MS['1d'];

export type SummaryRouteDeps = CandlesRouteDeps & {
  now?: () => number;
};

/** Resumen de las velas de un símbolo, de la más vieja a la más nueva. Sin velas, no hay resumen. */
function summarize(
  symbol: InstrumentSymbol,
  candles: readonly Candle[],
): SymbolSummary | undefined {
  const first = candles[0];
  if (!first) return undefined;
  let high = first.high;
  let low = first.low;
  let volumeUsd = 0;
  for (const candle of candles) {
    high = Math.max(high, candle.high);
    low = Math.min(low, candle.low);
    volumeUsd += candle.volume * candle.close;
  }
  return {
    symbol,
    open24h: first.open,
    high24h: high,
    low24h: low,
    volumeUsd24h: Math.round(volumeUsd * 100) / 100,
    closes: candles.map((candle) => candle.close),
  };
}

/** Velas de 15 min desde la de hace 24 h hasta la vela en curso, de todos los símbolos. */
async function computeSummary(deps: CandlesRouteDeps, ts: number): Promise<MarketSummaryResponse> {
  const from = periodStart('15m', ts) - DAY_MS;
  const symbols: SymbolSummary[] = [];
  // De a una consulta: el resumen ocupa una sola conexión de la base que comparte con la API.
  for (const symbol of SYMBOLS) {
    const candles = await candlesInRange(deps, {
      symbol,
      interval: '15m',
      from,
      limit: MARKET_SUMMARY_MAX_CLOSES,
    });
    const summary = summarize(symbol, candles);
    if (summary) symbols.push(summary);
  }
  return { ts, symbols };
}

/**
 * `GET /summary` (contrato 2.2; el navegador la llama `/market/summary`, ADR-0007): las últimas
 * 24 h de todos los símbolos, sin sesión. Las peticiones de un mismo período de `SUMMARY_CACHE_MS`
 * comparten el cálculo, también si falla: así no se consulta la base una vez por usuario.
 */
export function registerSummaryRoute(server: FastifyInstance, deps: SummaryRouteDeps): void {
  const now = deps.now ?? Date.now;
  type Cached = { response: Promise<MarketSummaryResponse>; ts: number; expiresAt: number };
  let cached: Cached | undefined;

  function summary(): Promise<MarketSummaryResponse> {
    const ts = now();
    // `ts >= cached.ts`: si el reloj retrocede, no se queda sirviendo el cálculo viejo.
    if (cached && ts >= cached.ts && ts < cached.expiresAt) return cached.response;
    // Mientras se calcula no vence: no hay dos cálculos a la vez.
    const entry = {
      response: computeSummary(deps, ts),
      ts,
      expiresAt: Number.POSITIVE_INFINITY,
    };
    entry.response = entry.response
      .catch((error: unknown) => {
        server.log.error({ err: error }, 'no se pudo calcular el resumen de 24 h');
        throw error;
      })
      .finally(() => {
        entry.expiresAt = ts + SUMMARY_CACHE_MS;
      });
    cached = entry;
    return entry.response;
  }

  server.get(MARKET_SUMMARY_PATH, async (_request, reply) => {
    try {
      return await summary();
    } catch {
      const body: ApiError = {
        error: { code: 'internal', message: 'No se pudo calcular el resumen. Intenta de nuevo.' },
      };
      return reply.code(API_ERROR_HTTP_STATUS.internal).send(body);
    }
  });
}
