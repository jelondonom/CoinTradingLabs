/** Corre `verify-balances.sql`, la misma consulta que en staging corre `psql`. */
import { readFileSync } from 'node:fs';
import type { Db, Tx } from '../../apps/api/src/db/prisma.js';

/** `expected` en `null` es un dato, no una comprobación. */
export type BalanceCheck = { check: string; found: bigint; expected: bigint | null };

export function checkBalances(db: Db | Tx): Promise<BalanceCheck[]> {
  const sql = readFileSync(new URL('./verify-balances.sql', import.meta.url), 'utf8');
  return db.$queryRawUnsafe<BalanceCheck[]>(sql);
}
