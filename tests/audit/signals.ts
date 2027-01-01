/**
 * Señales de multicuentas y abuso (R8, `docs/qa/reglamento-anti-trampa.md` §6; plan aprobado por el
 * Gerente el 2026-12-13). Solo lectura, con consultas propias sobre `orders` y `fills`.
 *
 * Una señal es un indicio, no una prueba (§2.3): abre una revisión manual. Cada una trae hechos
 * (cuentas, órdenes, horas) y nunca un juicio. Ninguna se muestra a los participantes: solo la ve
 * el equipo operador (Gerente).
 *
 * - S1, cuentas opuestas: dos cuentas, mismo símbolo, lado contrario, con poca diferencia de tiempo.
 * - S2, copia: una cuenta repite el símbolo y el lado de otra poco después, varias veces.
 * - S3, bot o abuso del mínimo: muchas órdenes cerca del monto mínimo, o muchas seguidas a
 *   intervalos regulares.
 * - S4, órdenes tras una caída del feed: órdenes ejecutadas poco después de un rechazo
 *   `stale_price` del mismo símbolo.
 *
 * Solo miran las órdenes que envió una persona. Un stop loss o un take profit (`orders.trigger`, D-42)
 * vende solo: si el precio cruza una línea popular, muchas cuentas venden a la vez sin ponerse de
 * acuerdo. Esos cierres se cuentan aparte, en `automaticCloses`.
 *
 * Fuera por ahora: "misma IP" no es señal en el evento, porque casi todos usan el Wi-Fi de EAFIT
 * (D-23). Las señales de dispositivo (un dispositivo en varias cuentas, una cuenta con muchos
 * dispositivos) esperan a que el Backend registre `auth.login` en `audit_log`. "Retorno muy alto
 * con riesgo casi nulo" queda fuera de V0.1 (P3).
 */
import { MIN_ORDER_USD } from '@coin/shared';
import type { Db } from '../../apps/api/src/db/prisma.js';

export type SignalCode = 'S1' | 'S2' | 'S3' | 'S4';

export type Signal = {
  code: SignalCode;
  /** S3: qué la disparó, el monto mínimo o los intervalos regulares. `null` en las demás. */
  kind: 'minimum' | 'regular' | null;
  /** Cuentas involucradas, en orden de `id`, salvo en S2: primero quien se adelanta. */
  accounts: string[];
  symbol: string | null;
  /** Órdenes que sostienen la señal, para la revisión manual. */
  orders: string[];
  count: number;
  from: Date;
  to: Date;
};

/** Umbrales provisionales (P2 del Gerente): se ajustan con los datos del simulacro. */
export type Thresholds = {
  /** S1: diferencia máxima entre las dos órdenes opuestas. */
  oppositeWindowMs: number;
  /** S2: tiempo máximo entre la orden de una cuenta y la repetición de la otra. */
  copyWindowMs: number;
  /** S2: repeticiones mínimas para que salga la señal. */
  copyMinRepeats: number;
  /** S3: órdenes mínimas cerca del monto mínimo. */
  minimumOrders: number;
  /**
   * S3: cuánto por encima de `MIN_ORDER_USD` sigue contando como orden del mínimo. Con 10 USD
   * exactos la cantidad se redondea hacia abajo, vale menos de 10 y el motor casi siempre la
   * rechaza: quien abusa del mínimo pide un poco más.
   */
  minimumMarginUsd: number;
  /** S3: órdenes seguidas que deben tener intervalos regulares. */
  regularMinOrders: number;
  /** S3: desviación estándar de los intervalos, como fracción del intervalo medio. */
  regularMaxSpread: number;
  /** S4: tiempo después de un rechazo `stale_price` en el que se mira. */
  afterOutageWindowMs: number;
};

export const PROVISIONAL_THRESHOLDS: Thresholds = {
  oppositeWindowMs: 1_000,
  copyWindowMs: 60_000,
  copyMinRepeats: 5,
  minimumOrders: 20,
  minimumMarginUsd: 1,
  regularMinOrders: 30,
  regularMaxSpread: 0.1,
  afterOutageWindowMs: 60_000,
};

type Row = {
  kind?: Signal['kind'];
  accounts: string[];
  symbol: string | null;
  orders: string[];
  count: number;
  from: Date;
  to: Date;
};

export type AutomaticCloses = {
  symbol: string;
  trigger: 'stop_loss' | 'take_profit';
  count: number;
  /** Cuántas cuentas distintas. */
  accounts: number;
};

