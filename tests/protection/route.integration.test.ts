/**
 * `PUT /positions/:id/protection` (D-42) con Postgres: los números que llegan por JSON, los símbolos con más
 * decimales y los cambios a la vez. Lo que el Backend ya prueba en `set-protection.integration.test.ts` no
 * se repite.
 *
 * Son dos instancias de la API sobre la misma base, como dos procesos: la cola de una no protege de la otra.
 */
import { randomUUID } from 'node:crypto';
import {
  ORDERS_PATH,
  apiErrorSchema,
  orderSchema,
  positionProtectionPath,
  positionSchema,
  type InstrumentSymbol,
  type Order,
  type PositionProtectionRequest,
} from '@coin/shared';
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../../apps/api/src/db/prisma.js';
import { seedInstruments } from '../../apps/api/src/db/seed-instruments.js';
import { createAccount } from '../../apps/api/src/modules/accounts/create-account.js';
import { generateEnrollmentCode } from '../../apps/api/src/modules/auth/enrollment-code.js';
import { MemoryTickSource } from '../../apps/api/src/modules/orders/tick-source.js';
import { prepareTestDatabase } from '../../apps/api/src/testing/test-database.js';
import { checkBalances } from '../load/balances.js';
import {
  NOW,
  sessionHeaders,
  startApi,
  type Api,
  type SessionHeaders,
} from '../security/api-harness.js';
import { positiveNumberArb } from '../security/payload-arbitraries.js';

const databaseUrl = await prepareTestDatabase('coin_qa_protection');

type Lines = PositionProtectionRequest;
type Holding = {
  accountId: string;
  session: SessionHeaders;
  symbol: InstrumentSymbol;
  positionId: string;
};

const NO_LINES: Lines = { stopLoss: null, takeProfit: null };

