import { randomUUID } from 'node:crypto';
import {
  SYMBOLS,
  staleAfterMs,
  type AccountServerMessage,
  type InstrumentSymbol,
} from '@coin/shared';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../../db/prisma.js';
import { seedInstruments } from '../../db/seed-instruments.js';
import { prepareTestDatabase } from '../../testing/test-database.js';
import { MemoryAccountEvents } from '../../ws/account-events.js';
import { createAccount } from '../accounts/create-account.js';
import { generateEnrollmentCode } from '../auth/enrollment-code.js';
import { AccountQueue } from './account-queue.js';
import { OrderSlots } from './order-slots.js';
import { placeOrder } from './place-order.js';
import {
  PROTECTION_FAILED_MESSAGE,
  ProtectionWatcher,
  listenToTicks,
} from './protection-watcher.js';
import { setProtection } from './set-protection.js';
import { MemoryTickSource, tickChannel } from './tick-source.js';

const databaseUrl = await prepareTestDatabase('coin_api_test_watcher');

const START = 1_800_000_000_000;
const HOUR = 60 * 60 * 1000;

/** Cola que puede fallar, como si la base se cayera antes de vender, y que cuenta los intentos. */
class TestQueue extends AccountQueue {
  failing = false;
  attempts = 0;
  active = 0;
  maxActive = 0;

  override run<T>(accountId: string, task: () => Promise<T>): Promise<T> {
    this.attempts += 1;
    if (this.failing) return Promise.reject(new Error('sin base'));
    return super.run(accountId, async () => {
      this.active += 1;
      this.maxActive = Math.max(this.maxActive, this.active);
      try {
        return await task();
      } finally {
        this.active -= 1;
      }
    });
  }
}

type Holding = { accountId: string; positionId: string };

