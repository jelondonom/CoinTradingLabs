import type { AccountView } from '@coin/shared';

/** Cuenta de ejemplo, con los datos del boceto. */
export function anAccount(overrides: Partial<AccountView> = {}): AccountView {
  return {
    id: '6f9c1d2e-0000-4000-8000-000000000001',
    currency: 'USD',
    initialBalance: 100_000,
    balance: 100_189.01,
    equity: 100_189.01,
    leverage: 1,
    realizedPnl: 189.01,
    unrealizedPnl: 0,
    createdAt: 1,
    updatedAt: 2,
    ...overrides,
  };
}
