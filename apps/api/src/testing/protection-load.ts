/**
 * Carga de stop loss y take profit (D-42): todas las cuentas compran lo mismo, ponen las mismas dos
 * líneas, una a cada lado del precio, y esperan con su WS abierto a que el mercado cruce una. Entonces
 * todas las ventas se disparan a la vez. Se comprueba una sola venta por cuenta y el saldo al centavo.
 *
 *   pnpm --filter @coin/api load:protection --host <dominio de staging> --codes <archivo.codes.csv>
 *     [--symbol ETHUSD] [--distance 0.1] [--wait 30]
 *
 * Solo corre contra staging (Gerente, 2027-01-02): se niega a otro dominio. Los códigos nunca salen
 * por consola. Uso completo en `docs/api/carga-sl-tp.md`.
 */
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import {
  ACCOUNT_PATH,
  INSTRUMENTS,
  LOGIN_PATH,
  ORDERS_MAX_LIMIT,
  ORDERS_PATH,
  SESSION_COOKIE_NAME,
  WS_ACCOUNT_PATH,
  accountResponseSchema,
  accountServerMessageSchema,
  closePositionPath,
  orderSchema,
  ordersResponseSchema,
  positionProtectionPath,
  symbolSchema,
  type InstrumentSymbol,
  type Order,
} from '@coin/shared';
import { Decimal } from 'decimal.js';
import { parseCsv } from '../scripts/csv.js';
import { ScriptError, isMain, userPath } from '../scripts/cli.js';

/** Peticiones a la vez al preparar y al revisar. El disparo no depende de esto. */
const PARALLEL = 25;
const AMOUNT_USD = 1_000;
const AFTER_FIRST_MS = 60_000;

/** Un dominio cuyo nombre dice que es de staging, como en `tests/load/target.ts`. */
const STAGING = /^([a-z0-9-]+\.)*([a-z0-9]+-)*staging(-[a-z0-9]+)*(\.[a-z0-9-]+)+$/i;

export type LoadTarget = { apiUrl: string; wsUrl: string; origin: string };

export function stagingTarget(host: string): LoadTarget {
  if (!STAGING.test(host)) {
    throw new ScriptError([`--host debe ser el dominio de staging, sin https://, no ${host}.`]);
  }
  return {
    apiUrl: `https://${host}/api`,
    wsUrl: `wss://${host}${WS_ACCOUNT_PATH}`,
    origin: `https://${host}`,
  };
}

/** La columna `code` del archivo de `accounts:import`. */
export function readCodes(csv: string): string[] {
  const [header, ...rows] = parseCsv(csv);
  const column = header?.fields.indexOf('code') ?? -1;
  const codes = rows.map(({ fields }) => fields[column] ?? '');
  if (column < 0 || codes.length === 0 || codes.includes('')) {
    throw new ScriptError(['El archivo de códigos no tiene un `code` en cada fila.']);
  }
  return codes;
}

/** Las dos líneas, a `distancePct` por ciento del precio, con los decimales del símbolo. */
export function linesAround(
  bid: number,
  distancePct: number,
  pricePrecision: number,
): { stopLoss: number; takeProfit: number } {
  const gap = new Decimal(bid).times(distancePct).div(100);
  return {
    stopLoss: new Decimal(bid)
      .minus(gap)
      .toDecimalPlaces(pricePrecision, Decimal.ROUND_DOWN)
      .toNumber(),
    takeProfit: new Decimal(bid)
      .plus(gap)
      .toDecimalPlaces(pricePrecision, Decimal.ROUND_UP)
      .toNumber(),
  };
}

/** Lo que tiene que quedar: compra hacia arriba y venta hacia abajo, al centavo (D-01). */
export function expectedBalance(before: number, buy: Order, sell: Order): number {
  const notional = (order: Order): Decimal =>
    new Decimal(order.quantity).times(order.filledPrice ?? Number.NaN);
  return new Decimal(before)
    .minus(notional(buy).toDecimalPlaces(2, Decimal.ROUND_CEIL))
    .plus(notional(sell).toDecimalPlaces(2, Decimal.ROUND_FLOOR))
    .toNumber();
}

