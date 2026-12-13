/**
 * R5 en `GET /leaderboard` (plan aprobado por el Gerente el 2026-12-13): el ranking no expone de
 * otras cuentas más de lo que fija el contrato (`leaderboardResponseSchema`: puesto, nombre visible,
 * retorno, equity e `isMe`), ni cruza competencias. Más DEF-007: las respuestas que dependen de la
 * cookie no mandan `Cache-Control: private, no-store`.
 *
 * Base propia `coin_qa_lb_exposure`. En el CI siempre corre; en local, sin `pnpm infra:up`, se omite.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../../apps/api/src/db/prisma.js';
import { seedInstruments } from '../../apps/api/src/db/seed-instruments.js';
import { createAccount } from '../../apps/api/src/modules/accounts/create-account.js';
import { generateEnrollmentCode } from '../../apps/api/src/modules/auth/enrollment-code.js';
import { MemoryTickSource } from '../../apps/api/src/modules/orders/tick-source.js';
import { takeManualSnapshot } from '../../apps/api/src/scripts/snapshot-cutoff.js';
import { prepareTestDatabase } from '../../apps/api/src/testing/test-database.js';
import { NOW, sessionHeaders, startApi, type Api, type SessionHeaders } from './api-harness.js';

const databaseUrl = await prepareTestDatabase('coin_qa_lb_exposure');

/** Campos que fija el contrato 2.1 (`packages/shared/src/leaderboard.ts`). */
const RESPONSE_KEYS = ['asOf', 'cutoff', 'me', 'rows'];
const ROW_KEYS = ['displayName', 'equity', 'isMe', 'rank', 'returnPct'];

type Member = {
  name: string;
  code: string;
  accountId: string;
  userId: string;
  competitionId: string;
  session: SessionHeaders;
};

