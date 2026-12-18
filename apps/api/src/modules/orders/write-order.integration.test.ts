import { randomUUID } from 'node:crypto';
import { INSTRUMENTS, type PlaceOrderRequest } from '@coin/shared';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDb, type Db } from '../../db/prisma.js';
import { seedInstruments } from '../../db/seed-instruments.js';
import { prepareTestDatabase } from '../../testing/test-database.js';
import {
  writeFilledOrderPerTable,
  writeRejectedOrderPerTable,
} from '../../testing/write-order-per-table.js';
import { getAccountView } from '../accounts/get-account.js';
import { createAccount } from '../accounts/create-account.js';
import { generateEnrollmentCode } from '../auth/enrollment-code.js';
import { AccountQueue } from './account-queue.js';
import { InstrumentCache } from './instrument-cache.js';
import { closePosition, placeOrder, type PlaceOrderResult } from './place-order.js';
import { MemoryTickSource } from './tick-source.js';
import type * as Writer from './write-order.js';

/**
 * DEF-005, arreglo 1: la orden se escribe en una sola sentencia. Estos tests comparan sus filas con
 * las del camino viejo (una consulta por tabla) y vigilan que las consultas no vuelvan a crecer.
 */
const databaseUrl = await prepareTestDatabase('coin_api_test_write_order');

/** Con `true`, `placeOrder` escribe por el camino viejo. El resto de la orden es el mismo código. */
const path = vi.hoisted(() => ({ perTable: false }));
vi.mock('./write-order.js', async (importOriginal) => {
  const original = await importOriginal<typeof Writer>();
  return {
    writeFilledOrder: (...args: Parameters<typeof original.writeFilledOrder>) =>
      (path.perTable ? writeFilledOrderPerTable : original.writeFilledOrder)(...args),
    writeRejectedOrder: (...args: Parameters<typeof original.writeRejectedOrder>) =>
      (path.perTable ? writeRejectedOrderPerTable : original.writeRejectedOrder)(...args),
  };
});

const START = 1_800_000_000_000;
const END = START + 60 * 60 * 1000;
/** Las seis tablas que escribe una orden. */
const TABLES = ['orders', 'positions', 'fills', 'ledger_entries', 'accounts', 'audit_log'] as const;

