/**
 * Señales de multicuentas (R8, plan aprobado por el Gerente el 2026-12-13) con cuentas sintéticas
 * que operan por la API real. Cada patrón tiene una cuenta que lo cumple en el borde del umbral y
 * otra "inocente" que queda justo del otro lado. La lista de señales se compara completa: una de
 * más (un inocente) o una de menos es un rojo.
 *
 * Los bloques van separados por 10 minutos, más que cualquier ventana, para que no se crucen.
 *
 * Base propia `coin_qa_signals`. En el CI siempre corre; en local, sin `pnpm infra:up`, se omite.
 */
import { randomUUID } from 'node:crypto';
import { MIN_ORDER_USD, staleAfterMs, type InstrumentSymbol } from '@coin/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../../apps/api/src/db/prisma.js';
import { seedInstruments } from '../../apps/api/src/db/seed-instruments.js';
import { createAccount } from '../../apps/api/src/modules/accounts/create-account.js';
import { generateEnrollmentCode } from '../../apps/api/src/modules/auth/enrollment-code.js';
import { MemoryTickSource } from '../../apps/api/src/modules/orders/tick-source.js';
import { prepareTestDatabase } from '../../apps/api/src/testing/test-database.js';
import {
  NOW,
  cookieFor,
  startApi,
  tokenFor,
  type Api,
  type SessionHeaders,
} from '../security/api-harness.js';
import {
  PROVISIONAL_THRESHOLDS as T,
  automaticCloses,
  findSignals,
  type Signal,
} from './signals.js';

const databaseUrl = await prepareTestDatabase('coin_qa_signals');

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
/** Fin de la competencia y de las sesiones: los bloques pasan de una hora. */
const ENDS_AT = NOW + 24 * 60 * MINUTE;
const PRICES = {
  BTCUSD: { bid: '60000.00', ask: '60010.00' },
  ETHUSD: { bid: '3000.00', ask: '3001.00' },
} as const;
type TestSymbol = keyof typeof PRICES;

type Trader = { name: string; accountId: string; session: SessionHeaders };

