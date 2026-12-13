import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../db/prisma.js';
import { seedInstruments } from '../db/seed-instruments.js';
import { hashEnrollmentCode } from '../modules/auth/enrollment-code.js';
import { MemoryTickSource } from '../modules/orders/tick-source.js';
import { prepareTestDatabase } from '../testing/test-database.js';
import { ScriptError } from './cli.js';
import { createCompetition, parseInstant, updateCompetition } from './create-competition.js';
import { parseCsv } from './csv.js';
import { importAccounts } from './import-accounts.js';
import { takeManualSnapshot } from './snapshot-cutoff.js';

/** Base propia: estos tests crean competencias y cuentas a montones. */
const databaseUrl = await prepareTestDatabase('coin_api_test_scripts');

const FIXTURE = new URL('./fixtures/asistentes.ejemplo.csv', import.meta.url);
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'coin-reparto-'));
}

function writeList(lines: string[]): string {
  const path = join(tempDir(), 'asistentes.csv');
  writeFileSync(path, lines.join('\n'));
  return path;
}

describe.skipIf(!databaseUrl)('scripts de la tarea 10 (D-20)', () => {
  let db: Db;
  const now = new Date();

  beforeAll(async () => {
    db = createDb(databaseUrl as string);
    await seedInstruments(db);
  });

  afterAll(async () => {
    await db?.$disconnect();
  });

  let competitionCount = 0;
  /** Competencia que empezó hace una hora y termina en 30 días. */
  async function runningCompetition(): Promise<string> {
    competitionCount += 1;
    const lines = await createCompetition(db, {
      name: `Competencia ficticia ${competitionCount}`,
      startsAt: new Date(now.getTime() - HOUR),
      twoDayCutoffAt: new Date(now.getTime() + 2 * DAY),
      endsAt: new Date(now.getTime() + 30 * DAY),
    });
    const id = /Competencia ([0-9a-f-]{36})/.exec(lines.join('\n'))?.[1];
    if (!id) throw new Error('Sin id de competencia.');
    return id;
  }

  describe('import-accounts', () => {
    it('crea las cuentas y los dos archivos; los códigos sirven y la base no guarda fullName ni email', async () => {
      const competitionId = await runningCompetition();
      const dir = tempDir();
      const output = join(dir, 'asistentes.codes.csv');
      const lines = await importAccounts(db, {
        input: fileURLToPath(FIXTURE),
        output,
        competitionId,
        now,
      });
      const summary = lines.join('\n');
      expect(summary).toContain('6 cuentas creadas');
      expect(readdirSync(dir).sort()).toEqual(['asistentes.codes.csv', 'asistentes.cuentas.csv']);

      const codes = parseCsv(readFileSync(output, 'utf8')).map((row) => row.fields);
      const accounts = parseCsv(readFileSync(join(dir, 'asistentes.cuentas.csv'), 'utf8')).map(
        (row) => row.fields,
      );
      expect(codes[0]).toEqual(['fullName', 'displayName', 'code', 'email']);
      expect(accounts[0]).toEqual(['accountId', 'fullName', 'displayName', 'email']);
      expect(codes).toHaveLength(7);
      expect(codes[2]).toEqual(['Martínez, Julián Andrés', 'Julián M.', expect.any(String), '']);
      // Ningún código sale en el resumen.
      for (const row of codes.slice(1)) expect(summary).not.toContain(row[2] as string);

      for (const [index, row] of codes.slice(1).entries()) {
        const [, displayName, code] = row as [string, string, string];
        const user = await db.user.findUniqueOrThrow({
          where: { loginId: hashEnrollmentCode(code) },
          include: { account: { include: { ledgerEntries: true } } },
        });
        expect(user.displayName).toBe(displayName);
        expect(user.account?.id).toBe(accounts[index + 1]?.[0]);
        expect(user.account?.competitionId).toBe(competitionId);
        expect(user.account?.balance.toFixed(2)).toBe('100000.00');
        expect(user.account?.ledgerEntries.map((entry) => entry.type)).toEqual(['initial_deposit']);
      }
      const audit = JSON.stringify(
        await db.auditLog.findMany({
          where: { account: { competitionId } },
          select: { payload: true },
        }),
      );
      expect(audit).not.toContain('Valentina Ríos Ospina');
      expect(audit).not.toContain('valentina.rios@ejemplo.test');
    });

    it('se niega a repetir sin --append; con --append agrega con archivos nuevos', async () => {
      const competitionId = await runningCompetition();
      const input = writeList(['fullName,displayName', 'Ana Ficticia,Ana F.']);
      await importAccounts(db, {
        input,
        output: join(tempDir(), 'a.codes.csv'),
        competitionId,
        now,
      });

      const dir = tempDir();
      await expect(
        importAccounts(db, { input, output: join(dir, 'b.codes.csv'), competitionId, now }),
      ).rejects.toThrow('ya tiene 1 cuentas');
      expect(readdirSync(dir)).toEqual([]);

      const late = writeList(['fullName,displayName', 'Beto Tardío,Beto T.']);
      await importAccounts(db, {
        input: late,
        output: join(dir, 'tardios.codes.csv'),
        competitionId,
        append: true,
        now,
      });
      expect(await db.account.count({ where: { competitionId } })).toBe(2);
      expect(readFileSync(join(dir, 'tardios.cuentas.csv'), 'utf8')).toContain('Beto Tardío');
    });

    it('todo o nada: si una cuenta falla a la mitad no queda ni una cuenta ni un archivo', async () => {
      const competitionId = await runningCompetition();
      const input = writeList([
        'fullName,displayName',
        'Uno Ficticio,Uno F.',
        'Dos Ficticio,Falla F.',
        'Tres Ficticio,Tres F.',
      ]);
      await db.$executeRawUnsafe(
        `CREATE OR REPLACE FUNCTION test_falla_usuario() RETURNS trigger AS $$
         BEGIN
           IF NEW.display_name = 'Falla F.' THEN RAISE EXCEPTION 'falla de prueba'; END IF;
           RETURN NEW;
         END $$ LANGUAGE plpgsql`,
      );
      await db.$executeRawUnsafe(
        'CREATE TRIGGER test_falla_usuario BEFORE INSERT ON users FOR EACH ROW EXECUTE FUNCTION test_falla_usuario()',
      );
      const dir = tempDir();
      try {
        await expect(
          importAccounts(db, { input, output: join(dir, 'x.codes.csv'), competitionId, now }),
        ).rejects.toThrow('falla de prueba');
      } finally {
        await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS test_falla_usuario ON users');
      }
      expect(await db.account.count({ where: { competitionId } })).toBe(0);
      expect(await db.user.count({ where: { displayName: 'Uno F.' } })).toBe(0);
      expect(readdirSync(dir)).toEqual([]);
    });

    it('una lista con errores no crea nada y dice las líneas', async () => {
      const competitionId = await runningCompetition();
      const input = writeList(['fullName,displayName', 'Ana Ficticia,Ana F.', ',Sin nombre']);
      const dir = tempDir();
      const error = await importAccounts(db, {
        input,
        output: join(dir, 'x.codes.csv'),
        competitionId,
        now,
      }).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(ScriptError);
      expect((error as ScriptError).lines).toEqual([
        'La lista tiene errores; no se creó nada:',
        'línea 3: fullName está vacío',
      ]);
      expect(await db.account.count({ where: { competitionId } })).toBe(0);
      expect(readdirSync(dir)).toEqual([]);
    });

    it('--dry-run valida y no escribe nada', async () => {
      const competitionId = await runningCompetition();
      const dir = tempDir();
      const lines = await importAccounts(db, {
        input: writeList(['fullName,displayName', 'Ana Ficticia,Ana F.']),
        output: join(dir, 'x.codes.csv'),
        competitionId,
        dryRun: true,
        now,
      });
      expect(lines[0]).toContain('1 cuentas');
      expect(await db.account.count({ where: { competitionId } })).toBe(0);
      expect(readdirSync(dir)).toEqual([]);
    });

    it('con varias competencias exige --competition; una inexistente es error', async () => {
      await runningCompetition();
      const input = writeList(['fullName,displayName', 'Ana Ficticia,Ana F.']);
      await expect(
        importAccounts(db, { input, output: join(tempDir(), 'x.codes.csv'), now }),
      ).rejects.toThrow('indica cuál con --competition');
      await expect(
        importAccounts(db, {
          input,
          output: join(tempDir(), 'x.codes.csv'),
          competitionId: '00000000-0000-4000-8000-000000000000',
          now,
        }),
      ).rejects.toThrow('No existe la competencia');
    });
  });

  describe('create-competition', () => {
    it('fechas con zona obligatoria y en orden', async () => {
      expect(parseInstant('starts-at', '2027-10-25T13:00:00-05:00').toISOString()).toBe(
        '2027-10-25T18:00:00.000Z',
      );
      expect(() => parseInstant('starts-at', '2027-10-25T13:00:00')).toThrow('zona horaria');
      expect(() => parseInstant('starts-at', '25/10/2027')).toThrow(ScriptError);
      await expect(
        createCompetition(db, {
          name: 'Fechas al revés',
          startsAt: new Date(now.getTime() + DAY),
          twoDayCutoffAt: new Date(now.getTime() + 40 * DAY),
          endsAt: new Date(now.getTime() + 30 * DAY),
        }),
      ).rejects.toThrow('inicio < corte del día 2 <= fin');
    });

    it('no repite nombre; corrige fechas solo antes del inicio (S2)', async () => {
      const future = {
        name: 'Competencia futura ficticia',
        startsAt: new Date(now.getTime() + DAY),
        twoDayCutoffAt: new Date(now.getTime() + 3 * DAY),
        endsAt: new Date(now.getTime() + 31 * DAY),
      };
      const created = await createCompetition(db, future);
      const id = /Competencia ([0-9a-f-]{36})/.exec(created.join('\n'))?.[1] as string;
      await expect(createCompetition(db, future)).rejects.toThrow('Ya existe una competencia');

      const later = new Date(now.getTime() + 4 * DAY);
      await updateCompetition(db, id, { twoDayCutoffAt: later }, now);
      expect((await db.competition.findUniqueOrThrow({ where: { id } })).twoDayCutoffAt).toEqual(
        later,
      );

      const running = await runningCompetition();
      await expect(
        updateCompetition(db, running, { endsAt: new Date(now.getTime() + 40 * DAY) }, now),
      ).rejects.toThrow('ya empezó');
      // Una corrección no puede mover el inicio al pasado (S2).
      await expect(
        updateCompetition(db, id, { startsAt: new Date(now.getTime() - HOUR) }, now),
      ).rejects.toThrow('El nuevo inicio ya pasó');
      // Al instante del inicio ya cuenta como empezada.
      await expect(updateCompetition(db, id, { name: 'Otra' }, future.startsAt)).rejects.toThrow(
        'ya empezó',
      );
    });
  });

  describe('snapshot-cutoff (foto manual con orden del Gerente)', () => {
    it('toma la foto con los precios de ahora y deja la orden en la auditoría; una sola vez', async () => {
      competitionCount += 1;
      const competition = await db.competition.create({
        data: {
          name: `Corte vencido ${competitionCount}`,
          startsAt: new Date(now.getTime() - 3 * DAY),
          twoDayCutoffAt: new Date(now.getTime() - HOUR),
          endsAt: new Date(now.getTime() + 27 * DAY),
          initialBalance: '100000.00',
        },
      });
      await importAccounts(db, {
        input: writeList(['fullName,displayName', 'Ana Ficticia,Ana F.', 'Beto Ficticio,Beto F.']),
        output: join(tempDir(), 'x.codes.csv'),
        competitionId: competition.id,
        now: new Date(now.getTime() - 2 * DAY),
      });
      const ticks = new MemoryTickSource();
      ticks.set('BTCUSD', { bid: '60000.00', ask: '60010.00', ts: now.getTime() });
      const deps = { db, ticks, now: () => now.getTime() };
      const order = 'Gerente, 2026-12-12: tomar la foto two_day con los precios de ahora.';

      const lines = await takeManualSnapshot(deps, {
        competitionId: competition.id,
        cutoff: 'two_day',
        order,
      });
      expect(lines[0]).toContain('2 cuentas');
      expect(lines[1]).toContain('60 min después del corte');
      // BTCUSD tiene precio de ahora; los otros símbolos no tienen y se avisa.
      expect(lines.some((line) => line.includes('BTCUSD'))).toBe(false);
      expect(lines.some((line) => line.includes('sin precio'))).toBe(true);
      expect(await db.leaderboardSnapshot.count({ where: { competitionId: competition.id } })).toBe(
        2,
      );
      const audit = await db.auditLog.findFirstOrThrow({
        where: { action: 'leaderboard.snapshot', entityId: `${competition.id}:two_day` },
      });
      expect(audit.payload).toMatchObject({ source: 'manual', order, cutoff: 'two_day' });

      await expect(
        takeManualSnapshot(deps, { competitionId: competition.id, cutoff: 'two_day', order }),
      ).rejects.toThrow('ya existe');
      await expect(
        takeManualSnapshot(deps, { competitionId: competition.id, cutoff: 'thirty_day', order }),
      ).rejects.toThrow('todavía no llega');
      await expect(
        takeManualSnapshot(deps, { competitionId: competition.id, cutoff: 'live', order }),
      ).rejects.toThrow('two_day o thirty_day');
      await expect(
        takeManualSnapshot(deps, { competitionId: competition.id, cutoff: 'two_day', order: 'ok' }),
      ).rejects.toThrow('orden del Gerente');
    });
  });
});