describe.skipIf(!databaseUrl)('fijar stop loss y take profit contra Postgres', () => {
  let dbOne: Db;
  let dbTwo: Db;
  let apps: [Api, Api];
  const ticks = new MemoryTickSource();

  const newCompetition = () =>
    dbOne.competition.create({
      data: {
        name: 'QA líneas',
        startsAt: new Date(NOW - 1000),
        endsAt: new Date(NOW + 60 * 60 * 1000),
        initialBalance: '100000.00',
      },
    });

  async function trade(
    which: number,
    { session, symbol }: Pick<Holding, 'session' | 'symbol'>,
    side: 'buy' | 'sell',
    quantity: number,
  ): Promise<Order> {
    const response = await apps[which % 2]!.inject({
      method: 'POST',
      url: ORDERS_PATH,
      headers: session,
      payload: { symbol, side, quantity, type: 'market', clientOrderId: randomUUID() },
    });
    expect(response.statusCode, response.body).toBe(201);
    return orderSchema.parse(response.json());
  }

  /** Una cuenta nueva con 1.000 unidades de `symbol`, sin líneas. */
  async function hold(symbol: InstrumentSymbol, bid: string, ask: string): Promise<Holding> {
    ticks.set(symbol, { bid, ask, ts: NOW });
    const { accountId, userId } = await createAccount(dbOne, {
      competitionId: (await newCompetition()).id,
      displayName: 'QA líneas',
      enrollmentCode: generateEnrollmentCode(),
      now: new Date(NOW),
    });
    const session = sessionHeaders(accountId, userId);
    expect((await trade(0, { session, symbol }, 'buy', 1000)).status).toBe('filled');
    const { id } = await dbOne.position.findFirstOrThrow({ where: { accountId } });
    return { accountId, session, symbol, positionId: id };
  }

  const put = (which: number, { positionId, session }: Holding, lines: Lines) =>
    apps[which % 2]!.inject({
      method: 'PUT',
      url: positionProtectionPath(positionId),
      headers: session,
      payload: lines,
    });

  async function savedLines({ positionId }: Holding): Promise<Lines> {
    const row = await dbOne.position.findUniqueOrThrow({ where: { id: positionId } });
    return {
      stopLoss: row.stopLoss?.toNumber() ?? null,
      takeProfit: row.takeProfit?.toNumber() ?? null,
    };
  }

  /** Las líneas de antes y de después de cada cambio, en el orden en que se guardaron. */
  async function auditedChanges({ positionId }: Holding) {
    const rows = await dbOne.auditLog.findMany({
      where: { action: 'position.protection_set', entityId: positionId },
      orderBy: { id: 'asc' },
    });
    return rows.map(({ payload }) => payload as { before: object; after: object });
  }

  /** Cada cambio parte de lo que dejó el anterior, y el último es lo que quedó guardado. */
  async function expectChain(holding: Holding, changes: number): Promise<void> {
    const audited = await auditedChanges(holding);
    expect(audited).toHaveLength(changes);
    const after = audited.map((change) => change.after);
    expect(audited.map((change) => change.before)).toEqual([NO_LINES, ...after.slice(0, -1)]);
    const { stopLoss, takeProfit } = await savedLines(holding);
    expect(after.at(-1)).toEqual({ stopLoss: String(stopLoss), takeProfit: String(takeProfit) });
  }

  function expectInvalid(response: { statusCode: number; body: string }): void {
    expect(response.statusCode, response.body).toBe(422);
    const { error } = apiErrorSchema.parse(JSON.parse(response.body));
    expect(error.code).toBe('invalid_protection');
  }

  beforeAll(async () => {
    dbOne = createDb(databaseUrl as string);
    dbTwo = createDb(databaseUrl as string);
    await seedInstruments(dbOne);
    apps = [await startApi(dbOne, ticks), await startApi(dbTwo, ticks)];
  });

  afterAll(async () => {
    await Promise.all(apps?.map((app) => app.close()) ?? []);
    await Promise.all([dbOne?.$disconnect(), dbTwo?.$disconnect()]);
  });

  it.each([
    { symbol: 'LTCUSD', below: 80.24, bid: 80.25, above: 80.26, ask: 80.3, extra: 80.245 },
    { symbol: 'NGASUSD', below: 3.124, bid: 3.125, above: 3.126, ask: 3.13, extra: 3.1245 },
    { symbol: 'EURUSD', below: 1.0849, bid: 1.085, above: 1.0851, ask: 1.0853, extra: 1.08495 },
  ] as const)(
    '$symbol: en el bid exacto 422, a un paso 200 aunque quede por debajo del ask',
    async ({ symbol, below, bid, above, ask, extra }) => {
      const holding = await hold(symbol, String(bid), String(ask));
      for (const stopLoss of [bid, above, extra]) {
        expectInvalid(await put(0, holding, { stopLoss, takeProfit: null }));
      }
      for (const takeProfit of [bid, below]) {
        expectInvalid(await put(0, holding, { stopLoss: null, takeProfit }));
      }
      expect(await savedLines(holding)).toEqual(NO_LINES);

      const lines = { stopLoss: below, takeProfit: above };
      const response = await put(0, holding, lines);
      expect(response.statusCode, response.body).toBe(200);
      expect(positionSchema.parse(response.json())).toMatchObject(lines);
      expect(await savedLines(holding)).toEqual(lines);
    },
  );

  it('con cualquier número del contrato responde 200 o 422, y guarda justo lo pedido', async () => {
    const holding = await hold('EURUSD', '1.085', '1.0853');
    const lineArb = fc.oneof(
      fc.constant(null),
      // Con los decimales del símbolo, a los dos lados del precio.
      fc.integer({ min: 1, max: 30_000 }).map((steps) => steps / 10_000),
      fc.double({ min: 0.5, max: 2, noNaN: true }),
      positiveNumberArb,
      fc.constantFrom(1e12, 999_999_999_999, 999_999_999_999.9999, 0.0001, 0.00001, 1e-9),
    );
    const replies = { accepted: 0, refused: 0 };
    await fc.assert(
      fc.asyncProperty(lineArb, lineArb, async (stopLoss, takeProfit) => {
        const { positionId } = holding;
        await dbOne.position.update({ where: { id: positionId }, data: NO_LINES });
        const lines = { stopLoss, takeProfit };
        const response = await put(0, holding, lines);
        if (response.statusCode === 200) {
          replies.accepted += 1;
          expect(positionSchema.parse(response.json())).toMatchObject(lines);
          expect(await savedLines(holding)).toEqual(lines);
        } else {
          replies.refused += 1;
          expectInvalid(response);
          expect(await savedLines(holding)).toEqual(NO_LINES);
        }
      }),
      { seed: 20270101, numRuns: 300 },
    );
    expect(replies.accepted).toBeGreaterThanOrEqual(30);
    expect(replies.refused).toBeGreaterThanOrEqual(30);
    // Las 300 vueltas contra Postgres tardan de 5 a 6 s, y el límite por defecto es de 5 s.
  }, 60_000);

  it('20 cambios a la vez desde dos instancias: van uno tras otro y queda el último', async () => {
    const holding = await hold('EURUSD', '1.085', '1.0853');
    const sent = Array.from({ length: 20 }, (_, i) => ({
      stopLoss: (10_000 + i) / 10_000,
      takeProfit: (11_000 + i) / 10_000,
    }));
    const replies = await Promise.all(sent.map((lines, i) => put(i, holding, lines)));
    for (const reply of replies) {
      expect(reply.statusCode, reply.body).toBe(200);
      // Un par completo: nunca el stop loss de un cambio con el take profit de otro.
      const { stopLoss, takeProfit } = positionSchema.parse(reply.json());
      expect(sent).toContainEqual({ stopLoss, takeProfit });
    }
    await expectChain(holding, 20);
  });

  it('mover la línea mientras se compra y se vende no pierde ni la línea ni la orden', async () => {
    const holding = await hold('EURUSD', '1.085', '1.0853');
    const replies = await Promise.all(
      Array.from({ length: 30 }, async (_, i) => {
        if (i % 3 === 1) return (await trade(i, holding, 'buy', 100)).status;
        if (i % 3 === 2) return (await trade(i, holding, 'sell', 50)).status;
        const lines = { stopLoss: (10_000 + i) / 10_000, takeProfit: (11_000 + i) / 10_000 };
        return (await put(i, holding, lines)).statusCode;
      }),
    );
    expect(replies.filter((reply) => reply === 200)).toHaveLength(10);
    expect(replies.filter((reply) => reply === 'filled')).toHaveLength(20);
    const position = await dbOne.position.findUniqueOrThrow({ where: { id: holding.positionId } });
    // 1.000 + 10 × 100 − 10 × 50.
    expect(position.quantity.toNumber()).toBe(1500);
    await expectChain(holding, 10);
    const checks = await checkBalances(dbOne);
    expect(checks.filter((row) => row.expected !== null && row.expected !== row.found)).toEqual([]);
  });

  it('con el símbolo deshabilitado y la competencia cerrada se pueden poner líneas (§13)', async () => {
    const holding = await hold('NGASUSD', '3.125', '3.13');
    const { competitionId } = await dbOne.account.findUniqueOrThrow({
      where: { id: holding.accountId },
    });
    const competition = { where: { id: competitionId }, data: { endsAt: new Date(NOW - 1) } };
    await dbOne.competition.update(competition);
    const setTradable = (tradable: boolean) =>
      dbOne.instrument.update({ where: { symbol: holding.symbol }, data: { tradable } });
    await setTradable(false);
    try {
      expect((await trade(0, holding, 'sell', 1000)).rejectReason).toBe('market_closed');
      const response = await put(0, holding, { stopLoss: 3, takeProfit: 4 });
      expect(response.statusCode, response.body).toBe(200);
    } finally {
      await setTradable(true);
    }
  });
});
