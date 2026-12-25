import {
  CANDLE_INTERVAL_MS,
  candleSchema,
  getInstrument,
  type Candle,
  type Tick,
} from '@coin/shared';
import { z } from 'zod';
import { toInternalSymbol, type BinanceMarket } from './symbol-map.js';

const decimalString = z.string().regex(/^\d+(\.\d+)?$/);

/** Mensaje `bookTicker` dentro de un stream combinado. */
const bookTickerMessageSchema = z.object({
  stream: z.string(),
  data: z.object({
    s: z.string().min(1),
    b: decimalString,
    a: decimalString,
  }),
});

/** Mensaje `kline_1m` dentro de un stream combinado. Solo los campos que se usan. */
const klineMessageSchema = z.object({
  stream: z.string(),
  data: z.object({
    e: z.literal('kline'),
    s: z.string().min(1),
    k: z.object({
      t: z.number().int().nonnegative(),
      i: z.literal('1m'),
      o: decimalString,
      h: decimalString,
      l: decimalString,
      c: decimalString,
      v: decimalString,
      /** `true` cuando Binance da el minuto por cerrado. */
      x: z.boolean(),
    }),
  }),
});

export type RejectReason = 'invalid_json' | 'invalid_shape' | 'unknown_symbol' | 'invalid_price';

export type NormalizeResult = { ok: true; tick: Tick } | { ok: false; reason: RejectReason };

export type NormalizeKlineResult =
  { ok: true; candle: Candle; final: boolean } | { ok: false; reason: RejectReason };

/** Redondea a `decimals` decimales. Lo usan el normalizador y el historial de klines. */
export function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Convierte un mensaje crudo de Binance al tick común. Nunca lanza: lo que no cumple se rechaza.
 * `last` es el punto medio entre bid y ask. `ts` es siempre la hora de recepción en este
 * servicio, nunca la del proveedor: así un desfase de reloj con Binance no hace que el motor
 * tome por viejo un precio vigente.
 */
export function normalizeBookTicker(
  market: BinanceMarket,
  raw: string,
  receivedAt: number,
): NormalizeResult {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, reason: 'invalid_json' };
  }
  const parsed = bookTickerMessageSchema.safeParse(json);
  if (!parsed.success) return { ok: false, reason: 'invalid_shape' };

  const { s, b, a } = parsed.data.data;
  const symbol = toInternalSymbol(market, s);
  if (!symbol) return { ok: false, reason: 'unknown_symbol' };

  const { pricePrecision } = getInstrument(symbol);
  const bid = roundTo(Number(b), pricePrecision);
  const ask = roundTo(Number(a), pricePrecision);
  if (!(bid > 0) || !(ask >= bid) || !Number.isFinite(ask)) {
    return { ok: false, reason: 'invalid_price' };
  }
  const last = Math.min(Math.max(roundTo((bid + ask) / 2, pricePrecision), bid), ask);

  return { ok: true, tick: { symbol, bid, ask, last, ts: receivedAt } };
}

/**
 * Convierte un mensaje `kline_1m` de Binance en la vela de 1m del contrato, con su volumen. Nunca
 * lanza. El OHLC del kline es de operaciones, no el punto medio: solo se usa si el minuto no tuvo
 * ningún tick.
 */
export function normalizeKline(market: BinanceMarket, raw: string): NormalizeKlineResult {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, reason: 'invalid_json' };
  }
  const parsed = klineMessageSchema.safeParse(json);
  if (!parsed.success) return { ok: false, reason: 'invalid_shape' };

  const { s, k } = parsed.data.data;
  const symbol = toInternalSymbol(market, s);
  if (!symbol) return { ok: false, reason: 'unknown_symbol' };
  if (k.t % CANDLE_INTERVAL_MS['1m'] !== 0) return { ok: false, reason: 'invalid_shape' };

  const { pricePrecision } = getInstrument(symbol);
  const price = (value: string) => roundTo(Number(value), pricePrecision);
  const candle = candleSchema.safeParse({
    symbol,
    interval: '1m',
    openTime: k.t,
    open: price(k.o),
    high: price(k.h),
    low: price(k.l),
    close: price(k.c),
    volume: Number(k.v),
  });
  if (!candle.success) return { ok: false, reason: 'invalid_price' };
  return { ok: true, candle: candle.data, final: k.x };
}
