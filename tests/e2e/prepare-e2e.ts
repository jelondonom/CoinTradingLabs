/**
 * Prepara la base del E2E (lo llama el `globalSetup`, con `tsx` desde `@coin/api`):
 * recrea `coin_qa_e2e` con las migraciones, carga los instrumentos, abre una competencia, crea una
 * cuenta sintética por proyecto y por caso ("QA E2E <proyecto>-<caso>", sin datos personales),
 * guarda 2 horas de velas de 1 minuto de BTCUSD (el feed simulado no trae historial) y vacía
 * Redis `/8`. Los códigos van a `coin-qa-e2e.codes.csv`, ignorado por git (G6).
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

/** Precio inicial de BTCUSD en el feed simulado (`apps/market-data/src/price-simulator.ts`). */
const MOCK_BTC_START = 95_000;
const MINUTE = 60_000;

type SeedCandle = {
  symbol: string;
  interval: 'm1' | 'm5';
  openTime: Date;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
};

/**
 * 120 velas de 1 minuto que terminan en el minuto anterior, con un paso fijo (sin azar), y las de
 * 5 minutos que salen de ellas: market-data solo deriva velas mayores en vivo, y el E2E cambia a 5m.
 */
function syntheticCandles(now: number): SeedCandle[] {
  const minutes = minuteCandles(now);
  const fiveMinutes = new Map<number, SeedCandle>();
  for (const minute of minutes) {
    const start = Math.floor(minute.openTime.getTime() / (5 * MINUTE)) * 5 * MINUTE;
    const current = fiveMinutes.get(start);
    fiveMinutes.set(
      start,
      current
        ? {
            ...current,
            high: Math.max(Number(current.high), Number(minute.high)).toFixed(2),
            low: Math.min(Number(current.low), Number(minute.low)).toFixed(2),
            close: minute.close,
            volume: (Number(current.volume) + Number(minute.volume)).toFixed(2),
          }
        : { ...minute, interval: 'm5', openTime: new Date(start) },
    );
  }
  return [...minutes, ...fiveMinutes.values()];
}

function minuteCandles(now: number): SeedCandle[] {
  const last = Math.floor(now / MINUTE) * MINUTE - MINUTE;
  let price = MOCK_BTC_START;
  return Array.from({ length: 120 }, (_, i) => {
    const open = price;
    price = open + ((i % 7) - 3) * 12.5;
    return {
      symbol: 'BTCUSD',
      interval: 'm1',
      openTime: new Date(last - (119 - i) * MINUTE),
      open: open.toFixed(2),
      high: (Math.max(open, price) + 5).toFixed(2),
      low: (Math.min(open, price) - 5).toFixed(2),
      close: price.toFixed(2),
      volume: '1.5',
    };
  });
}

assertLocal(ADMIN_URL);
assertLocal(E2E_REDIS_URL);
const databaseUrl = await prepareTestDatabase(E2E_DB);
if (!databaseUrl) throw new Error('No hay Postgres en local: corre `pnpm infra:up`.');

const db = createDb(databaseUrl);
try {
  await seedInstruments(db);
  const now = Date.now();
  const competition = await db.competition.create({
    data: {
      name: 'QA E2E',
      startsAt: new Date(now - MINUTE),
      endsAt: new Date(now + 24 * 60 * MINUTE),
      initialBalance: '100000.00',
    },
  });
  const lines = ['key,code'];
  for (const project of PROJECTS) {
    for (const accountCase of ACCOUNT_CASES) {
      const key = accountKey(project, accountCase);
      const code = generateEnrollmentCode();
      await createAccount(db, {
        competitionId: competition.id,
        displayName: `QA E2E ${key}`,
        enrollmentCode: code,
        now: new Date(now),
      });
      lines.push(`${key},${code}`);
    }
  }
  writeFileSync(CODES_FILE, `${lines.join('\n')}\n`, { encoding: 'utf8', mode: 0o600 });
  await db.candle.createMany({ data: syntheticCandles(now) });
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
