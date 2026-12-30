import type { Position } from '@coin/shared';

/** Posición de ejemplo: 0,0212 BTCUSD, lo que se recibe por 1.000 USD a 47.166,98. */
export function aPosition(overrides: Partial<Position> = {}): Position {
  return {
    id: '6f9c1d2e-0000-4000-8000-000000000101',
    accountId: '6f9c1d2e-0000-4000-8000-000000000001',
    symbol: 'BTCUSD',
    side: 'long',
    quantity: 0.0212,
    avgEntryPrice: 47_166.98,
    marketPrice: 47_166.98,
    unrealizedPnl: 0,
    realizedPnl: 0,
    stopLoss: null,
    takeProfit: null,
    openedAt: 1,
    updatedAt: 2,
    ...overrides,
  };
}
