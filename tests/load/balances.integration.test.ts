/**
 * `verify-balances.sql` da todo en orden después de operar, y ve cada descuadre puesto a propósito. Sin
 * esto, un error en la consulta daría "todo cuadra" en staging. Base propia `coin_qa_balances`.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db, type Tx } from '../../apps/api/src/db/prisma.js';
import { seedInstruments } from '../../apps/api/src/db/seed-instruments.js';
import { createAccount } from '../../apps/api/src/modules/accounts/create-account.js';
import { generateEnrollmentCode } from '../../apps/api/src/modules/auth/enrollment-code.js';
import { MemoryTickSource } from '../../apps/api/src/modules/orders/tick-source.js';
import { prepareTestDatabase } from '../../apps/api/src/testing/test-database.js';
import { NOW, sessionHeaders, startApi, type Api } from '../security/api-harness.js';
import { checkBalances } from './balances.js';

const databaseUrl = await prepareTestDatabase('coin_qa_balances');

describe.skipIf(!databaseUrl)('el libro después de la carga', () => {
  let db: Db;
  let app: Api;

  /** Las comprobaciones que no dan, con lo que encontraron. */
  const wrong = async (client: Db | Tx = db) =>
    Object.fromEntries(
      (await checkBalances(client))
        .filter(({ expected, found }) => expected !== null && expected !== found)
        .map(({ check, found }) => [check, Number(found)]),
    );

  beforeAll(async () => {
    db = createDb(databaseUrl as string);
    await seedInstruments(db);
    const { id: competitionId } = await db.competition.create({
      data: {
        name: 'QA saldos',
        startsAt: new Date(NOW - 60_000),
        endsAt: new Date(NOW + 60 * 60_000),
        initialBalance: '100000.00',
      },
    });
    const ticks = new MemoryTickSource();
    ticks.set('BTCUSD', { bid: '60000.00', ask: '60010.00', ts: NOW });
    app = await startApi(db, ticks);
    for (const name of ['QA saldos 1', 'QA saldos 2']) {
      const { accountId, userId } = await createAccount(db, {
        competitionId,
        displayName: name,
        enrollmentCode: generateEnrollmentCode(),
        now: new Date(NOW),
      });
      for (const [side, quantity] of [
        ['buy', 0.01],
        ['sell', 0.004],
        // Rechazada: no tiene tanto. Es una orden sin fill.
        ['sell', 5],
      ]) {
        const response = await app.inject({
          method: 'POST',
          url: '/orders',
          headers: sessionHeaders(accountId, userId),
          payload: {
            symbol: 'BTCUSD',
            side,
            quantity,
            type: 'market',
            clientOrderId: randomUUID(),
          },
        });
        expect(response.statusCode, response.body).toBe(201);
      }
    }
  });

  afterAll(async () => {
    await app?.close();
    await db?.$disconnect();
  });

  it('operando normal, todo cuadra y cuenta todas las órdenes', async () => {
    expect(await wrong()).toEqual({});
    const found = new Map((await checkBalances(db)).map((row) => [row.check, Number(row.found)]));
    expect(found.get('órdenes en la base')).toBe(6);
    expect(found.get('cuentas revisadas')).toBe(2);
    expect(found.get('fills = órdenes ejecutadas')).toBe(4);
  });

  it.each([
    [
      'un saldo cambiado',
      `UPDATE accounts SET balance = balance + 0.01 WHERE id = (SELECT id FROM accounts LIMIT 1)`,
      { 'cuentas con ledger distinto del saldo': 1 },
    ],
    [
      'una posición con otra cantidad',
      `UPDATE positions SET quantity = quantity * 2 WHERE id = (SELECT id FROM positions LIMIT 1)`,
      { 'posiciones distintas de la cantidad neta de sus fills': 1 },
    ],
    [
      'una posición que ya no está abierta',
      `UPDATE positions SET closed_at = now() WHERE id = (SELECT id FROM positions LIMIT 1)`,
      { 'posiciones distintas de la cantidad neta de sus fills': 1 },
    ],
    [
      'una orden ejecutada que figura como rechazada',
      `UPDATE orders SET status = 'rejected'
       WHERE id = (SELECT id FROM orders WHERE status = 'filled' LIMIT 1)`,
      { 'fills = órdenes ejecutadas': 4, 'fills sin orden ejecutada': 1 },
    ],
  ])('ve %s', async (_name, sql, expected) => {
    const undo = new Error('se deshace');
    let found: Record<string, number> = {};
    await db
      .$transaction(async (tx) => {
        await tx.$executeRawUnsafe(sql);
        found = await wrong(tx);
        throw undo;
      })
      .catch((error: unknown) => {
        if (error !== undo) throw error;
      });
    expect(found).toEqual(expected);
    expect(await wrong()).toEqual({});
  });
});