export type LoadOptions = {
  target: LoadTarget;
  codes: readonly string[];
  symbol: InstrumentSymbol;
  /** Distancia de cada línea al precio, en por ciento. */
  distancePct: number;
  /** Cuánto se espera el cruce antes de rendirse. */
  waitMs: number;
  /** Después del último cierre, por si llega una segunda venta. */
  settleMs?: number;
  log: (line: string) => void;
};

export type LoadReport = { ok: boolean; lines: string[] };

/** Una cuenta de la corrida, con su número de fila: el código y la cookie nunca se muestran. */
type Client = {
  row: number;
  cookie: string;
  balance: number;
  buy: Order;
  positionId: string;
  socket: WebSocket | null;
  closedAt: number | null;
};

export async function runProtectionLoad(options: LoadOptions): Promise<LoadReport> {
  const { target, codes, symbol, log } = options;
  const instrument = INSTRUMENTS.find((item) => item.symbol === symbol);
  if (!instrument) throw new ScriptError([`${symbol} no está en el catálogo.`]);
  const clients: Client[] = [];
  /** Las cuentas que compraron o lo intentaron: si algo sale mal, se cierra lo que dejaron. */
  let toClean: string[] = [];

  const call = async (
    cookie: string,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; body: unknown }> => {
    const response = await fetch(`${target.apiUrl}${path}`, {
      method,
      headers: { cookie, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? null : JSON.stringify(body),
      signal: AbortSignal.timeout(40_000),
    });
    return { status: response.status, body: await response.json() };
  };
  const readAccount = async (cookie: string) =>
    accountResponseSchema.parse((await expectStatus(call(cookie, 'GET', ACCOUNT_PATH), 200)).body);

  try {
    log(`Entrando con ${codes.length} cuentas…`);
    const cookies = await inParallel(codes, (code) => login(target, code));
    const before = await inParallel(cookies, readAccount);
    const busy = before.filter(({ positions }) => positions.some((p) => p.symbol === symbol));
    if (busy.length > 0) {
      throw new ScriptError([
        `${busy.length} cuentas ya tienen una posición en ${symbol}: usa otro --symbol.`,
      ]);
    }

    log(`Comprando ${AMOUNT_USD} USD de ${symbol} en cada una…`);
    toClean = cookies;
    await inParallel(cookies, async (cookie, i) => {
      const order = { symbol, side: 'buy', type: 'market', amountUsd: AMOUNT_USD };
      const { body } = await expectStatus(
        call(cookie, 'POST', ORDERS_PATH, { ...order, clientOrderId: randomUUID() }),
        201,
      );
      const buy = orderSchema.parse(body);
      if (buy.status !== 'filled') throw new Error(`compra rechazada: ${buy.rejectReason}`);
      const position = (await readAccount(cookie)).positions.find((p) => p.symbol === symbol);
      if (!position) throw new Error('la compra no dejó una posición');
      clients.push({
        row: i + 1,
        cookie,
        balance: before[i]?.account.balance ?? Number.NaN,
        buy,
        positionId: position.id,
        socket: null,
        closedAt: null,
      });
    });

    log('Abriendo el WS de cada cuenta…');
    await inParallel(clients, (client) => openSocket(target, client));

    const first = clients[0] as Client;
    const now = (await readAccount(first.cookie)).positions.find((p) => p.symbol === symbol);
    if (!now) throw new Error('la posición desapareció antes de poner las líneas');
    const lines = linesAround(now.marketPrice, options.distancePct, instrument.pricePrecision);
    log(`Poniendo las líneas: stop loss ${lines.stopLoss} y take profit ${lines.takeProfit}…`);
    const placed = await inParallel(clients, (client) =>
      call(client.cookie, 'PUT', positionProtectionPath(client.positionId), lines),
    );
    const refused = placed.filter(({ status }) => status !== 200).length;
    const early = clients.filter(({ closedAt }) => closedAt !== null).length;
    if (refused > 0 || early > 0) {
      throw new ScriptError([
        `El precio llegó a una línea antes de tiempo (${refused} sin poner, ${early} ya cerradas).`,
        'No sirve como prueba de todas a la vez: repite con un --distance mayor.',
      ]);
    }

    log(`Listas las ${clients.length}. Esperando a que el precio cruce una línea…`);
    const pending = () => clients.filter(({ closedAt }) => closedAt === null);
    let deadline = Date.now() + options.waitMs;
    while (pending().length > 0 && Date.now() < deadline) {
      await sleep(50);
      // Con el primer cierre, el resto tiene un minuto: si falta alguno, es un problema que contar.
      const firstClose = Math.min(...clients.map(({ closedAt }) => closedAt ?? Infinity));
      deadline = Math.min(deadline, firstClose + AFTER_FIRST_MS);
    }
    if (pending().length === clients.length) {
      throw new ScriptError([
        'El precio no cruzó ninguna línea a tiempo: repite con un --distance menor.',
      ]);
    }
    await sleep(options.settleMs ?? 5_000);

    const results = await inParallel(clients, async (client) => {
      const list = await expectStatus(
        call(client.cookie, 'GET', `${ORDERS_PATH}?limit=${ORDERS_MAX_LIMIT}`),
        200,
      );
      const { orders } = ordersResponseSchema.parse(list.body);
      const mine = orders.slice(
        0,
        orders.findIndex(({ id }) => id === client.buy.id),
      );
      return { client, sells: mine, after: await readAccount(client.cookie) };
    });
    const open = results.filter(({ after }) => after.positions.some((p) => p.symbol === symbol));
    if (open.length === 0) toClean = [];
    return report(results, symbol, pending().length);
  } finally {
    for (const { socket } of clients) socket?.close();
    // Sin esto, una corrida a medias deja posiciones con líneas que se disparan después.
    if (toClean.length > 0) {
      log('Cerrando las posiciones que quedaron abiertas…');
      const closed = await inParallel(toClean, async (cookie) => {
        try {
          const position = (await readAccount(cookie)).positions.find((p) => p.symbol === symbol);
          if (!position) return true;
          const body = { clientOrderId: randomUUID() };
          const response = await call(cookie, 'POST', closePositionPath(position.id), body);
          // 404: la línea se disparó justo antes.
          if (response.status === 404) return true;
          return orderSchema.parse(response.body).status === 'filled';
        } catch {
          return false;
        }
      });
      const left = closed.filter((ok) => !ok).length;
      if (left > 0) log(`Aviso: en ${left} cuentas puede quedar una posición de ${symbol}.`);
    }
  }
}

type AccountResult = {
  client: Client;
  /** Toda orden de la cuenta posterior a su compra. */
  sells: Order[];
  after: { account: { balance: number }; positions: { symbol: string }[] };
};

function report(results: AccountResult[], symbol: string, noEvent: number): LoadReport {
  const problems: string[] = [];
  if (noEvent > 0) problems.push(`${noEvent} cuentas no recibieron position.closed en su WS`);
  const soldAt: number[] = [];
  const prices = new Map<number, number>();
  for (const { client, sells, after } of results) {
    const where = `cuenta ${client.row}`;
    const [sell] = sells;
    if (sells.length !== 1 || !sell) {
      problems.push(`${where}: ${sells.length} ventas, se esperaba 1`);
      continue;
    }
    if (
      sell.status !== 'filled' ||
      sell.trigger === null ||
      sell.quantity !== client.buy.quantity
    ) {
      problems.push(`${where}: la venta no es un cierre automático de toda la posición`);
      continue;
    }
    if (after.positions.some((position) => position.symbol === symbol)) {
      problems.push(`${where}: la posición sigue abierta`);
    }
    const expected = expectedBalance(client.balance, client.buy, sell);
    if (after.account.balance !== expected) {
      problems.push(`${where}: saldo ${after.account.balance}, se esperaba ${expected}`);
    }
    soldAt.push(sell.createdAt);
    const price = sell.filledPrice as number;
    prices.set(price, (prices.get(price) ?? 0) + 1);
  }

  const heardAt = results.flatMap(({ client }) => client.closedAt ?? []);
  const lines = [
    `Cuentas: ${results.length}`,
    `Precios de venta: ${[...prices].map(([price, n]) => `${price} (${n})`).join(', ')}`,
    `De la primera a la última venta, en el servidor: ${spread(soldAt)} ms`,
    `Del primer al último aviso en el WS, con el viaje por internet: ${spread(heardAt)} ms`,
    ...(soldAt.length > 0
      ? [
          `Primera venta: ${new Date(Math.min(...soldAt)).toISOString()}`,
          `Última venta: ${new Date(Math.max(...soldAt)).toISOString()}`,
        ]
      : []),
    ...problems.slice(0, 20),
    problems.length === 0 ? 'Pasa.' : `No pasa: ${problems.length} problemas.`,
  ];
  return { ok: problems.length === 0, lines };
}

const spread = (times: number[]): number =>
  times.length === 0 ? 0 : Math.max(...times) - Math.min(...times);

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** `Promise.all` con `PARALLEL` a la vez. Si una falla, no empieza más y espera a las que van. */
async function inParallel<T, R>(
  items: readonly T[],
  work: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  let failed = false;
  const settled = await Promise.allSettled(
    Array.from({ length: PARALLEL }, async () => {
      while (!failed && next < items.length) {
        const index = next++;
        try {
          results[index] = await work(items[index] as T, index);
        } catch (error) {
          failed = true;
          throw error;
        }
      }
    }),
  );
  const failure = settled.find((result) => result.status === 'rejected');
  if (failure) throw failure.reason;
  return results;
}

async function expectStatus<T extends { status: number }>(
  request: Promise<T>,
  status: number,
): Promise<T> {
  const response = await request;
  if (response.status !== status) {
    throw new Error(`la API respondió ${response.status}, se esperaba ${status}`);
  }
  return response;
}

async function login(target: LoadTarget, code: string): Promise<string> {
  const response = await fetch(`${target.apiUrl}${LOGIN_PATH}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code }),
    signal: AbortSignal.timeout(40_000),
  });
  await response.arrayBuffer();
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0] as string)
    .find((value) => value.startsWith(`${SESSION_COOKIE_NAME}=`));
  if (response.status !== 200 || !cookie) throw new Error(`ingreso: ${response.status}`);
  return cookie;
}

/** Abre el WS y espera el snapshot. Después anota cuándo avisó que la posición se cerró. */
function openSocket(target: LoadTarget, client: Client): Promise<void> {
  return new Promise((resolve, reject) => {
    // Node acepta cabeceras; los tipos son los del navegador, que no las tiene.
    const init = { headers: { origin: target.origin, cookie: client.cookie } };
    const socket = new WebSocket(target.wsUrl, init as unknown as string[]);
    client.socket = socket;
    socket.addEventListener('message', ({ data }) => {
      const message = accountServerMessageSchema.parse(JSON.parse(String(data)));
      if (message.type === 'account.snapshot') resolve();
      if (message.type === 'position.closed' && message.positionId === client.positionId) {
        client.closedAt ??= Date.now();
      }
    });
    socket.addEventListener('error', () => reject(new Error('el WS de cuenta no abrió')));
    socket.addEventListener('close', () => reject(new Error('el WS de cuenta se cerró')));
  });
}

function positive(name: string, value: string): number {
  const number = Number(value);
  if (!(number > 0)) throw new ScriptError([`--${name} debe ser un número mayor que 0.`]);
  return number;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      host: { type: 'string' },
      codes: { type: 'string' },
      symbol: { type: 'string', default: 'ETHUSD' },
      distance: { type: 'string', default: '0.1' },
      wait: { type: 'string', default: '30' },
    },
  });
  if (!values.host || !values.codes) throw new ScriptError(['Faltan --host y --codes.']);
  const symbol = symbolSchema.safeParse(values.symbol);
  if (!symbol.success) throw new ScriptError([`${values.symbol} no está en el catálogo.`]);
  const { ok, lines } = await runProtectionLoad({
    target: stagingTarget(values.host),
    codes: readCodes(await readFile(userPath(values.codes), 'utf8')),
    symbol: symbol.data,
    distancePct: positive('distance', values.distance),
    waitMs: positive('wait', values.wait) * 60_000,
    log: (line) => process.stdout.write(`${line}\n`),
  });
  for (const line of lines) process.stdout.write(`${line}\n`);
  if (!ok) process.exitCode = 1;
}

if (isMain(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
