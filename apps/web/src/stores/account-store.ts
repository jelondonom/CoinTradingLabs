import {
  ORDERS_DEFAULT_LIMIT,
  type AccountResponse,
  type AccountServerMessage,
  type AccountView,
  type Order,
  type Position,
} from '@coin/shared';
import { create } from 'zustand';
import type { SocketState } from '../lib/ws/market-socket.js';

/** `idle`: sin sesión, el WS de cuenta no está abierto. */
export type AccountConnection = 'idle' | SocketState;

type AccountState = {
  /** Saldo, equity y P&L tal como los manda el servidor. `null` hasta el primer dato. */
  account: AccountView | null;
  /** Posiciones abiertas. */
  positions: Position[];
  /** Órdenes recientes, de la más nueva a la más antigua (como mucho `ORDERS_DEFAULT_LIMIT`). */
  orders: Order[];
  connection: AccountConnection;
  /** Ya llegó un `account.snapshot`: desde ahí manda el WS y no el `GET /account` del arranque. */
  hasSnapshot: boolean;
  /** `GET /account`: llena la barra mientras llega el snapshot. */
  loadAccount: (response: AccountResponse) => void;
  applyMessage: (message: AccountServerMessage) => void;
  setConnection: (connection: AccountConnection) => void;
  /** Al salir o al vencer la sesión. */
  reset: () => void;
};

function upsertPosition(positions: Position[], position: Position): Position[] {
  const index = positions.findIndex((current) => current.id === position.id);
  if (index === -1) return [...positions, position];
  return positions.map((current, i) => (i === index ? position : current));
}

function addOrder(orders: Order[], order: Order): Order[] {
  return [order, ...orders.filter((current) => current.id !== order.id)].slice(
    0,
    ORDERS_DEFAULT_LIMIT,
  );
}

/**
 * Estado de la cuenta en el cliente. Solo guarda lo que manda el servidor: ningún saldo ni P&L se
 * calcula aquí (el servidor es la fuente de verdad).
 */
export const useAccountStore = create<AccountState>((set, get) => ({
  account: null,
  positions: [],
  orders: [],
  connection: 'idle',
  hasSnapshot: false,
  loadAccount: (response) => {
    if (get().hasSnapshot) return;
    set({ account: response.account, positions: response.positions });
  },
  applyMessage: (message) => {
    switch (message.type) {
      case 'account.snapshot':
        set({
          account: message.account,
          positions: message.positions,
          orders: message.orders.slice(0, ORDERS_DEFAULT_LIMIT),
          hasSnapshot: true,
        });
        return;
      case 'account.update':
        set({ account: message.data });
        return;
      case 'order.filled':
      case 'order.rejected':
        set({ orders: addOrder(get().orders, message.data) });
        return;
      case 'position.update':
        set({ positions: upsertPosition(get().positions, message.data) });
        return;
      case 'position.closed':
        set({ positions: get().positions.filter((p) => p.id !== message.positionId) });
        return;
      default:
        return;
    }
  },
  setConnection: (connection) => set({ connection }),
  reset: () =>
    set({ account: null, positions: [], orders: [], connection: 'idle', hasSnapshot: false }),
}));
