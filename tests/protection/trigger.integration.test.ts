/**
 * El disparo de stop loss y take profit (D-42, punto 14 del plan del Backend) contra la API de verdad: un
 * proceso aparte, precios por Redis y Postgres. Es una caja negra: solo mira lo que ven la cuenta, el libro y
 * el WebSocket, así que sirve sin importar cómo esté hecho por dentro.
 *
 * **Mientras la API no dispare, cada caso va con `it.fails`.** `beforeAll` cruza una línea de prueba y, si
 * nadie la vende en 10 s, cada caso falla en `needsTrigger` sin gastar más tiempo. Cuando el disparo entre,
 * los casos salen en rojo y ese mismo PR cambia `it.fails` por `it` (D-21).
 *
 * Que algo *no* se vende se mira después de que se vendió un testigo con el mismo precio, y de un repaso más.
 *
 * Los precios les llegan a todas las cuentas: cada caso usa símbolos que no usa ningún otro.
 */
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  LEADERBOARD_PATH,
  MAX_TICK_FUTURE_MS,
  MIN_ORDER_USD,
  ORDERS_PATH,
  POSITIONS_PATH,
  SYMBOLS,
  WS_ACCOUNT_PATH,
  accountResponseSchema,
  accountServerMessageSchema,
  closePositionPath,
  leaderboardResponseSchema,
  orderSchema,
  ordersResponseSchema,
  positionProtectionPath,
  positionsResponseSchema,
  staleAfterMs,
  type AccountServerMessage,
  type InstrumentSymbol,
  type Order,
  type PositionProtectionRequest,
} from '@coin/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../../apps/api/src/db/prisma.js';
import { seedInstruments } from '../../apps/api/src/db/seed-instruments.js';
import { createAccount } from '../../apps/api/src/modules/accounts/create-account.js';
import { generateEnrollmentCode } from '../../apps/api/src/modules/auth/enrollment-code.js';
import { prepareTestDatabase } from '../../apps/api/src/testing/test-database.js';
import { checkBalances } from '../load/balances.js';
import { cookieFor, tokenFor } from '../security/api-harness.js';
import { ApiProcess } from './api-process.js';
import { TRIGGER_REDIS_URL, TickFeed, assertNoOtherFeed } from './tick-feed.js';

const databaseUrl = await prepareTestDatabase('coin_qa_trigger');
const redis = await TickFeed.open();

const SECRET = 'secreto-del-disparo-de-qa-con-mas-de-32-caracteres';
const ORIGIN = 'http://localhost:5273';
const HOUR = 60 * 60 * 1000;
/** Lo que se espera un disparo. Llega en milisegundos; esto es para un CI lento. */
const WAIT_MS = 10_000;
/** Más que un repaso de los últimos precios, que es cada segundo. */
const SWEEP_MS = 1_500;
/** Cuentas en cada carrera. */
const CROWD = 20;

type Lines = PositionProtectionRequest;
type Trader = { accountId: string; cookie: string };
/** Una cuenta con una posición abierta y sus líneas. */
type Holding = Trader & { symbol: InstrumentSymbol; positionId: string; lines: Lines };

const NO_LINES: Lines = { stopLoss: null, takeProfit: null };

