import type { InstrumentSymbol, SymbolStatus, Tick } from '@coin/shared';
import { create } from 'zustand';

export type ConnectionStatus = 'connecting' | 'live' | 'reconnecting';

type MarketState = {
  connection: ConnectionStatus;
  ticks: Partial<Record<InstrumentSymbol, Tick>>;
  stale: Partial<Record<InstrumentSymbol, boolean>>;
  /** `marketOpen` del último `status` de cada símbolo (D-05). Sin `status`, se supone abierto. */
  marketOpen: Partial<Record<InstrumentSymbol, boolean>>;
  /**
   * Hora de llegada del último tick de cada símbolo, con el reloj del cliente: el reloj de un
   * celular puede estar corrido respecto al `ts` del servidor.
   */
  receivedAt: Partial<Record<InstrumentSymbol, number>>;
  /** Hora del cliente que avanza cada segundo solo mientras no hay conexión (D-29). */
  clock: number;
  setConnection: (connection: ConnectionStatus) => void;
  /** Aplica un lote de ticks en una sola actualización. `now` es la hora de llegada. */
  applyTicks: (batch: readonly Tick[], now?: number) => void;
  /** Guarda `stale` y `marketOpen` de un mensaje `status`. */
  setStatus: (status: Pick<SymbolStatus, 'symbol' | 'stale' | 'marketOpen'>) => void;
  setClock: (now: number) => void;
};

export const useMarketStore = create<MarketState>((set) => ({
  connection: 'connecting',
  ticks: {},
  stale: {},
  marketOpen: {},
  receivedAt: {},
  clock: 0,
  setConnection: (connection) => set({ connection }),
  applyTicks: (batch, now = Date.now()) =>
    set((state) => {
      if (batch.length === 0) return state;
      const ticks = { ...state.ticks };
      const receivedAt = { ...state.receivedAt };
      for (const tick of batch) {
        ticks[tick.symbol] = tick;
        receivedAt[tick.symbol] = now;
      }
      return { ticks, receivedAt };
    }),
  setStatus: ({ symbol, stale, marketOpen }) =>
    set((state) => ({
      stale: { ...state.stale, [symbol]: stale },
      marketOpen: { ...state.marketOpen, [symbol]: marketOpen },
    })),
  setClock: (clock) => set({ clock }),
}));
