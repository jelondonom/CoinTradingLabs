/**
 * Comprobación en la base después de `orders-burst.js`: que la ráfaga no duplicó órdenes ni
 * descuadró el libro. Lee el resumen de k6 (`--summary-export`) y la base `coin_qa_load`.
 *
 *   pnpm --filter @coin/api exec tsx ../../tests/load/verify-orders.ts <ruta>/orders-burst.json
 *
 * Comprueba:
 * - órdenes en la base = respuestas 201 de k6: los reintentos (200) no crearon nada;
 * - un fill por cada orden ejecutada y ninguno sin orden ejecutada;
 * - por cuenta, la suma de `ledger_entries` es el saldo y ningún `balance_after` es negativo;
 * - por cuenta y símbolo, a lo sumo una posición abierta, con la cantidad neta de sus fills.
 *
 * Sale con código 1 si algo no cuadra.
 */
import { readFileSync } from 'node:fs';
import { createDb } from '../../apps/api/src/db/prisma.js';
import { assertLocal, loadDatabaseUrl } from './load-env.js';

const summaryPath = process.argv[2];
if (!summaryPath) throw new Error('Falta la ruta del resumen de k6 (--summary-export).');
const summary = JSON.parse(readFileSync(summaryPath, 'utf8')) as {
  metrics: Record<string, { count?: number } | undefined>;
};
const createdMetric = summary.metrics.orders_created?.count;
if (createdMetric === undefined) {
  throw new Error(`${summaryPath} no trae orders_created: ¿es el resumen de orders-burst.js?`);
}
const createdByK6 = createdMetric;

const databaseUrl = loadDatabaseUrl();
assertLocal(databaseUrl);
const db = createDb(databaseUrl);
const failures: string[] = [];

function expectEqual(label: string, actual: bigint | number, expected: bigint | number): void {
  const ok = BigInt(actual) === BigInt(expected);
  console.log(`${ok ? 'OK ' : 'MAL'} ${label}: ${actual} (esperado ${expected})`);
  if (!ok) failures.push(label);
}

try {
  const [orders] = await db.$queryRaw<{ total: bigint; filled: bigint }[]>`
    SELECT count(*) AS total, count(*) FILTER (WHERE status = 'filled') AS filled FROM orders`;
  const [fills] = await db.$queryRaw<{ total: bigint; orphan: bigint }[]>`
    SELECT count(*) AS total,
           count(*) FILTER (WHERE o.status IS DISTINCT FROM 'filled') AS orphan
    FROM fills f LEFT JOIN orders o ON o.id = f.order_id`;
  expectEqual('órdenes en la base = respuestas 201 de k6', orders!.total, createdByK6);
  expectEqual('fills = órdenes ejecutadas', fills!.total, orders!.filled);
  expectEqual('fills sin orden ejecutada', fills!.orphan, 0);

  const [ledger] = await db.$queryRaw<{ mismatched: bigint; negative: bigint; accounts: bigint }[]>`
    WITH sums AS (
      SELECT a.id, a.balance, coalesce(sum(l.amount), 0) AS total,
             coalesce(min(l.balance_after), 0) AS lowest
      FROM accounts a LEFT JOIN ledger_entries l ON l.account_id = a.id
      GROUP BY a.id, a.balance
    )
    SELECT count(*) FILTER (WHERE total <> balance) AS mismatched,
           count(*) FILTER (WHERE lowest < 0) AS negative,
           count(*) AS accounts
    FROM sums`;
  console.log(`    cuentas revisadas: ${ledger!.accounts}`);
  expectEqual('cuentas con ledger distinto del saldo', ledger!.mismatched, 0);
  expectEqual('cuentas con algún balance_after negativo', ledger!.negative, 0);

  const [positions] = await db.$queryRaw<{ multiple: bigint; mismatched: bigint }[]>`
    WITH net AS (
      SELECT account_id, symbol,
             sum(CASE WHEN side = 'buy' THEN quantity ELSE -quantity END) AS quantity
      FROM fills GROUP BY account_id, symbol
    ), open AS (
      SELECT account_id, symbol, count(*) AS n, sum(quantity) AS quantity
      FROM positions WHERE closed_at IS NULL GROUP BY account_id, symbol
    )
    SELECT count(*) FILTER (WHERE coalesce(o.n, 0) > 1) AS multiple,
           count(*) FILTER (WHERE coalesce(o.quantity, 0) <> n.quantity) AS mismatched
    FROM net n LEFT JOIN open o USING (account_id, symbol)`;
  expectEqual('cuenta y símbolo con más de una posición abierta', positions!.multiple, 0);
  expectEqual('posiciones distintas de la cantidad neta de sus fills', positions!.mismatched, 0);
} finally {
  await db.$disconnect();
}

if (failures.length > 0) {
  console.error(`No cuadra: ${failures.join('; ')}`);
  process.exit(1);
}
console.log('Todo cuadra.');
