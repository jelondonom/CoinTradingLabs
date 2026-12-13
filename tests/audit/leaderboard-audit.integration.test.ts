/**
 * Auditoría del ranking (R3, criterio 6 del Go/No-Go; plan aprobado por el Gerente el 2026-12-13):
 * `GET /leaderboard` y las fotos de `leaderboard_snapshots` contra una reconstrucción propia desde
 * el libro contable (`reconstruct-ranking.ts`).
 *
 * - A: el ranking en vivo de varias cuentas, con `me` dentro y fuera del top 50, y empates de D-25
 *   armados a propósito.
 * - B: la foto del día 2, tomada con el script del Backend (`snapshot-cutoff.ts`, P3) después de
 *   operar pasado el corte: lo ejecutado después no entra, y la foto no cambia al seguir operando.
 * - C: una cuenta creada después del corte no tiene puesto en esa foto (`me = null`).
 *
 * Base propia `coin_qa_audit`, API en proceso con precios en memoria y un reloj que la prueba
 * adelanta. En el CI siempre corre; en local, sin `pnpm infra:up`, se omite.
 */
import { randomUUID } from 'node:crypto';
import {
  LEADERBOARD_TOP_N,
  leaderboardResponseSchema,
  type InstrumentSymbol,
  type LeaderboardResponse,
  type LeaderboardRow,
} from '@coin/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../../apps/api/src/db/prisma.js';
import { seedInstruments } from '../../apps/api/src/db/seed-instruments.js';
import { createAccount } from '../../apps/api/src/modules/accounts/create-account.js';
import { generateEnrollmentCode } from '../../apps/api/src/modules/auth/enrollment-code.js';
import { MemoryTickSource } from '../../apps/api/src/modules/orders/tick-source.js';
import { takeManualSnapshot } from '../../apps/api/src/scripts/snapshot-cutoff.js';
import { prepareTestDatabase } from '../../apps/api/src/testing/test-database.js';
import {
  NOW,
  sessionHeaders,
  startApi,
  type Api,
  type SessionHeaders,
} from '../security/api-harness.js';
import {
  ledgerMismatches,
  reconstructRanking,
  type ReconstructedRow,
} from './reconstruct-ranking.js';

const databaseUrl = await prepareTestDatabase('coin_qa_audit');

const ACCOUNTS = 60;
const MINUTE = 60_000;
const CUTOFF_AT = NOW + 10 * MINUTE;
/** Más que la caché de 5 s del ranking en vivo (D-25). */
const PAST_CACHE_MS = 6_000;

type Trader = { index: number; accountId: string; session: SessionHeaders };