// Lo que se ve desde afuera lo prueba QA en `tests/protection/`, con la API de verdad. Aquí va lo que
// solo se puede provocar por dentro, con el reloj y los precios en la mano.
describe.skipIf(!databaseUrl)('vigilante de stop loss y take profit', { timeout: 30_000 }, () => {
  let db: Db;
  let competitionId: string;
  let now = START;
  let ticks: MemoryTickSource;
  let queue: TestQueue;
  let watcher: ProtectionWatcher;
  let errors: { details: object; message: string }[];
  const events = new MemoryAccountEvents();

  const newWatcher = (options = {}) =>
    new ProtectionWatcher(
      {
        db,
        ticks,
        queue,
        events,
        now: () => now,
        log: { error: (details, message) => errors.push({ details, message }) },
      },
      options,
    );

  beforeAll(async () => {
    db = createDb(databaseUrl as string);
    await seedInstruments(db);
  });

  afterAll(async () => {
    await db?.$disconnect();
  });

  beforeEach(async () => {
    // Las posiciones de otros casos no se vigilan en este.
    await db.position.updateMany({ data: { stopLoss: null, takeProfit: null } });
    now += 1000;
    const competition = await db.competition.create({
      data: {
        name: 'Vigilante',
        startsAt: new Date(START - 1000),
        endsAt: new Date(START + 24 * HOUR),
        initialBalance: '100000.00',
      },
    });
    competitionId = competition.id;
    ticks = new MemoryTickSource();
    queue = new TestQueue();
    errors = [];
    watcher = newWatcher();
    setPrice(100);
  });

  afterEach(async () => {
    await watcher.stop();
  });

  const tickAt = (bid: number, ts = now) => ({ bid, ask: bid + 1, ts });

  /** El último precio de Redis, sin aviso. */
  function setPrice(bid: number, symbol: InstrumentSymbol = 'SOLUSD'): void {
    ticks.set(symbol, tickAt(bid));
  }

  /** Un precio nuevo: queda de último y llega el aviso. */
  function sendPrice(bid: number): void {
    setPrice(bid);
    watcher.onTick('SOLUSD', tickAt(bid));
  }

  const deps = () => ({ db, ticks, queue: new AccountQueue(), events, now: () => now });

  async function hold(
    lines: { stopLoss?: number; takeProfit?: number },
    protections?: ProtectionWatcher,
  ): Promise<Holding> {
    const { accountId } = await createAccount(db, {
      competitionId,
      displayName: 'Trader',
      enrollmentCode: generateEnrollmentCode(),
      now: new Date(now),
    });
    await placeOrder(deps(), accountId, {
      clientOrderId: randomUUID(),
      symbol: 'SOLUSD',
      side: 'buy',
      type: 'market',
      quantity: 10,
    });
    const { id: positionId } = await db.position.findFirstOrThrow({ where: { accountId } });
    const holding = { accountId, positionId };
    await setLines(holding, lines, protections);
    return holding;
  }

  const setLines = (
    { accountId, positionId }: Holding,
    lines: { stopLoss?: number; takeProfit?: number },
    protections?: ProtectionWatcher,
  ) =>
    setProtection({ ...deps(), ...(protections && { protections }) }, accountId, {
      positionId,
      stopLoss: lines.stopLoss ?? null,
      takeProfit: lines.takeProfit ?? null,
    });

  const salesOf = ({ accountId }: Holding) =>
    db.order.findMany({ where: { accountId, side: 'sell' } });

  it('vende al bid del tick que cruzó y deja en la auditoría de dónde salió', async () => {
    const holding = await hold({ stopLoss: 95 });
    const messages: AccountServerMessage[] = [];
    const unsubscribe = events.subscribe(holding.accountId, (message) => messages.push(message));
    await watcher.sweep();
    sendPrice(94);
    setPrice(99);
    await watcher.whenIdle();
    unsubscribe();

    const [sale] = await salesOf(holding);
    expect(sale).toMatchObject({ status: 'filled', trigger: 'stop_loss', clientOrderId: null });
    expect([sale?.triggerPrice?.toFixed(2), sale?.filledPrice?.toFixed(2)]).toEqual([
      '95.00',
      '94.00',
    ]);
    const audit = await db.auditLog.findFirstOrThrow({ where: { entityId: sale!.id } });
    expect(audit).toMatchObject({
      action: 'order.filled',
      payload: {
        source: 'protection',
        positionId: holding.positionId,
        trigger: 'stop_loss',
        triggerPrice: '95',
        tick: { bid: '94', ask: '95', ts: now },
      },
    });
    expect(messages.map(({ type }) => type)).toEqual([
      'order.filled',
      'position.closed',
      'account.update',
    ]);
    expect(watcher.watches('SOLUSD')).toBe(false);
    expect(errors).toEqual([]);
  });

  it('una línea recién puesta se vigila sin esperar a leer la base', async () => {
    await watcher.sweep();
    const holding = await hold({ stopLoss: 95 }, watcher);
    sendPrice(94);
    await watcher.whenIdle();
    expect(await salesOf(holding)).toHaveLength(1);
  });

  it('un precio anterior al cambio de línea no la dispara, aunque llegue después', async () => {
    await watcher.sweep();
    const late = tickAt(96, now - 500);
    const holding = await hold({ stopLoss: 97 }, watcher);
    watcher.onTick('SOLUSD', late);
    await watcher.whenIdle();
    expect(await salesOf(holding)).toEqual([]);
    sendPrice(96);
    await watcher.whenIdle();
    expect(await salesOf(holding)).toHaveLength(1);
  });

  it('poner la otra línea no le cambia la hora a la que ya estaba', async () => {
    await watcher.sweep();
    const holding = await hold({ stopLoss: 97 }, watcher);
    now += 1000;
    const late = tickAt(96, now - 500);
    setPrice(100);
    await setLines(holding, { stopLoss: 97, takeProfit: 110 }, watcher);
    watcher.onTick('SOLUSD', late);
    await watcher.whenIdle();
    expect((await salesOf(holding))[0]?.filledPrice?.toFixed(2)).toBe('96.00');
  });

  it('varios precios que cruzan: un solo intento, con el primero', async () => {
    const holding = await hold({ stopLoss: 95, takeProfit: 105 });
    await watcher.sweep();
    for (const bid of [94, 106, 93]) sendPrice(bid);
    await watcher.whenIdle();
    expect(queue.attempts).toBe(1);
    expect((await salesOf(holding))[0]?.filledPrice?.toFixed(2)).toBe('94.00');
  });

  it('si mueven la línea cuando la venta ya espera, vale la nueva', async () => {
    const holding = await hold({ stopLoss: 95 });
    await watcher.sweep();
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT 1 FROM "accounts" WHERE "id" = ${holding.accountId}::uuid FOR UPDATE`;
      sendPrice(94);
      // Tiempo de sobra para que la venta llegue al bloqueo de la cuenta.
      await new Promise((resolve) => setTimeout(resolve, 300));
      // También la cruza 94, pero se puso después de ese precio.
      await tx.position.update({ where: { id: holding.positionId }, data: { stopLoss: '96' } });
      setPrice(100);
    });
    await watcher.whenIdle();
    expect(await salesOf(holding)).toEqual([]);

    now += 1000;
    sendPrice(95.5);
    await watcher.whenIdle();
    const [sale] = await salesOf(holding);
    expect(sale?.triggerPrice?.toFixed(2)).toBe('96.00');
    expect(sale?.filledPrice?.toFixed(2)).toBe('95.50');
  });

  it('si vender falla, avisa una vez y reintenta con el mismo precio', async () => {
    const holding = await hold({ stopLoss: 95 });
    await watcher.sweep();
    queue.failing = true;
    sendPrice(94);
    await watcher.whenIdle();
    now += 1000;
    sendPrice(99);
    await watcher.sweep();
    await watcher.whenIdle();
    expect(queue.attempts).toBe(2);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      message: PROTECTION_FAILED_MESSAGE,
      details: { alert: 'protection_failed', positionId: holding.positionId },
    });

    queue.failing = false;
    await watcher.sweep();
    await watcher.whenIdle();
    const [sale] = await salesOf(holding);
    expect(sale?.filledPrice?.toFixed(2)).toBe('94.00');
    // La hora de la venta, no la del cruce.
    expect(sale?.createdAt.getTime()).toBe(now);
  });

  it('un precio que envejece en la espera no vende: cuenta el siguiente', async () => {
    const holding = await hold({ stopLoss: 95 });
    await watcher.sweep();
    queue.failing = true;
    sendPrice(94);
    await watcher.whenIdle();
    queue.failing = false;
    now += staleAfterMs('SOLUSD') + 1;
    await watcher.sweep();
    await watcher.whenIdle();
    expect(await db.order.count({ where: { accountId: holding.accountId } })).toBe(1);

    sendPrice(93);
    await watcher.whenIdle();
    expect((await salesOf(holding))[0]?.filledPrice?.toFixed(2)).toBe('93.00');
  });

  it('con la competencia cerrada ni siquiera lo intenta', async () => {
    const holding = await hold({ stopLoss: 95 });
    const setEnd = (endsAt: number) =>
      db.competition.update({ where: { id: competitionId }, data: { endsAt: new Date(endsAt) } });
    await setEnd(now);
    await watcher.sweep();
    sendPrice(94);
    await watcher.sweep();
    await watcher.whenIdle();
    expect(queue.attempts).toBe(0);

    await setEnd(now + HOUR);
    await watcher.sweep();
    await watcher.whenIdle();
    expect(await salesOf(holding)).toHaveLength(1);
  });

  it('vuelve a leer la base: suma lo que guardó otro proceso y olvida lo cerrado', async () => {
    const first = await hold({ stopLoss: 95 });
    await watcher.sweep();
    await db.position.update({ where: { id: first.positionId }, data: { stopLoss: null } });
    const second = await hold({ stopLoss: 90 });
    now += 30_000;
    setPrice(94);
    await watcher.sweep();
    await watcher.whenIdle();
    expect(queue.attempts).toBe(0);
    setPrice(90);
    await watcher.sweep();
    await watcher.whenIdle();
    expect(queue.attempts).toBe(1);
    expect(await salesOf(second)).toHaveLength(1);
    expect(await salesOf(first)).toEqual([]);
  });

  it('un cambio que llega mientras se lee la base no se pierde', async () => {
    const holding = await hold({ stopLoss: 95 });
    const findMany = db.position.findMany.bind(db.position);
    const slowDb = new Proxy(db, {
      get: (target, key) =>
        key === 'position'
          ? {
              findMany: async (args: Parameters<typeof findMany>[0]) => {
                const rows = await findMany(args);
                // Ya se leyó la línea de 95; antes de usarla, la persona la baja a 80.
                await setLines(holding, { stopLoss: 80 }, watcher);
                return rows;
              },
            }
          : Reflect.get(target, key),
    });
    watcher = new ProtectionWatcher({
      db: slowDb,
      ticks,
      queue,
      now: () => now,
      log: { error: (details, message) => errors.push({ details, message }) },
    });
    await watcher.sweep();
    sendPrice(94);
    await watcher.whenIdle();
    expect(queue.attempts).toBe(0);
    expect(errors).toEqual([]);
    sendPrice(79);
    await watcher.whenIdle();
    expect(queue.attempts).toBe(1);
  });

  it('muchas ventas juntas dejan lugar en la fila a las órdenes de las personas', async () => {
    const holdings = await Promise.all(Array.from({ length: 12 }, () => hold({ stopLoss: 95 })));
    const orderSlots = new OrderSlots(6);
    watcher = new ProtectionWatcher({
      db,
      ticks,
      queue,
      orderSlots,
      now: () => now,
      log: { error: (details, message) => errors.push({ details, message }) },
    });
    await watcher.sweep();
    sendPrice(94);
    await watcher.whenIdle();
    expect(queue.maxActive).toBe(3);
    for (const holding of holdings) expect(await salesOf(holding)).toHaveLength(1);
  });

  it('al detenerse no empieza más ventas', async () => {
    const holding = await hold({ stopLoss: 95 });
    await watcher.sweep();
    await watcher.stop();
    sendPrice(94);
    await watcher.sweep();
    expect(queue.attempts).toBe(0);
    expect(await salesOf(holding)).toEqual([]);
  });

  it('escucha un canal por símbolo y no se cae con un mensaje dañado', async () => {
    const holding = await hold({ stopLoss: 95 });
    await watcher.sweep();
    let send: (channel: string, message: string) => void = () => {};
    const channels: string[] = [];
    await listenToTicks(
      {
        subscribe: async (...names) => channels.push(...names),
        on: (_event, listener) => (send = listener),
      },
      watcher,
    );
    expect(channels).toEqual(SYMBOLS.map(tickChannel));
    const tick = { symbol: 'SOLUSD', ...tickAt(94), last: 94 };
    send('ticks:SOLUSD', '{"bid":');
    send('ticks:SOLUSD', JSON.stringify({ ...tick, symbol: 'BTCUSD' }));
    send('ticks:NADA', JSON.stringify(tick));
    send('otra:SOLUSD', JSON.stringify(tick));
    await watcher.whenIdle();
    expect(queue.attempts).toBe(0);
    send('ticks:SOLUSD', JSON.stringify(tick));
    await watcher.whenIdle();
    expect(await salesOf(holding)).toHaveLength(1);
  });
});
