/**
 * Comprobación en la base después de `orders-burst.js`: que la ráfaga no duplicó órdenes ni
 * descuadró el libro. Lee el resumen de k6 (`--summary-export`) y la base `coin_qa_load`.
 *
 *   pnpm --filter @coin/api exec tsx ../../tests/load/verify-orders.ts <ruta>/orders-burst.json
 *
 * Comprueba que las órdenes en la base sean las respuestas 201 de k6 (los reintentos, con 200, no crearon
 * nada) y que el libro cuadre (`verify-balances.sql`).
 *
 * Sale con código 1 si algo no cuadra.
 */
import { readFileSync } from 'node:fs';
import { createDb } from '../../apps/api/src/db/prisma.js';
import { checkBalances, type BalanceCheck } from './balances.js';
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
const createdByK6 = BigInt(createdMetric);

const databaseUrl = loadDatabaseUrl();
assertLocal(databaseUrl);
const db = createDb(databaseUrl);
const failures: string[] = [];

function report({ check, found, expected }: BalanceCheck): void {
  if (expected === null) return console.log(`    ${check}: ${found}`);
  const ok = found === expected;
  console.log(`${ok ? 'OK ' : 'MAL'} ${check}: ${found} (esperado ${expected})`);
  if (!ok) failures.push(check);
}

try {
  const checks = await checkBalances(db);
  checks.forEach(report);
  const orders = checks.find(({ check }) => check === 'órdenes en la base')!.found;
  report({ check: 'órdenes = respuestas 201 de k6', found: orders, expected: createdByK6 });
} finally {
  await db.$disconnect();
}

if (failures.length > 0) {
  console.error(`No cuadra: ${failures.join('; ')}`);
  process.exit(1);
}
console.log('Todo cuadra.');
