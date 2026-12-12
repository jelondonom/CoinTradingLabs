import type { AccountView } from '@coin/shared';
import { useMemo } from 'react';
import { useAccountStore } from '../../stores/account-store.js';
import { useMarketStore } from '../../stores/market-store.js';
import { liveAccount } from '../positions/valuation.js';

/**
 * La cuenta del servidor con el patrimonio y el P&L no realizado recalculados con el `bid` vivo,
 * como apoyo visual (P1 del Gerente, 2026-12-12; ADR-0004). El saldo y el P&L realizado quedan tal
 * cual. Cada `account.update` o `position.update` trae los datos nuevos del servidor, y el cálculo
 * vuelve a partir de ellos. `null` hasta el primer dato.
 */
export function useLiveAccount(): AccountView | null {
  const account = useAccountStore((state) => state.account);
  const positions = useAccountStore((state) => state.positions);
  // Dos selectores de un número cada uno: un objeto nuevo en cada tick volvería a dibujar sin fin.
  const equity = useMarketStore((market) =>
    account
      ? liveAccount(account.balance, positions, (symbol) => market.ticks[symbol]?.bid).equity
      : undefined,
  );
  const unrealizedPnl = useMarketStore((market) =>
    account
      ? liveAccount(account.balance, positions, (symbol) => market.ticks[symbol]?.bid).unrealizedPnl
      : undefined,
  );
  return useMemo(
    () =>
      account && equity !== undefined && unrealizedPnl !== undefined
        ? { ...account, equity, unrealizedPnl }
        : account,
    [account, equity, unrealizedPnl],
  );
}