describe.skipIf(!databaseUrl)('escritura de la orden en una sentencia (DEF-005)', () => {
  let db: Db;
  let competitionId: string;
  let now = START;
  const ticks = new MemoryTickSource();

  beforeAll(async () => {
    db = createDb(databaseUrl as string);
    await seedInstruments(db);
    const competition = await db.competition.create({
      data: {
        name: 'Competencia de escritura',
        startsAt: new Date(START - 1000),
        endsAt: new Date(END),
        initialBalance: '100000.00',
      },
    });
    competitionId = competition.id;
  });

  beforeEach(() => {
    now = START;
    price('BTCUSD', '60000.00', '60010.00');
  });

  afterAll(async () => {
    vi.useRealTimers();
    await db?.$disconnect();
  });

  function price(symbol: PlaceOrderRequest['symbol'], bid: string, ask: string, ts = now): void {
    ticks.set(symbol, { bid, ask, ts });
  }

  async function newAccount(): Promise<string> {
    const { accountId } = await createAccount(db, {
      competitionId,
      displayName: 'Escritura',
      enrollmentCode: generateEnrollmentCode(),
      now: new Date(START),
    });
    return accountId;
  }

  function newDeps(listening = false) {
    const published: unknown[] = [];
    return {
      db,
      ticks,
      now: () => now,
      queue: new AccountQueue(),
      instruments: new InstrumentCache(db, () => now),
      events: {
        hasListeners: () => listening,
        publish: (_accountId: string, events: unknown[]) => void published.push(...events),
      } as never,
      published,
    };
  }

  const buy = (extra: Partial<PlaceOrderRequest> = {}): PlaceOrderRequest => ({
    symbol: 'BTCUSD',
    side: 'buy',
    type: 'market',
    amountUsd: 1000,
    clientOrderId: randomUUID(),
    ...extra,
  });

  /**
   * Todas las filas de la cuenta en las seis tablas, con todas sus columnas y los decimales como
   * texto exacto. Solo cambian los ids: cada uno se reemplaza por su tabla y su turno, para que dos
   * cuentas con las mismas órdenes den lo mismo y un id mal puesto no pase.
   */
  async function dump(
    accountId: string,
  ): Promise<{ rows: Record<string, string[]>; label: (text: string) => string }> {
    const labels = new Map<string, string>([[accountId, 'cuenta']]);
    const account = await db.account.findUniqueOrThrow({ where: { id: accountId } });
    labels.set(account.userId, 'usuario');
    // Orden de escritura de cada tabla; `ledger_entries` y `audit_log` tienen id por secuencia.
    const audit = await db.auditLog.findMany({ where: { accountId }, orderBy: { id: 'asc' } });
    const positionIds = new Set<string>();
    audit.forEach((row, turn) => {
      const payload = row.payload as { fillId?: string; positionId?: string };
      if (row.entityType === 'order') labels.set(row.entityId, `orden ${turn}`);
      if (payload.fillId) labels.set(payload.fillId, `fill ${turn}`);
      if (payload.positionId) positionIds.add(payload.positionId);
    });
    [...positionIds].forEach((id, turn) => labels.set(id, `posición ${turn}`));

    const label = (text: string) =>
      [...labels].reduce((result, [id, name]) => result.replaceAll(id, name), text);

    const rows: Record<string, string[]> = {};
    for (const table of TABLES) {
      const owner = table === 'accounts' ? 'id' : 'account_id';
      const found = await db.$queryRawUnsafe<{ row: string }[]>(
        `SELECT row_to_json(t)::text AS "row" FROM "${table}" t WHERE "${owner}" = $1::uuid`,
        accountId,
      );
      rows[table] = found
        // El número de secuencia cambia entre cuentas; el uuid ya quedó con su etiqueta.
        .map(({ row }) => label(row).replace(/^\{"id":\d+,/, '{'))
        .sort();
    }
    return { rows, label };
  }

  /** Las mismas órdenes, con los mismos precios y horas, por uno de los dos caminos. */
  async function runScenario(perTable: boolean) {
    path.perTable = perTable;
    const accountId = await newAccount();
    const deps = newDeps(true);
    const results: string[] = [];
    let turn = 0;
    const at = (ms: number) => {
      now = ms;
      // `@updatedAt` de Prisma usa el reloj del proceso: aquí es la misma hora de la orden.
      vi.setSystemTime(now);
    };
    const step = async (run: (clientOrderId: string) => Promise<PlaceOrderResult>) => {
      turn += 1;
      const clientOrderId = `00000000-0000-4000-8000-${String(turn).padStart(12, '0')}`;
      const { order, replayed } = await run(clientOrderId);
      const { id, accountId: owner, ...rest } = order;
      expect(id).toMatch(/^[0-9a-f-]{36}$/);
      expect(owner).toBe(accountId);
      results.push(JSON.stringify({ ...rest, replayed }));
    };
    const order = (request: Partial<PlaceOrderRequest>) =>
      step((clientOrderId) => placeOrder(deps, accountId, buy({ clientOrderId, ...request })));
    const quantity = (value: number) => ({ quantity: value, amountUsd: undefined });

    at(START);
    price('BTCUSD', '60000.12', '60010.34');
    await order({ amountUsd: 1234.56 });
    at(START + 1234);
    price('BTCUSD', '61000.55', '61010.77');
    await order(quantity(0.0123));
    await order({ side: 'sell', ...quantity(0.005) });
    at(START + 2468);
    price('BTCUSD', '59000.01', '59010.02');
    await order({ side: 'sell', ...quantity(0.001) });
    // Todos los símbolos: cada uno tiene su precisión.
    for (const { symbol } of INSTRUMENTS) {
      if (symbol === 'BTCUSD') continue;
      price(symbol, '1.23456789', '1.23556789');
      await order({ symbol, amountUsd: 77.77 });
    }
    at(START + 3702);
    price('BTCUSD', '59500.01', '59510.02');
    const openPosition = () =>
      db.position.findFirstOrThrow({ where: { accountId, symbol: 'BTCUSD', closedAt: null } });
    // Cerrar, abrir otra vez y vender todo con una orden normal.
    await step(async (clientOrderId) =>
      closePosition(deps, accountId, { positionId: (await openPosition()).id, clientOrderId }),
    );
    await order({ amountUsd: 500 });
    const all = Number((await openPosition()).quantity);
    await order({ side: 'sell', ...quantity(all) });
    // Sin `clientOrderId`, y una repetida.
    await step(() => placeOrder(deps, accountId, buy({ clientOrderId: undefined })));
    await order({ clientOrderId: '00000000-0000-4000-8000-000000000001' });
    // Rechazadas: cada motivo del motor.
    await order({ amountUsd: 900_000 });
    await order({ side: 'sell', ...quantity(50) });
    await order(quantity(0.0000001));
    await order({ amountUsd: 5 });
    price('BTCUSD', '59500.01', '59510.02', now - 10 * 60_000);
    await order({});
    await step(async (clientOrderId) =>
      closePosition(deps, accountId, { positionId: (await openPosition()).id, clientOrderId }),
    );
    ticks.set('BTCUSD', null as never);
    await order({});
    at(END + 1000);
    price('BTCUSD', '59500.01', '59510.02');
    await order({});

    const { rows, label } = await dump(accountId);
    return { results, rows, events: label(JSON.stringify(deps.published)) };
  }

  it('las mismas órdenes dejan las mismas filas en las seis tablas que el camino viejo', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: START });
    try {
      const before = await runScenario(true);
      const after = await runScenario(false);

      expect(after.results).toEqual(before.results);
      // Y los mismos eventos en el WS de cuenta.
      expect(JSON.parse(after.events)).toEqual(JSON.parse(before.events));
      for (const table of TABLES) expect(after.rows[table], table).toEqual(before.rows[table]);

      // El recorrido pasa por todo: si no, la comparación diría poco.
      const reasons = new Set(
        after.results.map((row) => (JSON.parse(row) as { rejectReason: string }).rejectReason),
      );
      expect([...reasons].map(String).sort()).toEqual([
        'below_minimum',
        'insufficient_funds',
        'insufficient_position',
        'invalid_quantity',
        'market_closed',
        'no_price',
        'null',
        'stale_price',
      ]);
      expect(after.rows.orders).toHaveLength(after.results.length - 1);
      expect(after.rows.positions).toHaveLength(INSTRUMENTS.length + 2);
      expect(after.rows.accounts).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  }, 30_000);

  describe('consultas por orden', () => {
    /** Consultas que salen hacia Postgres, con `BEGIN` y `COMMIT`. */
    async function countQueries(run: () => Promise<unknown>): Promise<number> {
      const query = vi.spyOn(pg.Client.prototype, 'query');
      try {
        await run();
        return query.mock.calls.length;
      } finally {
        query.mockRestore();
      }
    }

    it('una orden hace a lo sumo 6 (7 con el WS de cuenta abierto o en un cierre)', async () => {
      path.perTable = false;
      const accountId = await newAccount();
      const deps = newDeps();
      await deps.instruments.get('BTCUSD');
      const first = buy();
      const sell = buy({ side: 'sell', amountUsd: undefined, quantity: 0.001 });

      const count = (request: PlaceOrderRequest) =>
        countQueries(() => placeOrder(deps, accountId, request));
      expect(await count(first)).toBe(6);
      expect(await count(buy())).toBe(6);
      expect(await count(sell)).toBe(6);
      expect(await count(buy({ amountUsd: 900_000 }))).toBe(6);
      expect(await count(first)).toBe(1);

      const withWs = { ...deps, events: newDeps(true).events };
      expect(await countQueries(() => placeOrder(withWs, accountId, buy()))).toBe(7);
      const position = await db.position.findFirstOrThrow({ where: { accountId } });
      const close = { positionId: position.id, clientOrderId: randomUUID() };
      expect(await countQueries(() => closePosition(deps, accountId, close))).toBe(7);
      expect(await countQueries(() => getAccountView(deps, accountId))).toBe(1);
    }, 30_000);
  });

  describe('todo o nada', () => {
    beforeEach(() => {
      path.perTable = false;
    });

    /** Corre `run` con un trigger de esta base de pruebas en `table`. */
    async function withTrigger(
      { table, when, body }: { table: string; when: string; body: string },
      run: () => Promise<void>,
    ): Promise<void> {
      await db.$executeRawUnsafe(
        `CREATE OR REPLACE FUNCTION test_write_order() RETURNS trigger AS $$
         BEGIN ${body} END $$ LANGUAGE plpgsql`,
      );
      await db.$executeRawUnsafe(
        `CREATE TRIGGER test_write_order ${when} ON ${table}
         FOR EACH ROW EXECUTE FUNCTION test_write_order()`,
      );
      try {
        await run();
      } finally {
        await db.$executeRawUnsafe(`DROP TRIGGER test_write_order ON ${table}`);
      }
    }

    it('si falla la auditoría, la orden no deja nada', async () => {
      const accountId = await newAccount();
      const deps = newDeps();
      await placeOrder(deps, accountId, buy());
      const { rows: before } = await dump(accountId);
      await withTrigger(
        { table: 'audit_log', when: 'BEFORE INSERT', body: "RAISE EXCEPTION 'falla';" },
        async () => {
          await expect(placeOrder(deps, accountId, buy())).rejects.toThrow('falla');
          await expect(placeOrder(deps, accountId, buy({ amountUsd: 900_000 }))).rejects.toThrow(
            'falla',
          );
        },
      );
      expect((await dump(accountId)).rows).toEqual(before);
    });

    it.each(['positions', 'accounts'])(
      'si la sentencia no cambia la fila de %s, falla y se deshace',
      async (table) => {
        const accountId = await newAccount();
        const deps = newDeps();
        await placeOrder(deps, accountId, buy());
        const { rows: before } = await dump(accountId);
        await withTrigger({ table, when: 'BEFORE UPDATE', body: 'RETURN NULL;' }, async () => {
          await expect(placeOrder(deps, accountId, buy())).rejects.toThrow('debía ser 1 y 1');
        });
        expect((await dump(accountId)).rows).toEqual(before);
      },
    );

    it('dos procesos con el mismo clientOrderId: una sola orden, y el otro recibe la original', async () => {
      const accountId = await newAccount();
      const request = buy();
      // Cada proceso tiene su propia cola de cuenta: solo los separa la base.
      const processes = [newDeps(), newDeps()];
      let orders: Promise<PlaceOrderResult[]> | undefined;
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "accounts" WHERE "id" = ${accountId}::uuid FOR UPDATE`;
        orders = Promise.all(processes.map((deps) => placeOrder(deps, accountId, request)));
        // Los dos ya buscaron la repetida, no la encontraron y esperan la cuenta.
        await vi.waitFor(async () => {
          const [waiting] = await db.$queryRaw<{ count: number }[]>`
            SELECT count(*)::int AS "count" FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'`;
          expect(waiting?.count).toBe(2);
        }, 4000);
      });

      const results = (await orders) ?? [];
      expect(results.map(({ replayed }) => replayed).sort()).toEqual([false, true]);
      expect(results[0]?.order).toEqual(results[1]?.order);
      expect(await db.order.count({ where: { accountId } })).toBe(1);
      expect(await db.fill.count({ where: { accountId } })).toBe(1);
    });
  });

  it('la vista de la cuenta cuadra mientras entran órdenes: una sola foto de la base', async () => {
    path.perTable = false;
    const accountId = await newAccount();
    const deps = newDeps();
    let trading = true;
    const orders = (async () => {
      for (let i = 0; i < 40; i += 1) {
        price('BTCUSD', String(60_000 + i * 50), String(60_010 + i * 50));
        const sell = { side: 'sell', amountUsd: undefined, quantity: 0.01 } as const;
        await placeOrder(deps, accountId, i % 2 ? buy(sell) : buy());
      }
      trading = false;
    })();
    let reads = 0;
    while (trading) {
      const { account } = await getAccountView(deps, accountId);
      const cents = (value: number) => Math.round(value * 100);
      expect(cents(account.equity) - cents(account.initialBalance)).toBe(
        cents(account.realizedPnl) + cents(account.unrealizedPnl),
      );
      reads += 1;
    }
    await orders;
    expect(reads).toBeGreaterThan(5);
  }, 30_000);
});
