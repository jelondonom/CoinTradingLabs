/**
 * `audit:leaderboard` da cero diferencias con el ranking de verdad, y ve cada una puesta a propósito. Sin
 * esto, un error en el comando daría "0 diferencias" el día de la premiación. Base propia
 * `coin_qa_audit_cli`; cada cambio se hace en una transacción que se deshace.
 */
import { randomUUID } from 'node:crypto';
import { leaderboardResponseSchema } from '@coin/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db, type Tx } from '../../apps/api/src/db/prisma.js';
import { seedInstruments } from '../../apps/api/src/db/seed-instruments.js';
import { createAccount } from '../../apps/api/src/modules/accounts/create-account.js';
import { generateEnrollmentCode } from '../../apps/api/src/modules/auth/enrollment-code.js';
import { MemoryTickSource } from '../../apps/api/src/modules/orders/tick-source.js';
import { takeManualSnapshot } from '../../apps/api/src/scripts/snapshot-cutoff.js';
import { prepareTestDatabase } from '../../apps/api/src/testing/test-database.js';
import { NOW, sessionHeaders, startApi, type Api } from '../security/api-harness.js';
import { auditLive, auditSnapshot, readOnly, type LiveSource } from './audit-leaderboard.js';

const databaseUrl = await prepareTestDatabase('coin_qa_audit_cli');

const CUTOFF_AT = NOW + 60_000;

