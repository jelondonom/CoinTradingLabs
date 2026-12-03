import { z } from 'zod';
import { candleIntervalSchema, candleSchema } from './candle.js';
import { symbolSchema } from './instrument.js';
import { timestampSchema } from './primitives.js';
import { tickSchema } from './tick.js';
import { wsErrorSchema, wsPingSchema, wsPongSchema } from './ws-common.js';

/** WebSocket público de mercado. Lo sirve `apps/market-data`. */
export const WS_MARKET_PATH = '/ws/market';

const symbolListSchema = z.array(symbolSchema).min(1);

export const marketClientMessageSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('subscribe'),
      /** Se suman a los ya suscritos. */
      symbols: symbolListSchema,
      /**
       * Si se indica, además de ticks se reciben las velas de ese intervalo, y este `subscribe`
       * fija de qué símbolos: solo los de `candleSymbols` o, sin él, todos los suscritos en cada
       * momento (como en v2, incluidos los que se sumen después). Sin `candleInterval`, las velas
       * siguen como estaban. Un símbolo dado de baja con `unsubscribe` deja de recibir ticks y
       * velas, y sale también de `candleSymbols`. Si así `candleSymbols` queda vacía, no llegan
       * velas hasta otro `subscribe` con `candleInterval`: no vuelve a "todos".
       */
      candleInterval: candleIntervalSchema.optional(),
      /**
       * Contrato 2.1 (D-26): velas solo de estos símbolos, por ejemplo el de la gráfica, para no
       * recibir las de toda la lista. Exige `candleInterval` y cada símbolo debe estar en `symbols`.
       */
      candleSymbols: symbolListSchema.optional(),
    })
    .refine((m) => m.candleSymbols === undefined || m.candleInterval !== undefined, {
      message: 'candleSymbols exige candleInterval',
      path: ['candleSymbols'],
    })
    .refine((m) => (m.candleSymbols ?? []).every((symbol) => m.symbols.includes(symbol)), {
      message: 'Cada símbolo de candleSymbols debe estar en symbols',
      path: ['candleSymbols'],
    }),
  z.object({ type: z.literal('unsubscribe'), symbols: symbolListSchema }),
  wsPingSchema,
]);
export type MarketClientMessage = z.infer<typeof marketClientMessageSchema>;

/**
 * Estado del precio de un símbolo. `stale: true` significa que el último tick está desactualizado
 * porque el proveedor dejó de enviar precios. El umbral por símbolo es `staleAfterMs(symbol)`.
 */
export const symbolStatusSchema = z.object({
  symbol: symbolSchema,
  stale: z.boolean(),
  /**
   * Se puede operar. Todos los símbolos operan 24/7 (D-05): un símbolo está cerrado solo si está
   * deshabilitado o su precio está obsoleto. Sin calendario de bolsa en V0.1.
   */
  marketOpen: z.boolean(),
  /** Momento en que cambió el estado. */
  ts: timestampSchema,
});
export type SymbolStatus = z.infer<typeof symbolStatusSchema>;

export const marketServerMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('tick'), data: tickSchema }),
  z.object({ type: z.literal('candle'), data: candleSchema }),
  /** Se envía por cada símbolo al suscribirse y cada vez que su estado cambia. */
  z.object({ type: z.literal('status'), data: symbolStatusSchema }),
  /** Confirma la lista completa de símbolos suscritos tras un subscribe o unsubscribe. */
  z.object({ type: z.literal('subscribed'), symbols: z.array(symbolSchema) }),
  wsPongSchema,
  wsErrorSchema,
]);
export type MarketServerMessage = z.infer<typeof marketServerMessageSchema>;