describe.skipIf(!databaseUrl)('señales de multicuentas (R8)', () => {
  let db: Db;
  let app: Api;
  let clock = NOW;
  let ours: string;
  let theirs: string;
  let withLines: string;
  const ticks = new MemoryTickSource();
  const names = new Map<string, string>();
  /** Hora en que empieza cada bloque. */
  let block = NOW;

  function nextBlock(): number {
    block += 10 * MINUTE;
    return block;
  }

  async function trader(name: string, competitionId = ours): Promise<Trader> {
    // `id` fijo y creciente: S1 entrega las cuentas en orden de `id`.
    const accountId = `00000000-0000-4000-8000-${String(names.size + 1).padStart(12, '0')}`;
    const { userId } = await createAccount(db, {
      competitionId,
      accountId,
      displayName: name,
      enrollmentCode: generateEnrollmentCode(),
      now: new Date(NOW),
    });
    names.set(accountId, name);
    const token = tokenFor(accountId, userId, { expiresAt: ENDS_AT });
    return { name, accountId, session: cookieFor(token) };
  }

  /** Manda la orden a la hora `at`, con un precio de hace `tickAgeMs`. Devuelve su `id`. */
  async function send(
    who: Trader,
    at: number,
    symbol: TestSymbol,
    side: 'buy' | 'sell',
    amountUsd: number,
    expected: { status: string; rejectReason?: string } = { status: 'filled' },
    tickAgeMs = 0,
  ): Promise<string> {
    clock = at;
    ticks.set(symbol as InstrumentSymbol, { ...PRICES[symbol], ts: at - tickAgeMs });
    const response = await app.inject({
      method: 'POST',
      url: '/orders',
      headers: { ...who.session, 'content-type': 'application/json' },
      payload: { symbol, side, type: 'market', amountUsd, clientOrderId: randomUUID() },
    });
    expect(response.statusCode, response.body).toBe(201);
    const order = response.json();
    expect(order, `${who.name} a las +${at - NOW} ms`).toMatchObject(expected);
    return order.id as string;
  }

  /**
   * Una venta de un stop loss o un take profit. Entra como cualquier venta y luego se marca como la guarda
   * la API (`docs/engine-rules.md` §13): lo que se prueba aquí es la consulta, no el disparo.
   */
  async function autoSell(
    who: Trader,
    at: number,
    symbol: TestSymbol,
    trigger: 'stop_loss' | 'take_profit',
    amountUsd = 100,
  ): Promise<void> {
    const id = await send(who, at, symbol, 'sell', amountUsd);
    const data = { trigger, triggerPrice: PRICES[symbol].bid, clientOrderId: null };
    await db.order.update({ where: { id }, data });
  }

  /** La señal con nombres en vez de ids y horas relativas, para leer el rojo de un vistazo. */
  function readable(signal: Signal) {
    const { code, kind, symbol, count } = signal;
    return { code, kind, symbol, count, accounts: signal.accounts.map((id) => names.get(id)) };
  }

  async function competition(name: string): Promise<string> {
    const created = await db.competition.create({
      data: {
        name,
        startsAt: new Date(NOW - MINUTE),
        endsAt: new Date(ENDS_AT),
        initialBalance: '100000.00',
      },
    });
    return created.id;
  }

  /** Órdenes que deben sostener cada señal. */
  const evidence: Record<string, string[]> = {};

  beforeAll(async () => {
    db = createDb(databaseUrl as string);
    await seedInstruments(db);
    ours = await competition('QA señales');
    theirs = await competition('QA señales, otra competencia');
    withLines = await competition('QA señales, con líneas');
    app = await startApi(db, ticks, { now: () => clock });

    // S1. Los que venden compraron antes, cada uno en su propio bloque.
    const s1Buyer = await trader('S1 compra');
    const s1Seller = await trader('S1 vende a 1 s');
    const s1Late = await trader('inocente S1: vende a 1,001 s');
    const s1OtherSymbol = await trader('inocente S1: vende otro símbolo');
    const s1Foreign = await trader('inocente S1: otra competencia', theirs);
    await send(s1Seller, nextBlock(), 'ETHUSD', 'buy', 1_000);
    await send(s1Late, nextBlock(), 'ETHUSD', 'buy', 1_000);
    await send(s1OtherSymbol, nextBlock(), 'BTCUSD', 'buy', 1_000);
    await send(s1Foreign, nextBlock(), 'ETHUSD', 'buy', 1_000);
    let t = nextBlock();
    evidence.S1 = [await send(s1Buyer, t, 'ETHUSD', 'buy', 500)];
    await send(s1Foreign, t + 10, 'ETHUSD', 'sell', 500);
    await send(s1OtherSymbol, t + 500, 'BTCUSD', 'sell', 500);
    evidence.S1.push(await send(s1Seller, t + T.oppositeWindowMs, 'ETHUSD', 'sell', 500));
    await send(s1Late, t + T.oppositeWindowMs + 1, 'ETHUSD', 'sell', 500);

    // S2. El segundo repite cada compra del primero; los símbolos alternan para que el primero no
    // parezca copiar al segundo.
    const copies = async (
      leader: Trader,
      follower: Trader,
      times: number,
      delay: number,
    ): Promise<string[]> => {
      const start = nextBlock();
      const ids: string[] = [];
      for (let i = 0; i < times; i++) {
        const symbol = i % 2 === 0 ? 'BTCUSD' : 'ETHUSD';
        await send(leader, start + i * 2 * MINUTE, symbol, 'buy', 200);
        ids.push(await send(follower, start + i * 2 * MINUTE + delay, symbol, 'buy', 300));
      }
      block = start + times * 2 * MINUTE;
      return ids;
    };
    evidence.S2 = await copies(
      await trader('S2 primero'),
      await trader('S2 copia 5 veces a 60 s'),
      T.copyMinRepeats,
      T.copyWindowMs,
    );
    await copies(
      await trader('inocente S2: primero de 4'),
      await trader('inocente S2: copia 4 veces'),
      T.copyMinRepeats - 1,
      T.copyWindowMs,
    );
    await copies(
      await trader('inocente S2: primero de tarde'),
      await trader('inocente S2: copia a 60,001 s'),
      T.copyMinRepeats,
      T.copyWindowMs + 1,
    );

    // S3, mínimo. Cada cuenta en su bloque, a intervalos irregulares. La última con 10 USD exactos:
    // el motor la rechaza, pero cuenta igual.
    const IRREGULAR = [2, 11, 4, 23, 7, 38, 3, 16, 29, 5].map((s) => s * SECOND);
    const irregular = async (who: Trader, count: number, amounts: number[]): Promise<string[]> => {
      t = nextBlock();
      const ids: string[] = [];
      for (let i = 0; i < count; i++) {
        t += IRREGULAR[i % IRREGULAR.length]!;
        ids.push(await send(who, t, 'BTCUSD', 'buy', amounts[i % amounts.length]!));
      }
      block = t;
      return ids;
    };
    const s3Minimum = await trader('S3 mínimo: 20 órdenes');
    evidence.minimum = await irregular(s3Minimum, T.minimumOrders - 1, [10.7, 11]);
    evidence.minimum.push(
      await send(s3Minimum, block + 9 * SECOND, 'BTCUSD', 'buy', MIN_ORDER_USD, {
        status: 'rejected',
        rejectReason: 'below_minimum',
      }),
    );
    await irregular(await trader('inocente S3: 19 del mínimo'), T.minimumOrders - 1, [10.7, 11]);
    await irregular(await trader('inocente S3: 20 de 12 USD'), T.minimumOrders, [12]);

    // S3, intervalos regulares. Después del tramo regular, una pausa larga y órdenes sueltas.
    const regular = async (who: Trader, count: number): Promise<string[]> => {
      const start = nextBlock();
      const ids: string[] = [];
      for (let i = 0; i < count; i++) {
        const jitter = (i % 3) * 100;
        ids.push(await send(who, start + i * 5 * SECOND + jitter, 'ETHUSD', 'buy', 50));
      }
      block = start + count * 5 * SECOND;
      return ids;
    };
    const s3Regular = await trader('S3 regular: 30 seguidas y una pausa');
    evidence.regular = await regular(s3Regular, T.regularMinOrders);
    await irregular(s3Regular, 3, [50]);
    await regular(await trader('inocente S3: 29 regulares'), T.regularMinOrders - 1);
    await irregular(await trader('inocente S3: 30 irregulares'), T.regularMinOrders, [50]);

    // S4. Con el precio de ETHUSD obsoleto, una orden se rechaza; el precio vuelve.
    const s4Rejected = await trader('inocente S4: solo la rechazada');
    const s4After = await trader('S4 opera a 60 s');
    const s4Late = await trader('inocente S4: opera a 60,001 s');
    const s4OtherSymbol = await trader('inocente S4: opera otro símbolo');
    t = nextBlock();
    await send(
      s4Rejected,
      t,
      'ETHUSD',
      'buy',
      100,
      { status: 'rejected', rejectReason: 'stale_price' },
      staleAfterMs('ETHUSD') + 1,
    );
    await send(s4OtherSymbol, t + 5 * SECOND, 'BTCUSD', 'buy', 100);
    evidence.S4 = [await send(s4After, t + T.afterOutageWindowMs, 'ETHUSD', 'buy', 100)];
    await send(s4Late, t + T.afterOutageWindowMs + 1, 'ETHUSD', 'buy', 100);

    // Cierres automáticos: los mismos patrones, en otra competencia, y ninguno es una señal.
    const holder = async (name: string): Promise<Trader> => {
      const who = await trader(name, withLines);
      await send(who, nextBlock(), 'BTCUSD', 'buy', 5_000);
      await send(who, nextBlock(), 'ETHUSD', 'buy', 5_000);
      return who;
    };
    // S1: dos se venden solas junto a una compra. Una cuenta va antes que la compradora, y la otra después.
    const lineBefore = await holder('S1 línea, antes');
    const lineBuyer = await holder('S1 compra a mano');
    const lineAfter = await holder('S1 línea, después');
    t = nextBlock();
    await send(lineBuyer, t, 'ETHUSD', 'buy', 100);
    await autoSell(lineBefore, t + 10, 'ETHUSD', 'stop_loss');
    await autoSell(lineAfter, t + 20, 'ETHUSD', 'stop_loss');
    // S2: alguien vende a mano después de una línea, y una línea se dispara después de quien vende a mano.
    const leaderLine = await holder('S2 primero, línea');
    const followerByHand = await holder('S2 después, a mano');
    const leaderByHand = await holder('S2 primero, a mano');
    const followerLine = await holder('S2 después, línea');
    for (let i = 0; i < T.copyMinRepeats; i++) {
      const symbol = i % 2 === 0 ? 'BTCUSD' : 'ETHUSD';
      t = nextBlock();
      await autoSell(leaderLine, t, symbol, 'take_profit');
      await send(followerByHand, t + SECOND, symbol, 'sell', 100);
      t = nextBlock();
      await send(leaderByHand, t, symbol, 'sell', 100);
      await autoSell(followerLine, t + SECOND, symbol, 'take_profit');
    }
    // S3: 30 ventas del mínimo, a intervalos iguales.
    const manyLines = await holder('S3 líneas');
    t = nextBlock();
    for (let i = 0; i < T.regularMinOrders; i++) {
      await autoSell(manyLines, t + i * 5 * SECOND, 'BTCUSD', 'stop_loss', 10.5);
    }
    // S4: el precio vuelve después de un corte y cruza una línea.
    const outage = await holder('S4 rechazada');
    const lineOnReturn = await holder('S4 línea');
    t = nextBlock();
    await send(
      outage,
      t,
      'ETHUSD',
      'buy',
      100,
      { status: 'rejected', rejectReason: 'stale_price' },
      staleAfterMs('ETHUSD') + 1,
    );
    await autoSell(lineOnReturn, t + 5 * SECOND, 'ETHUSD', 'stop_loss');
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await db?.$disconnect();
  });

  it('salen las cinco señales y ninguna cuenta inocente', async () => {
    const signals = await findSignals(db, ours);
    expect(signals.map(readable)).toEqual([
      {
        code: 'S1',
        kind: null,
        symbol: 'ETHUSD',
        count: 1,
        accounts: ['S1 compra', 'S1 vende a 1 s'],
      },
      {
        code: 'S2',
        kind: null,
        symbol: null,
        count: T.copyMinRepeats,
        accounts: ['S2 primero', 'S2 copia 5 veces a 60 s'],
      },
      {
        code: 'S3',
        kind: 'minimum',
        symbol: null,
        count: T.minimumOrders,
        accounts: ['S3 mínimo: 20 órdenes'],
      },
      {
        code: 'S3',
        kind: 'regular',
        symbol: null,
        count: T.regularMinOrders,
        accounts: ['S3 regular: 30 seguidas y una pausa'],
      },
      {
        code: 'S4',
        kind: null,
        symbol: 'ETHUSD',
        count: 1,
        accounts: ['S4 opera a 60 s'],
      },
    ]);
  });

  it('cada señal trae las órdenes que la sostienen y sus horas', async () => {
    const signals = await findSignals(db, ours);
    const keys = ['S1', 'S2', 'minimum', 'regular', 'S4'];
    expect(signals).toHaveLength(keys.length);
    for (const [i, key] of keys.entries()) {
      const signal = signals[i]!;
      expect([...signal.orders].sort(), key).toEqual([...evidence[key]!].sort());
      const rows = await db.order.findMany({ where: { id: { in: signal.orders } } });
      const times = rows.map((row) => row.createdAt.getTime());
      expect(signal.to.getTime(), key).toBe(Math.max(...times));
      // En S2 la primera hora es la de quien va adelante, antes de la primera copia.
      const lead = key === 'S2' ? T.copyWindowMs : 0;
      expect(signal.from.getTime(), key).toBe(Math.min(...times) - lead);
    }
  });

  it('los umbrales se pueden ajustar sin tocar las consultas', async () => {
    const strict = { ...T, copyMinRepeats: T.copyMinRepeats + 1, minimumOrders: 1_000 };
    const codes = (await findSignals(db, ours, strict)).map((s) => s.kind ?? s.code);
    expect(codes).toEqual(['S1', 'regular', 'S4']);
  });

  it('un stop loss o un take profit no es una señal: se cuentan aparte (D-42)', async () => {
    expect((await findSignals(db, withLines)).map(readable)).toEqual([]);
    expect(await automaticCloses(db, withLines)).toEqual([
      { symbol: 'BTCUSD', trigger: 'stop_loss', count: 30, accounts: 1 },
      { symbol: 'BTCUSD', trigger: 'take_profit', count: 6, accounts: 2 },
      { symbol: 'ETHUSD', trigger: 'stop_loss', count: 3, accounts: 3 },
      { symbol: 'ETHUSD', trigger: 'take_profit', count: 4, accounts: 2 },
    ]);
    expect(await automaticCloses(db, ours)).toEqual([]);
  });

  it('una competencia sin patrones no da señales', async () => {
    expect(await findSignals(db, theirs)).toEqual([]);
  });
});