describe.skipIf(!databaseUrl)('audit:leaderboard', () => {
  let db: Db;
  let app: Api;
  let competitionId: string;
  let clock = NOW;
  let bid = '60000.00';
  const ticks = new MemoryTickSource();
  const traders: { accountId: string; headers: { cookie: string } }[] = [];

  function setPrice(value: string): void {
    bid = value;
    ticks.set('BTCUSD', { bid, ask: (Number(bid) + 10).toFixed(2), ts: clock });
  }

  /** La API de la prueba, con su reloj y sus precios. */
  const live: LiveSource = {
    now: () => clock,
    // Deja correr lo pendiente; la espera de verdad solo adelanta el reloj de la prueba.
    sleep: async (ms) => {
      if (ms > 1_000) clock += ms + 1;
      await new Promise((resolve) => setTimeout(resolve, 1));
    },
    readBids: async () => new Map([['BTCUSD', bid]]),
    readRankings: () =>
      Promise.all(
        traders.map(async ({ accountId, headers }) => {
          const response = await app.inject({ url: '/leaderboard?cutoff=live', headers });
          expect(response.statusCode, response.body).toBe(200);
          return { accountId, response: leaderboardResponseSchema.parse(response.json()) };
        }),
      ),
  };

  beforeAll(async () => {
    db = createDb(databaseUrl as string);
    await seedInstruments(db);
    ({ id: competitionId } = await db.competition.create({
      data: {
        name: 'QA audit:leaderboard',
        startsAt: new Date(NOW - 60_000),
        endsAt: new Date(NOW + 60 * 60_000),
        twoDayCutoffAt: new Date(CUTOFF_AT),
        initialBalance: '100000.00',
      },
    }));
    app = await startApi(db, ticks, { now: () => clock });
    for (let i = 1; i <= 5; i++) {
      const { accountId, userId } = await createAccount(db, {
        competitionId,
        displayName: `QA auditor ${i}`,
        enrollmentCode: generateEnrollmentCode(),
        now: new Date(NOW - 1_000),
      });
      const headers = sessionHeaders(accountId, userId);
      traders.push({ accountId, headers });
      setPrice('60000.00');
      const response = await app.inject({
        method: 'POST',
        url: '/orders',
        headers,
        payload: {
          symbol: 'BTCUSD',
          side: 'buy',
          quantity: i / 100,
          type: 'market',
          clientOrderId: randomUUID(),
        },
      });
      expect(response.json().status, response.body).toBe('filled');
    }
    clock = CUTOFF_AT + 1_000;
    setPrice('61234.56');
    await takeManualSnapshot(
      { db, ticks, now: () => clock },
      { competitionId, cutoff: 'two_day', order: 'Prueba de QA de audit:leaderboard.' },
    );
  });

  afterAll(async () => {
    await app?.close();
    await db?.$disconnect();
  });

  /** Lo que ve `audit` con `sql` aplicado, que después se deshace. */
  async function withChange<T>(sql: string[], audit: (tx: Tx) => Promise<T>): Promise<T> {
    const undo = new Error('se deshace');
    let result: T | undefined;
    await db
      .$transaction(async (tx) => {
        for (const statement of sql) await tx.$executeRawUnsafe(statement);
        result = await audit(tx);
        throw undo;
      })
      .catch((error: unknown) => {
        if (error !== undo) throw error;
      });
    return result as T;
  }

  describe('la foto de un corte', () => {
    /** La foto solo admite inserciones: para dañarla hay que apagar esa protección. */
    const UNLOCK = 'ALTER TABLE leaderboard_snapshots DISABLE TRIGGER USER';

    it('sin cambios, cero diferencias', async () => {
      const result = await readOnly(db, true, (tx) => auditSnapshot(tx, competitionId, 'two_day'));
      expect(result).toMatchObject({ accounts: 5, problems: [] });
    });

    it.each([
      [
        'un equity con un centavo de más',
        [UNLOCK, 'UPDATE leaderboard_snapshots SET equity = equity + 0.01 WHERE rank = 2'],
        /equity .* debe ser/,
      ],
      [
        'un retorno distinto',
        [
          UNLOCK,
          'UPDATE leaderboard_snapshots SET return_pct = return_pct + 0.000001 WHERE rank = 2',
        ],
        /retorno .* debe ser/,
      ],
      [
        'un puesto distinto',
        [UNLOCK, 'UPDATE leaderboard_snapshots SET rank = 9 WHERE rank = 2'],
        /puesto 9, debe ser 2/,
      ],
      [
        'una cuenta que falta',
        [UNLOCK, 'DELETE FROM leaderboard_snapshots WHERE rank = 5'],
        /falta en la foto; le toca el puesto 5/,
      ],
      [
        'una cuenta creada después del corte',
        [
          `UPDATE accounts SET created_at = to_timestamp(${CUTOFF_AT / 1000 + 1})
          WHERE id = (SELECT account_id FROM leaderboard_snapshots WHERE rank = 5)`,
        ],
        /está en la foto y no le toca/,
      ],
      [
        'un saldo que no es el de su libro',
        [
          `UPDATE accounts SET balance = balance + 1
          WHERE id = (SELECT account_id FROM leaderboard_snapshots WHERE rank = 1)`,
        ],
        /el saldo no es la suma de su libro/,
      ],
      [
        'un corte movido después de la foto',
        [`UPDATE competitions SET two_day_cutoff_at = two_day_cutoff_at + interval '1 minute'`],
        /el corte de la competencia/,
      ],
    ])('ve %s', async (_name, sql, message) => {
      const { problems } = await withChange(sql, (tx) =>
        auditSnapshot(tx, competitionId, 'two_day'),
      );
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(message);
    });

    it('sin foto, falla: no es lo mismo que cero diferencias', async () => {
      await expect(auditSnapshot(db, competitionId, 'thirty_day')).rejects.toThrow('0 fotos');
    });

    it('no puede escribir en la base', async () => {
      await expect(
        readOnly(db, true, (tx) => tx.$executeRaw`UPDATE accounts SET balance = 0`),
      ).rejects.toThrow('read-only');
    });
  });

  describe('el ranking en vivo', () => {
    it('sin cambios, cero diferencias al primer intento', async () => {
      clock += 10_000;
      const result = await readOnly(db, false, (tx) => auditLive(tx, competitionId, live));
      expect(result).toMatchObject({ accounts: 5, problems: [] });
      expect(result.notes[0]).toContain('visto por 5 cuentas (intento 1)');
    });

    it('un ranking calculado antes de empezar no sirve: espera al siguiente', async () => {
      clock += 10_000;
      await live.readRankings();
      clock += 1_000;
      const result = await auditLive(db, competitionId, live);
      expect(result.problems).toEqual([]);
      expect(result.notes[0]).toContain('intento 2');
    });

    it('si el precio cambia durante la lectura, lo encuentra igual', async () => {
      clock += 10_000;
      const readRankings = () => {
        setPrice('59000.00');
        return live.readRankings();
      };
      const result = await auditLive(db, competitionId, { ...live, readRankings });
      expect(result.problems).toEqual([]);
    });

    it('ve un puesto que la API muestra mal a una sola cuenta', async () => {
      clock += 10_000;
      const readRankings = async () => {
        const rankings = await live.readRankings();
        const last = rankings[4]!;
        last.response = { ...last.response, me: { ...last.response.me!, equity: 1 } };
        return rankings;
      };
      const { problems } = await auditLive(db, competitionId, { ...live, readRankings });
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(/su puesto: muestra puesto \d, equity 1,/);
    });

    it('ve una compra que la API no contó', async () => {
      clock += 10_000;
      const { problems } = await withChange(
        [
          `UPDATE fills SET quantity = quantity + 0.001
           WHERE id = (SELECT id FROM fills ORDER BY created_at LIMIT 1)`,
        ],
        (tx) => auditLive(tx, competitionId, live),
      );
      expect(problems).toHaveLength(1);
    });
  });
});