/** `id` fijo por cuenta, para que el último desempate (el `id`, R3) sea el mismo en cada corrida. */
function accountIdOf(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

/** Lo que debe responder `GET /leaderboard` según la reconstrucción. */
function expectedRow(row: ReconstructedRow, viewer: string): LeaderboardRow {
  return {
    rank: row.rank,
    displayName: row.displayName,
    returnPct: Number(row.returnMicro) / 10_000,
    equity: Number(row.equityCents) / 100,
    isMe: row.accountId === viewer,
  };
}

function expectedResponse(rows: ReconstructedRow[], viewer: string) {
  const mine = rows.find((row) => row.accountId === viewer);
  return {
    rows: rows.slice(0, LEADERBOARD_TOP_N).map((row) => expectedRow(row, viewer)),
    me: mine ? expectedRow(mine, viewer) : null,
  };
}

describe.skipIf(!databaseUrl)('auditoría del ranking contra el libro contable (R3)', () => {
  let db: Db;
  let app: Api;
  let competitionId: string;
  let clock = NOW;
  const ticks = new MemoryTickSource();
  const traders: Trader[] = [];
  const prices = new Map<string, string>();

  function at(time: number): void {
    clock = time;
  }

  /** Fija el `bid` de cada símbolo (el `ask`, un poco arriba) con la hora del reloj. */
  function setPrices(bids: Record<string, string>): void {
    for (const [symbol, bid] of Object.entries(bids)) {
      prices.set(symbol, bid);
      const ask = (Number(bid) + (symbol === 'BTCUSD' ? 10 : 1)).toFixed(2);
      ticks.set(symbol as InstrumentSymbol, { bid, ask, ts: clock });
    }
  }

  async function order(trader: Trader, payload: Record<string, unknown>): Promise<void> {
    setPrices(Object.fromEntries(prices));
    const response = await app.inject({
      method: 'POST',
      url: '/orders',
      headers: { ...trader.session, 'content-type': 'application/json' },
      payload: { type: 'market', clientOrderId: randomUUID(), ...payload },
    });
    expect(response.statusCode, response.body).toBe(201);
    expect(response.json().status, response.body).toBe('filled');
  }

  async function leaderboard(viewer: Trader, cutoff = 'live'): Promise<LeaderboardResponse> {
    const response = await app.inject({
      method: 'GET',
      url: `/leaderboard?cutoff=${cutoff}`,
      headers: viewer.session,
    });
    expect(response.statusCode, response.body).toBe(200);
    return leaderboardResponseSchema.parse(response.json());
  }

  async function newTrader(index: number, createdAt: number): Promise<Trader> {
    const { accountId, userId } = await createAccount(db, {
      competitionId,
      accountId: accountIdOf(index),
      displayName: `QA auditoría ${String(index).padStart(2, '0')}`,
      enrollmentCode: generateEnrollmentCode(),
      now: new Date(createdAt),
    });
    return { index, accountId, session: sessionHeaders(accountId, userId) };
  }

  const trader = (index: number): Trader => traders[index - 1]!;

  beforeAll(async () => {
    db = createDb(databaseUrl as string);
    await seedInstruments(db);
    const competition = await db.competition.create({
      data: {
        name: 'QA auditoría del ranking',
        startsAt: new Date(NOW - MINUTE),
        endsAt: new Date(NOW + 24 * 60 * MINUTE),
        twoDayCutoffAt: new Date(CUTOFF_AT),
        initialBalance: '100000.00',
      },
    });
    competitionId = competition.id;
    // 55 a 60 se crean antes que el resto: sin operar, desempatan por la creación (R3).
    for (let i = 1; i <= ACCOUNTS; i++) {
      traders.push(await newTrader(i, i > 54 ? NOW - 30_000 : NOW - 1_000));
    }
    app = await startApi(db, ticks, { now: () => clock });

    // Antes del corte: compras y ventas distintas, en dos símbolos.
    at(NOW + 1_000);
    setPrices({ BTCUSD: '60000.00', ETHUSD: '3000.00' });
    for (let i = 1; i <= 20; i++) {
      at(NOW + 1_000 + i * 1_000);
      const symbol = i % 2 === 0 ? 'ETHUSD' : 'BTCUSD';
      await order(trader(i), { symbol, side: 'buy', amountUsd: 1_000 + 137 * i });
      if (i % 3 === 0) {
        await order(trader(i), {
          symbol,
          side: 'sell',
          quantity: symbol === 'BTCUSD' ? 0.001 : 0.01,
        });
      }
    }
    // Empate por retorno, desempate por número de fills (D-25, regla 2): 21 tiene 1, 22 tiene 2.
    at(NOW + 30_000);
    await order(trader(21), { symbol: 'BTCUSD', side: 'buy', quantity: 0.1 });
    await order(trader(22), { symbol: 'BTCUSD', side: 'buy', quantity: 0.05 });
    await order(trader(22), { symbol: 'BTCUSD', side: 'buy', quantity: 0.05 });
    // Empate por retorno y por fills, desempate por la hora del último fill (regla 3): 23 antes.
    at(NOW + 31_000);
    await order(trader(23), { symbol: 'ETHUSD', side: 'buy', quantity: 1 });
    at(NOW + 32_000);
    await order(trader(24), { symbol: 'ETHUSD', side: 'buy', quantity: 1 });
    // Cuentas que compran caro y quedan abajo.
    for (let i = 25; i <= 29; i++) {
      at(NOW + 33_000 + i * 100);
      await order(trader(i), { symbol: 'BTCUSD', side: 'buy', amountUsd: 20_000 });
    }
    // Precios nuevos: todas las posiciones se valoran distinto.
    at(NOW + 60_000);
    setPrices({ BTCUSD: '59876.54', ETHUSD: '3012.34' });
  });

  afterAll(async () => {
    await app?.close();
    await db?.$disconnect();
  });

  it('el libro contable cuadra con el saldo de cada cuenta (R2)', async () => {
    expect(await ledgerMismatches(db, competitionId)).toEqual([]);
  });

  it('A: el ranking en vivo es igual a la reconstrucción, con me dentro y fuera del top 50', async () => {
    at(NOW + 60_000 + PAST_CACHE_MS);
    const expected = await reconstructRanking(db, competitionId, null, prices);
    expect(expected).toHaveLength(ACCOUNTS);

    // Los empates armados existen y se resuelven como dice D-25.
    const rankOf = (index: number) => expected.find((r) => r.accountId === accountIdOf(index))!;
    expect(rankOf(21).returnMicro).toBe(rankOf(22).returnMicro);
    expect(rankOf(21).rank).toBeLessThan(rankOf(22).rank);
    expect(rankOf(23).returnMicro).toBe(rankOf(24).returnMicro);
    expect(rankOf(23).rank).toBeLessThan(rankOf(24).rank);

    const last = expected[ACCOUNTS - 1]!.accountId;
    const viewers = [1, 21, 40, 60].map(trader);
    viewers.push(traders.find((t) => t.accountId === last)!);
    for (const viewer of viewers) {
      const response = await leaderboard(viewer);
      expect(response.cutoff).toBe('live');
      expect({ rows: response.rows, me: response.me }).toEqual(
        expectedResponse(expected, viewer.accountId),
      );
    }
    expect(expectedResponse(expected, last).me?.rank).toBeGreaterThan(LEADERBOARD_TOP_N);
  });

  describe('B y C: foto del día 2', () => {
    let late: Trader;

    beforeAll(async () => {
      // Pasado el corte: más órdenes, otros precios y una cuenta nueva. Nada de esto entra en la foto.
      at(CUTOFF_AT + MINUTE);
      setPrices({ BTCUSD: '61000.00', ETHUSD: '2950.00' });
      await order(trader(30), { symbol: 'BTCUSD', side: 'buy', amountUsd: 50_000 });
      await order(trader(1), { symbol: 'BTCUSD', side: 'sell', quantity: 0.001 });
      await order(trader(25), { symbol: 'BTCUSD', side: 'sell', quantity: 0.1 });
      late = await newTrader(61, CUTOFF_AT + MINUTE);
      traders.push(late);

      at(CUTOFF_AT + 2 * MINUTE);
      await takeManualSnapshot(
        { db, ticks, now: () => clock },
        {
          competitionId,
          cutoff: 'two_day',
          order: 'Prueba de QA: auditoría del ranking contra el libro (R3).',
        },
      );
    });

    /** Los `bid` que usó la foto, de su fila en `audit_log` (D-19). */
    async function snapshotBids(): Promise<Map<string, string>> {
      const audit = await db.auditLog.findFirstOrThrow({
        where: { action: 'leaderboard.snapshot', entityId: `${competitionId}:two_day` },
      });
      const payload = audit.payload as {
        cutoffAt: number;
        ticks: { symbol: string; bid: string | null }[];
      };
      expect(payload.cutoffAt).toBe(CUTOFF_AT);
      return new Map(
        payload.ticks.flatMap(({ symbol, bid }) => (bid === null ? [] : [[symbol, bid] as const])),
      );
    }

    async function storedSnapshot() {
      const rows = await db.leaderboardSnapshot.findMany({
        where: { competitionId, cutoff: 'two_day' },
        orderBy: { rank: 'asc' },
      });
      return rows.map((row) => ({
        rank: row.rank,
        accountId: row.accountId,
        takenAt: row.takenAt.getTime(),
        equity: row.equity.toFixed(2),
        returnPct: row.returnPct.toFixed(6),
      }));
    }

    function asStored(rows: ReconstructedRow[]) {
      return rows.map((row) => ({
        rank: row.rank,
        accountId: row.accountId,
        takenAt: CUTOFF_AT,
        equity: (Number(row.equityCents) / 100).toFixed(2),
        returnPct: (Number(row.returnMicro) / 1_000_000).toFixed(6),
      }));
    }

    it('B: la foto es la reconstrucción a la hora del corte, en la base y en GET /leaderboard', async () => {
      const bids = await snapshotBids();
      const expected = await reconstructRanking(db, competitionId, new Date(CUTOFF_AT), bids);
      expect(expected).toHaveLength(ACCOUNTS);
      expect(await storedSnapshot()).toEqual(asStored(expected));

      for (const viewer of [1, 25, 30].map(trader)) {
        const response = await leaderboard(viewer, 'two_day');
        expect(response.asOf).toBe(CUTOFF_AT);
        expect({ rows: response.rows, me: response.me }).toEqual(
          expectedResponse(expected, viewer.accountId),
        );
      }

      // Lo ejecutado después del corte sí cambió el ranking en vivo: la foto lo dejó fuera a propósito.
      const live = await reconstructRanking(db, competitionId, null, prices);
      expect(live.map((r) => r.accountId)).not.toEqual(expected.map((r) => r.accountId));
    });

    it('B: la foto no cambia al seguir operando ni se puede tomar otra vez', async () => {
      const before = await storedSnapshot();
      at(CUTOFF_AT + 3 * MINUTE);
      setPrices({ BTCUSD: '62000.00', ETHUSD: '2900.00' });
      await order(trader(2), { symbol: 'ETHUSD', side: 'buy', amountUsd: 5_000 });
      await expect(
        takeManualSnapshot(
          { db, ticks, now: () => clock },
          { competitionId, cutoff: 'two_day', order: 'Segundo intento de QA, debe negarse.' },
        ),
      ).rejects.toThrow();
      expect(await storedSnapshot()).toEqual(before);
    });

    it('C: una cuenta creada después del corte no tiene puesto en la foto, pero sí en vivo', async () => {
      const photo = await leaderboard(late, 'two_day');
      expect(photo.me).toBeNull();
      expect(photo.rows.some((row) => row.isMe)).toBe(false);
      at(clock + PAST_CACHE_MS);
      expect((await leaderboard(late)).me).not.toBeNull();
    });
  });
});
