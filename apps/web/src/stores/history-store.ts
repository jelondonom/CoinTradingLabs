import type { Order, OrdersResponse } from '@coin/shared';
import { create } from 'zustand';
import type { ApiFailure, ApiResult } from '../lib/api/api-client.js';
import { mergeOrders } from '../features/positions/history.js';

/** Pide una página de `GET /orders`; sin cursor, la primera. */
export type FetchOrdersPage = (cursor: string | undefined) => Promise<ApiResult<OrdersResponse>>;

type PageStatus = 'idle' | 'loading' | 'ready' | 'error';

type HistoryState = {
  /** Las órdenes de las páginas pedidas y las que llegaron por el WS, sin repetir. */
  orders: Order[];
  /** Cursor de la página siguiente (D-26); `null` si no hay más. */
  nextCursor: string | null;
  /** La primera página. */
  status: PageStatus;
  /** "Ver más". */
  moreStatus: Exclude<PageStatus, 'ready'>;
  /** La última falla. La de la primera página sigue mientras se reintenta: el aviso no se quita y se pone. */
  failure: ApiFailure | null;
  /** Pide la primera página, una sola vez (o de nuevo si falló). */
  loadFirst: (fetchPage: FetchOrdersPage) => Promise<void>;
  loadMore: (fetchPage: FetchOrdersPage) => Promise<void>;
  /** Una orden del WS de cuenta. */
  absorb: (order: Order) => void;
  /** Al salir o al vencer la sesión. */
  reset: () => void;
};

const INITIAL: Pick<HistoryState, 'orders' | 'nextCursor' | 'status' | 'moreStatus' | 'failure'> = {
  orders: [],
  nextCursor: null,
  status: 'idle',
  moreStatus: 'idle',
  failure: null,
};

/** Sube con cada `reset`: la respuesta de una sesión anterior se descarta. */
let generation = 0;

/**
 * Historial de órdenes (P5). Guarda también las órdenes del WS de cuenta desde el ingreso: así no
 * queda un hueco entre la primera página y las órdenes nuevas, aunque sean más de 50.
 */
export const useHistoryStore = create<HistoryState>((set, get) => ({
  ...INITIAL,
  loadFirst: async (fetchPage) => {
    const { status } = get();
    if (status === 'loading' || status === 'ready') return;
    const mine = generation;
    set({ status: 'loading' });
    const result = await fetchPage(undefined);
    if (mine !== generation) return;
    if (result.ok) {
      set({
        orders: mergeOrders(get().orders, result.data.orders),
        nextCursor: result.data.nextCursor,
        status: 'ready',
        failure: null,
      });
    } else {
      set({ status: 'error', failure: result.failure });
    }
  },
  loadMore: async (fetchPage) => {
    const { nextCursor, moreStatus } = get();
    if (nextCursor === null || moreStatus === 'loading') return;
    const mine = generation;
    set({ moreStatus: 'loading', failure: null });
    const result = await fetchPage(nextCursor);
    if (mine !== generation) return;
    if (result.ok) {
      set({
        orders: mergeOrders(get().orders, result.data.orders),
        nextCursor: result.data.nextCursor,
        moreStatus: 'idle',
      });
    } else {
      set({ moreStatus: 'error', failure: result.failure });
    }
  },
  absorb: (order) => set({ orders: mergeOrders([order], get().orders) }),
  reset: () => {
    generation += 1;
    set(INITIAL);
  },
}));
