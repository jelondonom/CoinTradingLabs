import type { InstrumentSymbol, MarketSummaryResponse, SymbolSummary } from '@coin/shared';
import { create } from 'zustand';
import type { ApiFailure, ApiResult } from '../lib/api/api-client.js';

/** Pide `GET /market/summary`. */
export type FetchMarketSummary = () => Promise<ApiResult<MarketSummaryResponse>>;

type MarketSummaryState = {
  /** Últimas 24 h por símbolo, de la última respuesta buena. Un símbolo sin velas no está. */
  summaries: Partial<Record<InstrumentSymbol, SymbolSummary>>;
  /** Momento del cálculo en el servidor (ms); `null` si aún no llega ninguna respuesta buena. */
  ts: number | null;
  /** La última falla; `null` si la última respuesta fue buena. */
  failure: ApiFailure | null;
  loading: boolean;
  /** Cuándo empezó el último pedido (ms, reloj del cliente); `null` si nunca se pidió. */
  requestedAt: number | null;
  /** Pide el resumen. Si ya hay un pedido en camino, no hace nada. */
  load: (fetchSummary: FetchMarketSummary, now?: number) => Promise<void>;
};

/**
 * Resumen de 24 h de los 31 símbolos (contrato 2.2). Es público: no se borra al salir de la sesión.
 * Si un pedido falla, se conserva el último resumen; `ts` dice de cuándo es.
 */
export const useMarketSummaryStore = create<MarketSummaryState>((set, get) => ({
  summaries: {},
  ts: null,
  failure: null,
  loading: false,
  requestedAt: null,
  load: async (fetchSummary, now = Date.now()) => {
    if (get().loading) return;
    set({ loading: true, requestedAt: now });
    const result = await fetchSummary();
    if (result.ok) {
      const { ts, symbols } = result.data;
      set({
        summaries: Object.fromEntries(symbols.map((summary) => [summary.symbol, summary])),
        ts,
        failure: null,
        loading: false,
      });
    } else if (result.failure.kind === 'aborted') {
      set({ loading: false });
    } else {
      set({ failure: result.failure, loading: false });
    }
  },
}));