/** Los cierres por stop loss y take profit de la competencia, que ninguna señal mira. */
export function automaticCloses(db: Db, competitionId: string): Promise<AutomaticCloses[]> {
  return db.$queryRaw<AutomaticCloses[]>`
    SELECT o.symbol AS "symbol", o.trigger::text AS "trigger",
           COUNT(*)::int AS "count", COUNT(DISTINCT o.account_id)::int AS "accounts"
    FROM orders o
    JOIN accounts a ON a.id = o.account_id AND a.competition_id = ${competitionId}::uuid
    WHERE o.trigger IS NOT NULL
    GROUP BY o.symbol, o.trigger
    ORDER BY o.symbol, o.trigger`;
}

/** Todas las señales de la competencia, ordenadas por código y por la primera hora. */
export async function findSignals(
  db: Db,
  competitionId: string,
  thresholds: Thresholds = PROVISIONAL_THRESHOLDS,
): Promise<Signal[]> {
  const signals = [
    ...tag('S1', await oppositeOrders(db, competitionId, thresholds)),
    ...tag('S2', await copiedOrders(db, competitionId, thresholds)),
    ...tag('S3', await botLikeOrders(db, competitionId, thresholds)),
    ...tag('S4', await ordersAfterOutage(db, competitionId, thresholds)),
  ];
  return signals.sort(
    (a, b) => a.code.localeCompare(b.code) || a.from.getTime() - b.from.getTime(),
  );
}

function tag(code: SignalCode, rows: Row[]): Signal[] {
  return rows.map((row) => ({ code, ...row, kind: row.kind ?? null }));
}

/** S1: pares de fills de dos cuentas, mismo símbolo, lado contrario, dentro de la ventana. */
export function oppositeOrders(db: Db, competitionId: string, t: Thresholds): Promise<Row[]> {
  return db.$queryRaw<Row[]>`
    WITH pairs AS (
      SELECT a.account_id AS account_a, b.account_id AS account_b, a.symbol,
             a.order_id AS order_a, b.order_id AS order_b,
             LEAST(a.created_at, b.created_at) AS starts, GREATEST(a.created_at, b.created_at) AS ends
      FROM fills a
      JOIN fills b ON b.symbol = a.symbol AND b.side <> a.side AND b.account_id > a.account_id
       AND ABS(EXTRACT(EPOCH FROM (b.created_at - a.created_at)) * 1000)
           <= ${t.oppositeWindowMs}::numeric
      JOIN orders oa ON oa.id = a.order_id AND oa.trigger IS NULL
      JOIN orders ob ON ob.id = b.order_id AND ob.trigger IS NULL
      JOIN accounts ca ON ca.id = a.account_id AND ca.competition_id = ${competitionId}::uuid
      JOIN accounts cb ON cb.id = b.account_id AND cb.competition_id = ${competitionId}::uuid
    )
    SELECT ARRAY[account_a::text, account_b::text] AS "accounts", symbol AS "symbol",
           array_agg(DISTINCT o.id ORDER BY o.id) AS "orders",
           COUNT(DISTINCT (order_a, order_b))::int AS "count",
           MIN(starts) AS "from", MAX(ends) AS "to"
    FROM pairs
    CROSS JOIN LATERAL (VALUES (order_a::text), (order_b::text)) AS o(id)
    GROUP BY account_a, account_b, symbol`;
}

/**
 * S2: por cada par (quien va primero, quien repite), los fills del segundo con el mismo símbolo y
 * lado que uno del primero, hasta `copyWindowMs` después.
 */
export function copiedOrders(db: Db, competitionId: string, t: Thresholds): Promise<Row[]> {
  return db.$queryRaw<Row[]>`
    SELECT ARRAY[a.account_id::text, b.account_id::text] AS "accounts", NULL::text AS "symbol",
           array_agg(DISTINCT b.order_id::text ORDER BY b.order_id::text) AS "orders",
           COUNT(DISTINCT b.id)::int AS "count",
           MIN(a.created_at) AS "from", MAX(b.created_at) AS "to"
    FROM fills a
    JOIN fills b ON b.symbol = a.symbol AND b.side = a.side AND b.account_id <> a.account_id
     AND b.created_at > a.created_at
     AND b.created_at <= a.created_at + make_interval(secs => ${t.copyWindowMs / 1000}::double precision)
    JOIN orders oa ON oa.id = a.order_id AND oa.trigger IS NULL
    JOIN orders ob ON ob.id = b.order_id AND ob.trigger IS NULL
    JOIN accounts ca ON ca.id = a.account_id AND ca.competition_id = ${competitionId}::uuid
    JOIN accounts cb ON cb.id = b.account_id AND cb.competition_id = ${competitionId}::uuid
    GROUP BY a.account_id, b.account_id
    HAVING COUNT(DISTINCT b.id) >= ${t.copyMinRepeats}::int`;
}

/**
 * S3: cuentas con muchas órdenes cerca del monto mínimo, o con muchas seguidas a intervalos casi
 * iguales. Cuentan todas las órdenes, también las rechazadas: un programa las manda igual. El monto
 * de una orden por cantidad es lo que valió su fill.
 */
