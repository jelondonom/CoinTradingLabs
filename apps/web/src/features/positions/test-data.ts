import type { Order, Position } from '@coin/shared';

/** Posición del boceto: 0,02334 BTCUSD comprados a 42.828,10 (pagados 999,61 USD). */
export function btcPosition(overrides: Partial<Position> = {}): Position {
  return {
    id: '6f9c1d2e-0000-4000-8000-0000000000b1',
    accountId: '6f9c1d2e-0000-4000-8000-000000000002',
    symbol: 'BTCUSD',
    side: 'long',
    quantity: 0.02334,
    avgEntryPrice: 42_828.1,
    // redondear(0,02334 × 43.371,40) = 1.012,29; 1.012,29 − 999,61 = 12,68
    marketPrice: 43_371.4,
    unrealizedPnl: 12.68,
    realizedPnl: 0,
    stopLoss: null,
    takeProfit: null,
    openedAt: 1_000,
    updatedAt: 1_000,
    ...overrides,
  };
}

/** 4 AAPL a 346,93 (pagados 1.387,72), valorados a 344,88: −8,20. */
export function aaplPosition(overrides: Partial<Position> = {}): Position {
  return {
    id: '6f9c1d2e-0000-4000-8000-0000000000a1',
    accountId: '6f9c1d2e-0000-4000-8000-000000000002',
    symbol: 'AAPL',
    side: 'long',
    quantity: 4,
    avgEntryPrice: 346.93,
    marketPrice: 344.88,
    unrealizedPnl: -8.2,
    realizedPnl: 0,
    stopLoss: null,
    takeProfit: null,
    openedAt: 500,
    updatedAt: 500,
    ...overrides,
  };
}

let n = 0;

/** Una orden ejecutada; `overrides` cambia lo que haga falta. */
export function anOrder(overrides: Partial<Order> = {}): Order {
  n += 1;
  return {
    id: `6f9c1d2e-0000-4000-8000-${String(n).padStart(12, '0')}`,
    accountId: '6f9c1d2e-0000-4000-8000-000000000002',
    clientOrderId: null,
    symbol: 'BTCUSD',
    side: 'buy',
    type: 'market',
    quantity: 0.02334,
    amountUsd: 1000,
    status: 'filled',
    filledPrice: 42_828.1,
    rejectReason: null,
    trigger: null,
    triggerPrice: null,
    createdAt: 1_000,
    filledAt: 1_000,
    ...overrides,
  };
}
