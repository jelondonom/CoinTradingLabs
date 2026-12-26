import { staleAfterMs, type InstrumentSymbol } from '@coin/shared';
import type { MessageKey } from '../../i18n/index.js';

/** Estado de un símbolo en `data-state` (D-05; `docs/qa/data-testid.md`). */
export type SymbolState = 'live' | 'stale' | 'no-price' | 'unavailable';

/** Aviso visible de cada estado; `live` y `no-price` no llevan aviso. */
export const STATE_NOTICE: Record<SymbolState, MessageKey | null> = {
  live: null,
  'no-price': null,
  stale: 'symbols.stale',
  unavailable: 'symbols.unavailable',
};

export type SymbolStateInput = {
  symbol: InstrumentSymbol;
  /** Llegó al menos un tick. */
  hasTick: boolean;
  /** `stale` del último `status` del servidor. */
  stale: boolean;
  /** `marketOpen` del último `status`; sin `status`, `true`. */
  marketOpen: boolean;
  /** Hay conexión con market-data. */
  connected: boolean;
  /** Milisegundos desde la llegada del último tick, con el reloj del cliente. */
  msSinceTick: number;
};

/**
 * Estado del símbolo, en este orden:
 * 1. sin ningún tick no hay precio que mostrar: `no-price`;
 * 2. el servidor lo marca obsoleto: `stale`;
 * 3. el servidor lo marca cerrado sin estar obsoleto (deshabilitado, M3): `unavailable`;
 * 4. sin conexión, el último tick ya superó `staleAfterMs(symbol)` (D-29): `stale`;
 * 5. si no, `live`.
 */
export function symbolState(input: SymbolStateInput): SymbolState {
  if (!input.hasTick) return 'no-price';
  if (input.stale) return 'stale';
  if (!input.marketOpen) return 'unavailable';
  if (!input.connected && input.msSinceTick > staleAfterMs(input.symbol)) return 'stale';
  return 'live';
}

/** Lo que `symbolStateIn` lee del store de mercado. */
export type MarketSnapshot = {
  connection: string;
  ticks: Partial<Record<InstrumentSymbol, unknown>>;
  stale: Partial<Record<InstrumentSymbol, boolean>>;
  marketOpen: Partial<Record<InstrumentSymbol, boolean>>;
  receivedAt: Partial<Record<InstrumentSymbol, number>>;
  clock: number;
};

/** `symbolState` con los datos del store de mercado, para usarlo en un selector. */
export function symbolStateIn(market: MarketSnapshot, symbol: InstrumentSymbol): SymbolState {
  return symbolState({
    symbol,
    hasTick: market.ticks[symbol] !== undefined,
    stale: market.stale[symbol] === true,
    marketOpen: market.marketOpen[symbol] !== false,
    connected: market.connection === 'live',
    msSinceTick: market.clock - (market.receivedAt[symbol] ?? market.clock),
  });
}