export async function botLikeOrders(db: Db, competitionId: string, t: Thresholds): Promise<Row[]> {
  const orders = await db.$queryRaw<(TimedOrder & { accountId: string; usd: string | null })[]>`
    SELECT o.id::text AS "id", o.account_id::text AS "accountId",
           COALESCE(o.amount_usd, f.notional)::text AS "usd", o.created_at AS "createdAt"
    FROM orders o
    JOIN accounts a ON a.id = o.account_id
    LEFT JOIN fills f ON f.order_id = o.id
    WHERE a.competition_id = ${competitionId}::uuid AND o.trigger IS NULL
    ORDER BY o.account_id, o.created_at, o.id`;
  const byAccount = new Map<string, typeof orders>();
  for (const order of orders) {
    const list = byAccount.get(order.accountId);
    if (list) list.push(order);
    else byAccount.set(order.accountId, [order]);
  }

  const rows: Row[] = [];
  for (const [accountId, list] of byAccount) {
    const minimum = list.filter((o) => o.usd !== null && isNearMinimum(Number(o.usd), t));
    if (minimum.length >= t.minimumOrders) rows.push(rowOf('minimum', accountId, minimum));
    const regular = regularOrders(list, t);
    if (regular.length > 0) rows.push(rowOf('regular', accountId, regular));
  }
  return rows;
}

export function isNearMinimum(usd: number, t: Pick<Thresholds, 'minimumMarginUsd'>): boolean {
  return usd >= MIN_ORDER_USD && usd <= MIN_ORDER_USD + t.minimumMarginUsd;
}

type TimedOrder = { id: string; createdAt: Date };

/**
 * Las órdenes que están en algún tramo de `regularMinOrders` seguidas con intervalos casi iguales.
 * Se mira por tramos y no la lista entera: si no, una sola pausa larga escondería a un bot.
 * `list` viene en orden de hora.
 */
export function regularOrders<T extends TimedOrder>(
  list: T[],
  t: Pick<Thresholds, 'regularMinOrders' | 'regularMaxSpread'>,
): T[] {
  const inRun = new Set<T>();
  for (let start = 0; start + t.regularMinOrders <= list.length; start++) {
    const run = list.slice(start, start + t.regularMinOrders);
    if (isRegular(run, t.regularMaxSpread)) for (const order of run) inRun.add(order);
  }
  return [...inRun];
}

/** Intervalos casi iguales: su desviación estándar es menor que `maxSpread` × su promedio. */
function isRegular(run: TimedOrder[], maxSpread: number): boolean {
  const gaps = run.slice(1).map((o, i) => o.createdAt.getTime() - run[i]!.createdAt.getTime());
  if (gaps.length === 0) return false;
  const mean = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
  const variance = gaps.reduce((sum, gap) => sum + (gap - mean) ** 2, 0) / gaps.length;
  // Todos iguales también cuando el promedio es 0: órdenes en el mismo milisegundo.
  return variance === 0 || Math.sqrt(variance) < maxSpread * mean;
}

function rowOf(kind: 'minimum' | 'regular', accountId: string, list: TimedOrder[]): Row {
  return {
    kind,
    accounts: [accountId],
    symbol: null,
    orders: list.map((o) => o.id),
    count: list.length,
    from: list[0]!.createdAt,
    to: list.at(-1)!.createdAt,
  };
}

/** S4: fills de cada cuenta en un símbolo hasta `afterOutageWindowMs` después de un `stale_price`. */
export function ordersAfterOutage(db: Db, competitionId: string, t: Thresholds): Promise<Row[]> {
  return db.$queryRaw<Row[]>`
    SELECT ARRAY[f.account_id::text] AS "accounts", f.symbol AS "symbol",
           array_agg(DISTINCT f.order_id::text ORDER BY f.order_id::text) AS "orders",
           COUNT(DISTINCT f.id)::int AS "count",
           MIN(f.created_at) AS "from", MAX(f.created_at) AS "to"
    FROM fills f
    JOIN orders o ON o.id = f.order_id AND o.trigger IS NULL
    JOIN accounts a ON a.id = f.account_id AND a.competition_id = ${competitionId}::uuid
    WHERE EXISTS (
      SELECT 1 FROM orders r JOIN accounts ra ON ra.id = r.account_id
      WHERE ra.competition_id = ${competitionId}::uuid
        AND r.reject_reason = 'stale_price' AND r.symbol = f.symbol
        AND f.created_at > r.created_at
        AND f.created_at <= r.created_at + make_interval(secs => ${t.afterOutageWindowMs / 1000}::double precision))
    GROUP BY f.account_id, f.symbol`;
}