describe.skipIf(!databaseUrl)('R5: GET /leaderboard no expone datos de otras cuentas', () => {
  let db: Db;
  let app: Api;
  const ticks = new MemoryTickSource();
  const members: Member[] = [];
  /** Lo que nunca debe salir en el ranking: ids, códigos y su hash, y la otra competencia. */
  const secrets: string[] = [];

  async function competition(name: string): Promise<string> {
    const created = await db.competition.create({
      data: {
        name,
        startsAt: new Date(NOW - 60_000),
        endsAt: new Date(NOW + 60 * 60_000),
        twoDayCutoffAt: new Date(NOW - 1_000),
        initialBalance: '100000.00',
      },
    });
    return created.id;
  }

  async function member(competitionId: string, name: string): Promise<Member> {
    const code = generateEnrollmentCode();
    const { accountId, userId } = await createAccount(db, {
      competitionId,
      displayName: name,
      enrollmentCode: code,
      now: new Date(NOW - 30_000),
    });
    const created = {
      name,
      code,
      accountId,
      userId,
      competitionId,
      session: sessionHeaders(accountId, userId),
    };
    members.push(created);
    return created;
  }

  async function get(url: string, headers: Record<string, string> = {}) {
    return app.inject({ method: 'GET', url, headers });
  }

  beforeAll(async () => {
    db = createDb(databaseUrl as string);
    await seedInstruments(db);
    const ours = await competition('QA R5 propia');
    const theirs = await competition('QA R5 ajena');
    for (const name of ['QA R5 Ana', 'QA R5 Beto', 'QA R5 Caro']) await member(ours, name);
    for (const name of ['QA R5 Ajena 1', 'QA R5 Ajena 2']) await member(theirs, name);
    const users = await db.user.findMany({ select: { id: true, loginId: true } });
    secrets.push(
      ours,
      theirs,
      ...members.flatMap((m) => [m.accountId, m.userId, m.code]),
      ...users.map((u) => u.loginId),
    );
    app = await startApi(db, ticks);
    for (const id of [ours, theirs]) {
      await takeManualSnapshot(
        { db, ticks, now: () => NOW },
        { competitionId: id, cutoff: 'two_day', order: 'Prueba de QA: R5 del ranking.' },
      );
    }
  });

  afterAll(async () => {
    await app?.close();
    await db?.$disconnect();
  });

  for (const cutoff of ['live', 'two_day'] as const) {
    it(`${cutoff}: solo los campos del contrato, sin ids ni códigos, en el cuerpo ni en las cabeceras`, async () => {
      for (const viewer of members) {
        const response = await get(`/leaderboard?cutoff=${cutoff}`, viewer.session);
        expect(response.statusCode, response.body).toBe(200);
        const body = response.json() as { rows: object[]; me: object | null };
        expect(Object.keys(body).sort()).toEqual(RESPONSE_KEYS);
        for (const row of [...body.rows, body.me]) {
          expect(row).not.toBeNull();
          expect(Object.keys(row as object).sort()).toEqual(ROW_KEYS);
        }
        const exposed = response.body + JSON.stringify(response.headers);
        for (const secret of secrets) expect(exposed).not.toContain(secret);
      }
    });

    it(`${cutoff}: isMe y me son solo de la cuenta de la cookie, y no se cruzan competencias`, async () => {
      for (const viewer of members) {
        const response = await get(`/leaderboard?cutoff=${cutoff}`, viewer.session);
        const body = response.json() as {
          rows: { displayName: string; isMe: boolean }[];
          me: { displayName: string } | null;
        };
        const sameCompetition = members.filter((m) => m.competitionId === viewer.competitionId);
        expect(body.rows.map((row) => row.displayName).sort()).toEqual(
          sameCompetition.map((m) => m.name).sort(),
        );
        expect(body.rows.filter((row) => row.isMe).map((row) => row.displayName)).toEqual([
          viewer.name,
        ]);
        expect(body.me?.displayName).toBe(viewer.name);
      }
    });
  }

  it('sin cookie responde 401 y no trae filas', async () => {
    for (const cutoff of ['live', 'two_day', 'thirty_day']) {
      const response = await get(`/leaderboard?cutoff=${cutoff}`);
      expect(response.statusCode).toBe(401);
      expect(response.json().error.code).toBe('unauthorized');
      for (const member of members) expect(response.body).not.toContain(member.name);
    }
  });

  it('un corte inválido responde 400 sin filas', async () => {
    const viewer = members[0]!;
    for (const query of [
      'cutoff=LIVE',
      'cutoff=two_day%3B',
      'cutoff=thirty_day%20',
      'cutoff=final',
      'cutoff=live&cutoff=two_day',
    ]) {
      const response = await get(`/leaderboard?${query}`, viewer.session);
      expect(response.statusCode, query).toBe(400);
      expect(response.json().error.code, query).toBe('validation_error');
      for (const member of members) expect(response.body).not.toContain(member.name);
    }
  });

  /** Respuestas que dependen de la cookie y que revisa DEF-007. */
  const PRIVATE_URLS = ['/leaderboard?cutoff=live', '/leaderboard?cutoff=two_day', '/account'];

  // Aparte del `it.fails`: si una de estas rutas deja de responder 200, se ve aquí en rojo y no
  // queda escondido como "fallo esperado" de DEF-007.
  it('las rutas de DEF-007 responden 200 con la cookie', async () => {
    for (const url of PRIVATE_URLS) {
      expect((await get(url, members[0]!.session)).statusCode, url).toBe(200);
    }
  });

  // DEF-007 (Baja, Backend): la respuesta depende de la cookie y no pide que nadie la guarde. Un
  // caché intermedio podría servir el "Tu puesto" o la cuenta de otro. Arreglo acordado:
  // `Cache-Control: private, no-store` (Gerente, P2, 2026-12-13). Solo la cabecera, sin el estado.
  it.fails(
    'DEF-007: GET /leaderboard y GET /account mandan Cache-Control: private, no-store',
    async () => {
      for (const url of PRIVATE_URLS) {
        const response = await get(url, members[0]!.session);
        const header = String(response.headers['cache-control'] ?? '');
        expect(header, url).toMatch(/\bprivate\b/);
        expect(header, url).toMatch(/\bno-store\b/);
      }
    },
  );
});
