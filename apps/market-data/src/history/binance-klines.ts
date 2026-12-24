import {
  CANDLE_INTERVAL_MS,
  candleSchema,
  getInstrument,
  type Candle,
  type CandleInterval,
  type InstrumentSymbol,
} from '@coin/shared';
import { z } from 'zod';
import { roundTo } from '../normalizer/binance.js';
import { BINANCE_SOURCES, type BinanceMarket } from '../normalizer/symbol-map.js';

/**
 * Rutas de klines verificadas el 2026-12-05: spot en la documentación oficial (peso 2, `limit`
 * hasta 1000); futuros contra la API pública en vivo (peso 1, 2 o 5 según `limit`). En los dos
 * mercados la última fila es la vela en curso y las velas se identifican por su `openTime`.
 */
const KLINES_PATH: Record<BinanceMarket, string> = {
  spot: '/api/v3/klines',
  futures: '/fapi/v1/klines',
};

const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Margen de reloj: si el reloj local va adelantado, la última fila de Binance puede seguir en curso
 * aunque su `closeTime` ya haya pasado aquí. Dentro de este margen no se guarda como terminada.
 */
export const CLOCK_SKEW_MS = 5_000;

const decimalString = z.string().regex(/^\d+(\.\d+)?$/);

/** Fila de kline: [openTime, open, high, low, close, volume, closeTime, …]. */
const klineRowSchema = z.tuple(
  [
    z.number().int().nonnegative(),
    decimalString,
    decimalString,
    decimalString,
    decimalString,
    decimalString,
    z.number().int().nonnegative(),
  ],
  z.unknown(),
);

export type KlinesRequest = {
  symbol: InstrumentSymbol;
  interval: CandleInterval;
  /** `openTime` de la primera vela, incluido. Sin valor, las últimas `limit`. */
  startTime?: number;
  limit: number;
};

export type KlinesResult = {
  /** Velas terminadas, en orden ascendente. */
  closed: Candle[];
  /** Vela en curso según Binance, con el volumen que lleva. */
  current?: Candle;
  /** Filas descartadas por no cumplir el formato o el contrato de vela. */
  rejected: number;
  /** Peso usado por la IP en el último minuto (`x-mbx-used-weight-1m`), si vino. */
  usedWeight?: number;
};

/** Respuesta HTTP de error de Binance. `retryAfterMs` viene de `Retry-After` (429 y 418). */
export class BinanceHttpError extends Error {
  constructor(
    readonly status: number,
    readonly retryAfterMs: number | undefined,
    message: string,
  ) {
    super(message);
    this.name = 'BinanceHttpError';
  }
}

export type KlinesClientOptions = {
  /** URL base de la API REST de spot, sin ruta. */
  spotUrl: string;
  /** URL base de la API REST de futuros, sin ruta. */
  futuresUrl: string;
  /** Tope de cada pedido, de conectar al último byte. Por defecto 10 s. */
  requestTimeoutMs?: number;
  /** Inyectables para tests. */
  fetch?: typeof fetch;
  now?: () => number;
};

/** Cliente de klines de Binance (público, sin llave). Una llamada por símbolo e intervalo. */
export class BinanceKlinesClient {
  private readonly baseUrls: Record<BinanceMarket, string>;
  private readonly fetchFn: typeof fetch;
  private readonly now: () => number;
  private readonly requestTimeoutMs: number;

  constructor(options: KlinesClientOptions) {
    this.baseUrls = {
      spot: options.spotUrl.replace(/\/+$/, ''),
      futures: options.futuresUrl.replace(/\/+$/, ''),
    };
    this.fetchFn = options.fetch ?? fetch;
    this.now = options.now ?? Date.now;
    this.requestTimeoutMs = options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS;
  }

  /** La vela terminada que empieza en `openTime`, si Binance ya la cerró. */
  async fetchClosed(
    symbol: InstrumentSymbol,
    interval: CandleInterval,
    openTime: number,
  ): Promise<Candle | undefined> {
    const { closed } = await this.fetch({ symbol, interval, startTime: openTime, limit: 1 });
    return closed.find((candle) => candle.openTime === openTime);
  }

  async fetch({ symbol, interval, startTime, limit }: KlinesRequest): Promise<KlinesResult> {
    const source = BINANCE_SOURCES[symbol];
    const params = new URLSearchParams({ symbol: source.symbol, interval, limit: String(limit) });
    if (startTime !== undefined) params.set('startTime', String(startTime));
    const url = `${this.baseUrls[source.market]}${KLINES_PATH[source.market]}?${params}`;

    const response = await this.fetchFn(url, {
      signal: AbortSignal.timeout(this.requestTimeoutMs),
    });
    if (!response.ok) {
      // Sin leer ni cancelar el cuerpo, la conexión queda ocupada hasta el recolector de basura.
      await response.body?.cancel().catch(() => undefined);
      const retryAfter = Number(response.headers.get('retry-after'));
      throw new BinanceHttpError(
        response.status,
        Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined,
        `Binance respondió ${response.status} a las klines de ${source.symbol} ${interval}`,
      );
    }
    const usedWeight = Number(response.headers.get('x-mbx-used-weight-1m'));
    const body: unknown = await response.json();
    if (!Array.isArray(body)) {
      throw new Error(`Binance devolvió klines fuera de formato para ${source.symbol} ${interval}`);
    }

    const result = parseKlines(symbol, interval, body, this.now());
    return Number.isFinite(usedWeight) && usedWeight > 0 ? { ...result, usedWeight } : result;
  }
}

/**
 * Convierte filas de Binance en velas del contrato. La última fila es la vela en curso si su
 * `closeTime` aún no pasó (con `CLOCK_SKEW_MS` de margen); las demás son velas terminadas. Nunca se inventan ni se completan
 * velas: una fila inválida se descarta.
 */
export function parseKlines(
  symbol: InstrumentSymbol,
  interval: CandleInterval,
  rows: readonly unknown[],
  now: number,
): KlinesResult {
  const { pricePrecision } = getInstrument(symbol);
  const intervalMs = CANDLE_INTERVAL_MS[interval];
  const closed: Candle[] = [];
  let current: Candle | undefined;
  let rejected = 0;

  rows.forEach((row, index) => {
    const parsed = klineRowSchema.safeParse(row);
    if (!parsed.success || parsed.data[0] % intervalMs !== 0) {
      rejected += 1;
      return;
    }
    const [openTime, open, high, low, close, volume, closeTime] = parsed.data;
    const isCurrent = index === rows.length - 1 && closeTime > now - CLOCK_SKEW_MS;
    const candle = candleSchema.safeParse({
      symbol,
      interval,
      openTime,
      open: roundTo(Number(open), pricePrecision),
      high: roundTo(Number(high), pricePrecision),
      low: roundTo(Number(low), pricePrecision),
      close: roundTo(Number(close), pricePrecision),
      volume: Number(volume),
    });
    if (!candle.success) {
      rejected += 1;
      return;
    }
    if (isCurrent) current = candle.data;
    else closed.push(candle.data);
  });

  return current ? { closed, current, rejected } : { closed, rejected };
}