describe.skipIf(!databaseUrl || !redis)('disparo de stop loss y take profit', () => {
  const feed = redis as TickFeed;
  let db: Db;
  let api: ApiProcess;
  let competitionId: string;
  let fires = false;

  const startApi = () =>
    ApiProcess.start({
      DATABASE_URL: databaseUrl as string,
      REDIS_URL: TRIGGER_REDIS_URL,
      AUTH_TOKEN_SECRET: SECRET,
      API_ALLOWED_ORIGINS: ORIGIN,
    });

  function needsTrigger(): void {
    expect(fires, 'la API todavía no vende sola una posición con la línea cruzada').toBe(true);
  }

  async function newCompetition(name: string): Promise<string> {
    const { id } = await db.competition.create({
      data: {
        name,
        startsAt: new Date(Date.now() - HOUR),
        endsAt: new Date(Date.now() + 24 * HOUR),
        initialBalance: '100000.00',
      },
    });
    return id;
  }

  async function newTrader(options: { competition?: string; name?: string } = {}): Promise<Trader> {
    const { accountId, userId } = await createAccount(db, {
      competitionId: options.competition ?? competitionId,
      displayName: options.name ?? 'QA disparo',
      enrollmentCode: generateEnrollmentCode(),
      now: new Date(),
    });
    const token = tokenFor(accountId, userId, { secret: SECRET, expiresAt: Date.now() + HOUR });
    return { accountId, ...cookieFor(token) };
  }

  async function request(trader: Trader, method: string, path: string, body?: object) {
    const response = await fetch(`${api.url}${path}`, {
      method,
      headers: { cookie: trader.cookie, 'content-type': 'application/json' },
      ...(body && { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as unknown };
  }

  /** Una orden de la persona: puede quedar ejecutada o rechazada. */
  async function trade(
    trader: Trader,
    symbol: InstrumentSymbol,
    side: 'buy' | 'sell',
    quantity: number,
  ): Promise<Order> {
    const clientOrderId = randomUUID();
    const payload = { symbol, side, quantity, type: 'market', clientOrderId };
    const { status, body } = await request(trader, 'POST', ORDERS_PATH, payload);
    expect(status, JSON.stringify(body)).toBe(201);
    return orderSchema.parse(body);
  }

  const putLines = (holding: Holding, lines: Lines) =>
    request(holding, 'PUT', positionProtectionPath(holding.positionId), lines);

  /** Cambia las líneas y devuelve la posición con ellas. */
  async function withLines(holding: Holding, lines: Partial<Lines>): Promise<Holding> {
    const next = { ...NO_LINES, ...lines };
    const { status, body } = await putLines(holding, next);
    expect(status, JSON.stringify(body)).toBe(200);
    return { ...holding, lines: next };
  }

  /** La posición abierta de la cuenta en ese símbolo, recién comprada. */
  async function buy(
    trader: Trader,
    symbol: InstrumentSymbol,
    quantity: number,
    lines: Partial<Lines>,
  ): Promise<Holding> {
    expect((await trade(trader, symbol, 'buy', quantity)).status).toBe('filled');
    const { id } = await db.position.findFirstOrThrow({
      where: { accountId: trader.accountId, symbol, closedAt: null },
    });
    return withLines({ ...trader, symbol, positionId: id, lines: NO_LINES }, lines);
  }

  /** Lo mismo, con una cuenta nueva. */
  const hold = async (symbol: InstrumentSymbol, quantity: number, lines: Partial<Lines>) =>
    buy(await newTrader(), symbol, quantity, lines);

  const crowd = (symbol: InstrumentSymbol, lines: Partial<Lines>) =>
    Promise.all(Array.from({ length: CROWD }, () => hold(symbol, 10, lines)));

  const isOpen = async ({ positionId }: Holding) =>
    (await db.position.findUniqueOrThrow({ where: { id: positionId } })).closedAt === null;

  async function ordersOf(trader: Trader): Promise<Order[]> {
    return ordersResponseSchema.parse((await request(trader, 'GET', ORDERS_PATH)).body).orders;
  }

  /** Espera a que la posición se cierre y devuelve la única orden que salió de una línea suya. */
  async function autoSale(holding: Holding): Promise<Order> {
    const message = `la posición de ${holding.symbol} sigue abierta`;
    await expect
      .poll(() => isOpen(holding), { timeout: WAIT_MS, interval: 25, message })
      .toBe(false);
    const automatic = (await ordersOf(holding)).filter(
      ({ symbol, trigger }) => symbol === holding.symbol && trigger !== null,
    );
    expect(automatic).toHaveLength(1);
    return automatic[0]!;
  }

  /** Sigue abierta y con sus líneas, y la cuenta solo tiene las `sent` órdenes que envió. */
  async function expectUntouched(holding: Holding, sent = 1): Promise<void> {
    const { body } = await request(holding, 'GET', POSITIONS_PATH);
    const { positions } = positionsResponseSchema.parse(body);
    const position = positions.find(({ id }) => id === holding.positionId);
    expect(position, `la posición de ${holding.symbol} ya no está abierta`).toBeDefined();
    expect(position).toMatchObject(holding.lines);
    expect(await ordersOf(holding)).toHaveLength(sent);
  }

  /** Lo que no cuadra en el libro de todas las cuentas. */
  const wrongBooks = async () =>
    (await checkBalances(db)).filter((row) => row.expected !== null && row.expected !== row.found);

  beforeAll(async () => {
    // BTCUSD y ETHUSD quedan libres: las pruebas del Backend pueden correr a la vez en el mismo Redis.
    await assertNoOtherFeed(SYMBOLS.filter((symbol) => symbol !== 'BTCUSD' && symbol !== 'ETHUSD'));
    db = createDb(databaseUrl as string);
    await seedInstruments(db);
    competitionId = await newCompetition('QA disparo');
    api = await startApi();

    await feed.send('QQQ', 100);
    const probe = await hold('QQQ', 10, { stopLoss: 90 });
    await feed.send('QQQ', 80);
    const deadline = Date.now() + WAIT_MS;
    while (!fires && Date.now() < deadline) {
      await sleep(100);
      fires = !(await isOpen(probe));
    }
  }, 120_000);

  // Un caso que falla con la API caída no arrastra a los demás.
  afterEach(async () => {
    if (!api.running) api = await startApi();
  }, 90_000);

  afterAll(async () => {
    await api?.kill();
    await db?.$disconnect();
    redis?.close();
  });

  it('control: la API lee estos precios, guarda las líneas y no vende nada sin un cruce', async () => {
    await feed.send('SPY', 100);
    const holding = await hold('SPY', 10, { stopLoss: 90, takeProfit: 110 });
    await feed.send('SPY', 95);
    await sleep(SWEEP_MS);
    const { body } = await request(holding, 'GET', POSITIONS_PATH);
    expect(body).toMatchObject({ positions: [{ id: holding.positionId, marketPrice: 95 }] });
    await expectUntouched(holding);
    expect(await wrongBooks()).toEqual([]);
  });

  describe('qué dispara', { timeout: 60_000 }, () => {
    it.fails('el stop loss con bid ≤ línea; el take profit con bid ≥ línea', async () => {
      needsTrigger();
      await feed.send('EURUSD', 1.08);
      const stop = await hold('EURUSD', 1000, { stopLoss: 1.079 });
      const lowerStop = await hold('EURUSD', 1000, { stopLoss: 1.0789 });
      const profit = await hold('EURUSD', 1000, { takeProfit: 1.081 });
      const higherProfit = await hold('EURUSD', 1000, { takeProfit: 1.0811 });

      // A un paso de las líneas, con el ask y el último precio del otro lado.
      await feed.send('EURUSD', 1.0791, { ask: 1.09, last: 1.07 });
      await sleep(SWEEP_MS);
      await feed.send('EURUSD', 1.0809, { ask: 1.09, last: 1.09 });
      await sleep(SWEEP_MS);

      // En la línea exacta. Si algo de lo anterior hubiera vendido, el precio sería otro.
      await feed.send('EURUSD', 1.079, { ask: 1.09 });
      expect(await autoSale(stop)).toMatchObject({
        trigger: 'stop_loss',
        triggerPrice: 1.079,
        filledPrice: 1.079,
      });
      await feed.send('EURUSD', 1.081, { ask: 1.09 });
      expect(await autoSale(profit)).toMatchObject({
        trigger: 'take_profit',
        triggerPrice: 1.081,
        filledPrice: 1.081,
      });
      await sleep(SWEEP_MS);
      await expectUntouched(lowerStop);
      await expectUntouched(higherProfit);
    });

    it.fails('con un salto vende al bid que cruzó, aunque se recupere enseguida', async () => {
      needsTrigger();
      await feed.send('LTCUSD', 100);
      const holding = await hold('LTCUSD', 10, { stopLoss: 95, takeProfit: 120 });
      await Promise.all([feed.send('LTCUSD', 90, { ask: 91 }), feed.send('LTCUSD', 101)]);
      expect(await autoSale(holding)).toMatchObject({
        trigger: 'stop_loss',
        triggerPrice: 95,
        filledPrice: 90,
      });
    });

    it.fails('si se pierde el aviso de un precio, el repaso lo encuentra', async () => {
      needsTrigger();
      await feed.send('AMZN', 100);
      const holding = await hold('AMZN', 10, { stopLoss: 90 });
      await feed.sendWithoutNotice('AMZN', 88);
      expect(await autoSale(holding)).toMatchObject({ filledPrice: 88 });
    });

    it.fails('un precio viejo, del futuro o dañado no dispara ni deja rechazos', async () => {
      needsTrigger();
      const symbols = ['XAUUSD', 'XAGUSD', 'WTIUSD', 'BRENTUSD', 'TSLA'] as const;
      const holdings: Holding[] = [];
      for (const symbol of symbols) {
        await feed.send(symbol, 100);
        holdings.push(await hold(symbol, 10, { stopLoss: 90 }));
      }
      const witness = holdings.pop()!;

      await feed.send('XAUUSD', 50, { ageMs: staleAfterMs('XAUUSD') + 1_000 });
      await feed.send('XAGUSD', 50, { ageMs: -MAX_TICK_FUTURE_MS - 60_000 });
      const upsideDown = { symbol: 'WTIUSD', bid: 50, ask: 40, last: 50, ts: Date.now() };
      await feed.sendRaw('WTIUSD', JSON.stringify(upsideDown));
      await feed.sendRaw('BRENTUSD', '{"symbol":"BRENTUSD","bid":50');
      await feed.send('TSLA', 50);
      await autoSale(witness);
      await sleep(SWEEP_MS);
      for (const holding of holdings) await expectUntouched(holding);

      for (const { symbol } of holdings) await feed.send(symbol, 85);
      for (const holding of holdings) {
        expect(await autoSale(holding)).toMatchObject({ filledPrice: 85 });
      }
    });

    it.fails('con el mercado cerrado no dispara ni deja rechazos; la línea sigue', async () => {
      needsTrigger();
      const competition = await newCompetition('QA disparo, cerrada');
      const setEnd = (fromNow: number) =>
        db.competition.update({
          where: { id: competition },
          data: { endsAt: new Date(Date.now() + fromNow) },
        });
      const setTradable = (tradable: boolean) =>
        db.instrument.update({ where: { symbol: 'GOOGL' }, data: { tradable } });
      await feed.send('GOOGL', 100);
      await feed.send('AVGO', 100);
      const disabled = await hold('GOOGL', 10, { stopLoss: 90 });
      const closed = await buy(await newTrader({ competition }), 'AVGO', 10, { stopLoss: 90 });
      const witness = await hold('AVGO', 10, { stopLoss: 90 });

      // La API guarda el catálogo 30 s en memoria: un cambio en un símbolo entra con un reinicio.
      await api.kill();
      await setTradable(false);
      await setEnd(-1_000);
      api = await startApi();
      await feed.send('GOOGL', 85);
      await feed.send('AVGO', 85);
      await autoSale(witness);
      await sleep(SWEEP_MS);
      await expectUntouched(disabled);
      await expectUntouched(closed);

      // Al abrir otra vez, la misma línea dispara.
      await setEnd(HOUR);
      await feed.send('AVGO', 84);
      await autoSale(closed);
      await api.kill();
      await setTradable(true);
      await feed.send('GOOGL', 84);
      api = await startApi();
      expect(await autoSale(disabled)).toMatchObject({ filledPrice: 84 });
    });

    it.fails('al reiniciar, las líneas siguen y cuenta el precio de ese momento', async () => {
      needsTrigger();
      await feed.send('NVDA', 100);
      await feed.send('META', 100);
      await feed.send('AMD', 100);
      const crossed = await hold('NVDA', 10, { stopLoss: 90 });
      const recovered = await hold('META', 10, { stopLoss: 90 });
      const outdated = await hold('AMD', 10, { stopLoss: 90 });

      await api.kill();
      await feed.send('NVDA', 85);
      await feed.send('META', 85);
      await feed.send('META', 99);
      await feed.send('AMD', 85, { ageMs: staleAfterMs('AMD') + 1_000 });
      api = await startApi();
      expect(await autoSale(crossed)).toMatchObject({ filledPrice: 85 });
      await sleep(SWEEP_MS);
      await expectUntouched(recovered);
      await expectUntouched(outdated);

      await feed.send('META', 88);
      await feed.send('AMD', 87);
      expect(await autoSale(recovered)).toMatchObject({ filledPrice: 88 });
      expect(await autoSale(outdated)).toMatchObject({ filledPrice: 87 });
    });
  });

  describe('qué vende', { timeout: 60_000 }, () => {
    it.fails('deja el rastro de un cierre manual y dice qué línea lo disparó', async () => {
      needsTrigger();
      // Un precio de hace unos segundos todavía sirve. La hora de la venta es la de ahora, no la suya: si
      // no, una foto del ranking tomada entre las dos leería mal el saldo.
      await feed.send('AAPL', 200, { ageMs: 10_000 });
      const holding = await hold('AAPL', 12.34, { stopLoss: 150, takeProfit: 210 });
      const { accountId, positionId } = holding;
      const messages: AccountServerMessage[] = [];
      // `headers` es de Node; el tipo es el del navegador, que no lo tiene.
      const options = { headers: { cookie: holding.cookie, origin: ORIGIN } };
      const socket = new WebSocket(
        `${api.url.replace('http', 'ws')}${WS_ACCOUNT_PATH}`,
        options as unknown as string[],
      );
      socket.addEventListener('message', ({ data }) => {
        messages.push(accountServerMessageSchema.parse(JSON.parse(String(data))));
      });
      await expect.poll(() => messages.length, { timeout: WAIT_MS }).toBe(1);

      const before = Date.now();
      const tick = await feed.send('AAPL', 211.17, { ask: 212, ageMs: 5_000 });
      const order = await autoSale(holding);
      expect(order).toEqual({
        id: expect.any(String),
        accountId,
        clientOrderId: null,
        symbol: 'AAPL',
        side: 'sell',
        type: 'market',
        quantity: 12.34,
        amountUsd: null,
        status: 'filled',
        filledPrice: 211.17,
        rejectReason: null,
        trigger: 'take_profit',
        triggerPrice: 210,
        createdAt: expect.any(Number),
        filledAt: order.createdAt,
      });
      // Un segundo de margen: los relojes de dos procesos no van iguales.
      expect(order.createdAt).toBeGreaterThan(before - 1_000);
      expect(order.createdAt).toBeLessThan(Date.now() + 1_000);

      const fill = await db.fill.findUniqueOrThrow({
        where: { orderId: order.id },
        include: { ledgerEntry: true },
      });
      expect(fill).toMatchObject({ accountId, positionId, tickTs: new Date(tick.ts) });
      expect(fill.tickBid.toFixed(2)).toBe('211.17');
      // 12,34 × 211,17 = 2.605,8378: la venta se redondea hacia abajo (D-01).
      expect(fill.ledgerEntry?.type).toBe('trade_sell');
      expect(fill.ledgerEntry?.amount.toFixed(2)).toBe('2605.83');
      const audit = { accountId, action: 'order.filled', entityId: order.id };
      expect(await db.auditLog.count({ where: audit })).toBe(1);
      expect(await wrongBooks()).toEqual([]);

      await expect.poll(() => messages.length, { timeout: WAIT_MS }).toBe(4);
      socket.close();
      const { account } = accountResponseSchema.parse(
        (await request(holding, 'GET', '/account')).body,
      );
      expect(messages.slice(1)).toEqual([
        { type: 'order.filled', data: order },
        { type: 'position.closed', positionId },
        { type: 'account.update', data: account },
      ]);
    });

    it.fails('toda la posición de ese momento, hasta un resto de menos de 10 USD', async () => {
      needsTrigger();
      await feed.send('SOLUSD', 100);
      const grown = await hold('SOLUSD', 10, { stopLoss: 95 });
      await trade(grown, 'SOLUSD', 'buy', 5);
      await trade(grown, 'SOLUSD', 'sell', 3);
      const small = await hold('SOLUSD', 0.2, { stopLoss: 95 });
      await trade(small, 'SOLUSD', 'sell', 0.11);
      expect(0.09 * 94).toBeLessThan(MIN_ORDER_USD);

      await feed.send('SOLUSD', 94);
      expect(await autoSale(grown)).toMatchObject({ quantity: 12, filledPrice: 94 });
      expect(await autoSale(small)).toMatchObject({ quantity: 0.09, filledPrice: 94 });
    });

    it.fails('una sola vez, y solo el símbolo que cruzó', async () => {
      needsTrigger();
      const trader = await newTrader();
      await feed.send('MSFT', 100);
      await feed.send('ORCL', 100);
      const lines = { stopLoss: 95, takeProfit: 105 };
      const crossed = await buy(trader, 'MSFT', 10, lines);
      const other = await buy(trader, 'ORCL', 10, lines);
      await Promise.all([94, 106, 93, 107].map((bid) => feed.send('MSFT', bid)));
      expect(await autoSale(crossed)).toMatchObject({ trigger: 'stop_loss', filledPrice: 94 });
      await sleep(SWEEP_MS);
      // Las dos compras y la venta.
      await expectUntouched(other, 3);
    });

    it.fails('al mover o quitar una línea, la de antes ya no cuenta', async () => {
      needsTrigger();
      await feed.send('BNBUSD', 100);
      const witness = await hold('BNBUSD', 10, { stopLoss: 95 });
      const moved = await withLines(await hold('BNBUSD', 10, { stopLoss: 95 }), { stopLoss: 90 });
      const removed = await withLines(await hold('BNBUSD', 10, { stopLoss: 95 }), NO_LINES);
      await feed.send('BNBUSD', 94);
      await autoSale(witness);
      await sleep(SWEEP_MS);
      await expectUntouched(moved);
      await expectUntouched(removed);

      await feed.send('BNBUSD', 89);
      expect(await autoSale(moved)).toMatchObject({ triggerPrice: 90, filledPrice: 89 });
      await sleep(SWEEP_MS);
      await expectUntouched(removed);
    });

    it.fails('lo que se compra después nace sin líneas y no se vende solo', async () => {
      needsTrigger();
      await feed.send('XPTUSD', 100);
      const sold = await hold('XPTUSD', 10, { stopLoss: 95, takeProfit: 105 });
      await feed.send('XPTUSD', 94);
      await autoSale(sold);
      const again = await buy(sold, 'XPTUSD', 10, {});
      expect(again.positionId).not.toBe(sold.positionId);

      const low = await hold('XPTUSD', 10, { stopLoss: 93 });
      const high = await hold('XPTUSD', 10, { takeProfit: 106 });
      await feed.send('XPTUSD', 93);
      await autoSale(low);
      await feed.send('XPTUSD', 106);
      await autoSale(high);
      await sleep(SWEEP_MS);
      await expectUntouched(again, 3);
    });

    it.fails('también a quien ya gastó su cupo de órdenes del minuto (D-13)', async () => {
      needsTrigger();
      await feed.send('ADAUSD', 1);
      const holding = await hold('ADAUSD', 100, { stopLoss: 0.95 });
      let status = 201;
      // Como máximo dos cupos: el minuto puede cambiar por el camino.
      for (let sent = 0; status === 201 && sent < 100; sent += 1) {
        const payload = { symbol: 'ADAUSD', side: 'buy', quantity: 20, type: 'market' };
        const body = { ...payload, clientOrderId: randomUUID() };
        ({ status } = await request(holding, 'POST', ORDERS_PATH, body));
      }
      expect(status).toBe(429);
      await feed.send('ADAUSD', 0.94);
      expect(await autoSale(holding)).toMatchObject({ filledPrice: 0.94 });
    });

    it.fails('cuenta como una orden más en el desempate del ranking (D-25)', async () => {
      needsTrigger();
      const competition = await newCompetition('QA disparo, ranking');
      await feed.send('LINKUSD', 100);
      const automatic = await buy(
        await newTrader({ competition, name: 'Compra y cierre automático' }),
        'LINKUSD',
        10,
        {},
      );
      await feed.send('LINKUSD', 101);
      const protectedAt100 = await withLines(automatic, { stopLoss: 100 });
      await feed.send('LINKUSD', 100);
      // Vende a lo mismo que compró: nadie gana ni pierde, y las tres cuentas empatan.
      expect(await autoSale(protectedAt100)).toMatchObject({ filledPrice: 100 });
      await buy(await newTrader({ competition, name: 'Una compra' }), 'LINKUSD', 10, {});
      const idle = await newTrader({ competition, name: 'Sin órdenes' });

      const { body } = await request(idle, 'GET', LEADERBOARD_PATH);
      const { rows } = leaderboardResponseSchema.parse(body);
      expect(rows.map(({ displayName, equity }) => [displayName, equity])).toEqual([
        ['Sin órdenes', 100_000],
        ['Una compra', 100_000],
        ['Compra y cierre automático', 100_000],
      ]);
    });
  });

  describe('a la vez que otra cosa', { timeout: 240_000 }, () => {
    /** Espera a que cada posición quede cerrada, por quien sea. */
    const allClosed = (holdings: Holding[]) =>
      expect
        .poll(
          () =>
            db.position.count({
              where: { id: { in: holdings.map(({ positionId }) => positionId) }, closedAt: null },
            }),
          { timeout: WAIT_MS, interval: 50 },
        )
        .toBe(0);

    /**
     * Lo que hace cada cuenta, una cada 3 ms, con el precio que cruza en la mitad: unas llegan antes que el
     * disparo, otras después y otras lo encuentran a medio camino.
     */
    async function race<T>(
      symbol: InstrumentSymbol,
      holdings: Holding[],
      act: (holding: Holding, index: number) => Promise<T>,
    ): Promise<T[]> {
      const actions = holdings.map(async (holding, index) => {
        await sleep(index * 3);
        return act(holding, index);
      });
      await sleep((holdings.length * 3) / 2);
      await feed.send(symbol, 94);
      return Promise.all(actions);
    }

    const sellsOf = async (holding: Holding) =>
      (await ordersOf(holding)).filter(({ side }) => side === 'sell');

    it.fails('un cierre manual: una venta por cuenta, y el que llega tarde, 404', async () => {
      needsTrigger();
      await feed.send('NFLX', 100);
      const witness = await hold('NFLX', 10, { stopLoss: 95 });
      const holdings = await crowd('NFLX', { stopLoss: 95 });
      const replies = await race('NFLX', holdings, (holding) =>
        request(holding, 'POST', closePositionPath(holding.positionId), {
          clientOrderId: randomUUID(),
        }),
      );
      await autoSale(witness);
      await allClosed(holdings);
      await sleep(SWEEP_MS);
      for (const [index, holding] of holdings.entries()) {
        const sells = await sellsOf(holding);
        expect(sells).toHaveLength(1);
        const manual = { status: 201, trigger: null };
        const automatic = { status: 404, trigger: 'stop_loss' };
        expect([manual, automatic]).toContainEqual({
          status: replies[index]?.status,
          trigger: sells[0]?.trigger,
        });
      }
      expect(await wrongBooks()).toEqual([]);
    });

    it.fails('un cambio de línea: o vale el cambio, o ya se había vendido', async () => {
      needsTrigger();
      await feed.send('LLY', 100);
      const witness = await hold('LLY', 10, { stopLoss: 95 });
      const holdings = await crowd('LLY', { stopLoss: 95 });
      const linesOf = (index: number) => ({ ...NO_LINES, stopLoss: index % 2 ? 80 : null });
      const replies = await race('LLY', holdings, (holding, index) =>
        putLines(holding, linesOf(index)),
      );
      await autoSale(witness);
      await sleep(SWEEP_MS);
      for (const [index, holding] of holdings.entries()) {
        const status = replies[index]?.status;
        if (status === 200) await expectUntouched({ ...holding, lines: linesOf(index) });
        else {
          expect(status).toBe(404);
          expect(await autoSale(holding)).toMatchObject({ triggerPrice: 95, filledPrice: 94 });
        }
      }
      expect(await wrongBooks()).toEqual([]);
    });

    it.fails('una línea puesta justo al cruzarse: o se rechaza, o se vende sola', async () => {
      needsTrigger();
      await feed.send('TRXUSD', 100);
      const holdings = await crowd('TRXUSD', {});
      const replies = await race('TRXUSD', holdings, (holding) =>
        putLines(holding, { ...NO_LINES, stopLoss: 95 }),
      );
      for (const [index, holding] of holdings.entries()) {
        const status = replies[index]?.status;
        if (status === 200) {
          expect(await autoSale(holding)).toMatchObject({ triggerPrice: 95, filledPrice: 94 });
        } else {
          expect(status).toBe(422);
          await expectUntouched(holding);
        }
      }
    });

    it.fails('una compra o una venta de parte: vende lo que haya, nada se pierde', async () => {
      needsTrigger();
      await feed.send('NGASUSD', 100);
      const holdings = await crowd('NGASUSD', { stopLoss: 95 });
      const orders = await race('NGASUSD', holdings, (holding, index) =>
        index % 2 ? trade(holding, 'NGASUSD', 'buy', 3) : trade(holding, 'NGASUSD', 'sell', 4),
      );
      for (const [index, holding] of holdings.entries()) {
        const { quantity } = await autoSale(holding);
        const rest = await db.position.findMany({
          where: { accountId: holding.accountId, closedAt: null },
        });
        const outcome = {
          mine: orders[index]?.status,
          reason: orders[index]?.rejectReason,
          sold: quantity,
          rest: rest.map((row) => [Number(row.quantity), row.stopLoss, row.takeProfit]),
        };
        const first = { mine: 'filled', reason: null, sold: index % 2 ? 13 : 6, rest: [] };
        const late =
          index % 2
            ? { mine: 'filled', reason: null, sold: 10, rest: [[3, null, null]] }
            : { mine: 'rejected', reason: 'insufficient_position', sold: 10, rest: [] };
        expect([first, late]).toContainEqual(outcome);
      }
      expect(await wrongBooks()).toEqual([]);
    });

    it.fails('otro proceso de la API: una sola venta por cuenta', async () => {
      needsTrigger();
      await feed.send('AVAXUSD', 100);
      const holdings = await crowd('AVAXUSD', { stopLoss: 95 });
      const second = await startApi();
      try {
        // Compiten parejo si el segundo ya cargó las líneas y los dos tienen abiertas sus conexiones.
        await sleep(SWEEP_MS);
        await Promise.all(
          [api, second].flatMap(({ url }) =>
            holdings.map(({ cookie }) => fetch(`${url}${POSITIONS_PATH}`, { headers: { cookie } })),
          ),
        );
        await feed.send('AVAXUSD', 94);
        await allClosed(holdings);
        await sleep(SWEEP_MS);
      } finally {
        await second.kill();
      }
      for (const holding of holdings) expect(await sellsOf(holding)).toHaveLength(1);
      expect(await wrongBooks()).toEqual([]);
    });

    it.fails('450 juntos y la API se cae a la mitad: una venta por cuenta', async () => {
      needsTrigger();
      await feed.send('XRPUSD', 100);
      const holdings: Holding[] = [];
      while (holdings.length < 450) {
        // Por tandas: abrir 450 cuentas a la vez mediría otra cosa.
        await feed.send('XRPUSD', 100);
        const batch = Array.from({ length: 15 }, () => hold('XRPUSD', 10, { stopLoss: 95 }));
        holdings.push(...(await Promise.all(batch)));
      }
      const where = { id: { in: holdings.map(({ positionId }) => positionId) } };
      const closed = () => db.position.count({ where: { ...where, closedAt: { not: null } } });
      await feed.send('XRPUSD', 94);
      await expect.poll(closed, { timeout: WAIT_MS, interval: 10 }).toBeGreaterThan(30);
      await api.kill();
      // Lo vendido sigue vendido y, al volver, se vende el resto.
      api = await startApi();
      await expect.poll(closed, { timeout: 60_000, interval: 50 }).toBe(450);
      await sleep(SWEEP_MS);

      const sells = await db.order.findMany({ where: { symbol: 'XRPUSD', side: 'sell' } });
      expect(new Set(sells.map(({ accountId }) => accountId)).size).toBe(450);
      expect(sells).toHaveLength(450);
      expect(sells.every(({ trigger }) => trigger === 'stop_loss')).toBe(true);
      // 100.000 − 10 × 100 + 10 × 94 = 99.940.
      const exact = { id: { in: holdings.map((h) => h.accountId) }, balance: '99940.00' };
      expect(await db.account.count({ where: exact })).toBe(450);
      expect(await wrongBooks()).toEqual([]);
    });
  });
});
