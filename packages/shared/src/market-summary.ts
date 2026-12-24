import { z } from 'zod';
import { symbolSchema } from './instrument.js';
import { moneySchema, priceSchema, timestampSchema } from './primitives.js';

/**
 * Resumen de 24 h de todos los símbolos en una sola petición, para la lista de Seguimiento. Ruta
 * del servidor `market-data`; el navegador la llama como `/market/summary` (ADR-0007). Sin
 * parámetros y sin sesión.
 */
export const MARKET_SUMMARY_PATH = '/summary';

/** Velas de 15 min en 24 h (96) más la vela en curso. */
export const MARKET_SUMMARY_MAX_CLOSES = 97;

/**
 * Últimas 24 h de un símbolo. Todo sale de sus velas de 15 min, las mismas de la gráfica: desde la
 * de hace 24 h hasta la vela en curso. Si al historial le faltan velas, solo cuentan las que hay.
 */
export const symbolSummarySchema = z
  .object({
    symbol: symbolSchema,
    /**
     * Apertura de la vela más vieja del período. El cambio de 24 h no viaja: el cliente lo calcula
     * contra el precio en vivo, para que se mueva con él.
     */
    open24h: priceSchema,
    high24h: priceSchema,
    low24h: priceSchema,
    /** Aproximado: suma de volumen × cierre de cada vela. La interfaz lo muestra con "≈". */
    volumeUsd24h: moneySchema.nonnegative(),
    /** Cierres para la mini-gráfica, del más viejo al más nuevo. */
    closes: z.array(priceSchema).min(1).max(MARKET_SUMMARY_MAX_CLOSES),
  })
  .refine(
    (s) => [s.open24h, ...s.closes].every((price) => price >= s.low24h && price <= s.high24h),
    { message: 'high24h y low24h deben contener a open24h y a todos los closes' },
  );
export type SymbolSummary = z.infer<typeof symbolSummarySchema>;

/** Respuesta de `GET /summary`. */
export const marketSummaryResponseSchema = z.object({
  /** Momento del cálculo. El servidor puede reusar el resultado unos segundos. */
  ts: timestampSchema,
  /** Uno por símbolo, sin repetir. Un símbolo sin velas no viene. */
  symbols: z
    .array(symbolSummarySchema)
    .refine((list) => new Set(list.map((item) => item.symbol)).size === list.length, {
      message: 'Un símbolo no puede venir dos veces',
    }),
});
export type MarketSummaryResponse = z.infer<typeof marketSummaryResponseSchema>;
