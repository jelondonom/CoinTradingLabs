/**
 * Prepara la corrida de carga en local: recrea la base `coin_qa_load` con todas las migraciones,
 * carga los instrumentos, abre una competencia y crea `ACCOUNTS` cuentas sintéticas ("QA carga
 * NNN", sin datos personales). Los códigos van a `coin-qa-load.codes.csv` (ignorado por git, G6).
 *
 *   pnpm --filter @coin/api exec tsx ../../tests/load/setup-load.ts
 *
 * Al terminar la corrida: `cleanup-load.ts` borra la base, el Redis /7 y el archivo de códigos.
 */
import { writeFileSync } from 'node:fs';
import { createDb } from '../../apps/api/src/db/prisma.js';
import { seedInstruments } from '../../apps/api/src/db/seed-instruments.js';
import { createAccount } from '../../apps/api/src/modules/accounts/create-account.js';
import { generateEnrollmentCode } from '../../apps/api/src/modules/auth/enrollment-code.js';
import { prepareTestDatabase } from '../../apps/api/src/testing/test-database.js';
import { ADMIN_URL, CODES_FILE, LOAD_DB, assertLocal } from './load-env.js';

const ACCOUNTS = Number(process.env.ACCOUNTS ?? 450);

assertLocal(ADMIN_URL);
const databaseUrl = await prepareTestDatabase(LOAD_DB);
if (!databaseUrl) throw new Error('No hay Postgres en local: corre `pnpm infra:up`.');

const db = createDb(databaseUrl);
try {
  await seedInstruments(db);
  const now = Date.now();
  const competition = await db.competition.create({
    data: {
      name: 'QA carga local',
      startsAt: new Date(now - 60_000),
      endsAt: new Date(now + 24 * 60 * 60 * 1000),
      initialBalance: '100000.00',
    },
  });

  const lines = ['index,code'];
  for (let i = 1; i <= ACCOUNTS; i++) {
    const code = generateEnrollmentCode();
    await createAccount(db, {
      competitionId: competition.id,
      displayName: `QA carga ${String(i).padStart(3, '0')}`,
      enrollmentCode: code,
      now: new Date(now),
    });
    lines.push(`${i},${code}`);
  }
  writeFileSync(CODES_FILE, `${lines.join('\n')}\n`, { encoding: 'utf8', mode: 0o600 });
  console.log(`${ACCOUNTS} cuentas en ${LOAD_DB}; códigos en ${CODES_FILE}`);
  console.log(`DATABASE_URL para la API: ${databaseUrl}`);
} finally {
  await db.$disconnect();
}
