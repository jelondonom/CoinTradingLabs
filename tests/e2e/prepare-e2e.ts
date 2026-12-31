/**
 * Prepara la base del E2E (lo llama el `globalSetup`, con `tsx` desde `@coin/api`):
 * recrea `coin_qa_e2e` con las migraciones, carga los instrumentos, crea una competencia abierta y otra
 * que empieza mañana, crea una cuenta sintética por proyecto y por caso ("QA E2E <proyecto>-<caso>", sin
 * datos personales) y vacía Redis `/8`. Sin velas: con `FEED=mock`, market-data no lee las de Postgres
 * (PR #91). Los códigos van a `coin-qa-e2e.codes.csv`, ignorado por git (G6).
 */
import { writeFileSync } from 'node:fs';
import { createDb } from '../../apps/api/src/db/prisma.js';
import { seedInstruments } from '../../apps/api/src/db/seed-instruments.js';
import { createAccount } from '../../apps/api/src/modules/accounts/create-account.js';
import { generateEnrollmentCode } from '../../apps/api/src/modules/auth/enrollment-code.js';
import { prepareTestDatabase } from '../../apps/api/src/testing/test-database.js';
import { RedisLite } from '../load/redis-lite.js';
import {
  ACCOUNT_CASES,
  ADMIN_URL,
  CODES_FILE,
  E2E_DB,
  E2E_REDIS_URL,
  PROJECTS,
  accountKey,
  assertLocal,
  redisDbIndex,
} from './e2e-env.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

assertLocal(ADMIN_URL);
assertLocal(E2E_REDIS_URL);
const databaseUrl = await prepareTestDatabase(E2E_DB);
if (!databaseUrl) throw new Error('No hay Postgres en local: corre `pnpm infra:up`.');

const db = createDb(databaseUrl);
try {
  await seedInstruments(db);
  const now = Date.now();
  const openCompetition = (name: string, startsAt: number) =>
    db.competition.create({
      data: {
        name,
        startsAt: new Date(startsAt),
        endsAt: new Date(startsAt + DAY),
        initialBalance: '100000.00',
      },
    });
  const competition = await openCompetition('QA E2E', now - MINUTE);
  const notStarted = await openCompetition('QA E2E sin empezar', now + DAY);
  const lines = ['key,code'];
  for (const project of PROJECTS) {
    for (const accountCase of ACCOUNT_CASES) {
      const key = accountKey(project, accountCase);
      const code = generateEnrollmentCode();
      await createAccount(db, {
        competitionId: (accountCase === 'early' ? notStarted : competition).id,
        displayName: `QA E2E ${key}`,
        enrollmentCode: code,
        now: new Date(now),
      });
      lines.push(`${key},${code}`);
    }
  }
  writeFileSync(CODES_FILE, `${lines.join('\n')}\n`, { encoding: 'utf8', mode: 0o600 });
} finally {
  await db.$disconnect();
}

const redis = await RedisLite.open(E2E_REDIS_URL, redisDbIndex(E2E_REDIS_URL));
try {
  await redis.command('FLUSHDB');
} finally {
  redis.close();
}
console.log(`E2E: base ${E2E_DB} lista; códigos en ${CODES_FILE}`);
