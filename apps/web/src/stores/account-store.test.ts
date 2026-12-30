import type { AccountView, Order, Position } from '@coin/shared';
import { ORDERS_DEFAULT_LIMIT } from '@coin/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { useAccountStore } from './account-store.js';

const id = (n: number) => `6f9c1d2e-0000-4000-8000-${String(n).padStart(12, '0')}`;

function account(overrides: Partial<AccountView> = {}): AccountView {
  return {
    id: id(1),
    currency: 'USD',
    initialBalance: 100_000,
    balance: 99_000,
    equity: 100_010,
    leverage: 1,
    realizedPnl: 0,
    unrealizedPnl: 10,
    createdAt: 1,
    updatedAt: 2,
    ...overrides,
  };
}

function position(n: number, overrides: Partial<Position> = {}): Position {
  return {
    id: id(100 + n),
    accountId: id(1),
    symbol: 'BTCUSD',
    side: 'long',
    quantity: 0.01,
    avgEntryPrice: 100_000,
    marketPrice: 101_000,
    unrealizedPnl: 10,
    realizedPnl: 0,
    stopLoss: null,
    takeProfit: null,
    openedAt: 1,
    updatedAt: 2,
    ...overrides,
  };
}

function order(n: number, overrides: Partial<Order> = {}): Order {
  return {
    id: id(200 + n),
    accountId: id(1),
    clientOrderId: id(300 + n),
    symbol: 'BTCUSD',
    side: 'buy',
    type: 'market',
    quantity: 0.01,
    amountUsd: null,
    status: 'filled',
    filledPrice: 100_000,
    rejectReason: null,
    trigger: null,
    triggerPrice: null,
    createdAt: n,
    filledAt: n,
    ...overrides,
  };
}

const store = () => useAccountStore.getState();

describe('account-store', () => {
  beforeEach(() => {
    useAccountStore.setState(useAccountStore.getInitialState(), true);
  });

  it('arranca sin cuenta y sin conexión', () => {
    expect(store().account).toBeNull();
    expect(store().connection).toBe('idle');
  });

  it('el snapshot reemplaza cuenta, posiciones y órdenes', () => {
    store().applyMessage({ type: 'position.update', data: position(9) });
    store().applyMessage({
      type: 'account.snapshot',
      account: account(),
      positions: [position(1)],
      orders: [order(2), order(1)],
    });
    expect(store().account?.equity).toBe(100_010);
    expect(store().positions.map((p) => p.id)).toEqual([id(101)]);
    expect(store().orders.map((o) => o.id)).toEqual([id(202), id(201)]);
  });

  it('GET /account llena la barra solo hasta que llega el snapshot', () => {
    store().loadAccount({ account: account({ balance: 1 }), positions: [] });
    expect(store().account?.balance).toBe(1);
    store().applyMessage({
      type: 'account.snapshot',
      account: account({ balance: 2 }),
      positions: [],
      orders: [],
    });
    store().loadAccount({ account: account({ balance: 3 }), positions: [] });
    expect(store().account?.balance).toBe(2);
  });

  it('account.update reemplaza la cuenta', () => {
    store().applyMessage({ type: 'account.update', data: account({ realizedPnl: 12.5 }) });
    expect(store().account?.realizedPnl).toBe(12.5);
  });

  it('order.filled y order.rejected van primero, sin repetir el id y con tope', () => {
    store().applyMessage({
      type: 'account.snapshot',
      account: account(),
      positions: [],
      orders: Array.from({ length: ORDERS_DEFAULT_LIMIT }, (_, i) =>
        order(ORDERS_DEFAULT_LIMIT - i),
      ),
    });
    store().applyMessage({
      type: 'order.rejected',
      data: order(99, { status: 'rejected', rejectReason: 'below_minimum', filledPrice: null }),
    });
    store().applyMessage({ type: 'order.filled', data: order(99) });
    const { orders } = store();
    expect(orders).toHaveLength(ORDERS_DEFAULT_LIMIT);
    expect(orders[0]?.id).toBe(id(299));
    expect(orders[0]?.status).toBe('filled');
    expect(orders.filter((o) => o.id === id(299))).toHaveLength(1);
  });

  it('position.update agrega o actualiza; position.closed la quita', () => {
    store().applyMessage({ type: 'position.update', data: position(1) });
    store().applyMessage({ type: 'position.update', data: position(2, { symbol: 'AAPL' }) });
    store().applyMessage({ type: 'position.update', data: position(1, { quantity: 0.02 }) });
    expect(store().positions.map((p) => [p.id, p.quantity])).toEqual([
      [id(101), 0.02],
      [id(102), 0.01],
    ]);
    store().applyMessage({ type: 'position.closed', positionId: id(101) });
    expect(store().positions.map((p) => p.id)).toEqual([id(102)]);
  });

  it('reset deja todo como al arrancar', () => {
    store().applyMessage({
      type: 'account.snapshot',
      account: account(),
      positions: [position(1)],
      orders: [order(1)],
    });
    store().setConnection('open');
    store().reset();
    expect(store()).toMatchObject({
      account: null,
      positions: [],
      orders: [],
      connection: 'idle',
      hasSnapshot: false,
    });
  });
});
