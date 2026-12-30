/**
 * Auditoría del ranking a mano (R3, D-19), solo lectura: antes de premiar y en las pruebas de staging.
 * Compara lo que guarda o muestra la API con la reconstrucción propia desde el libro contable.
 *
 *   pnpm --filter @coin/qa audit:leaderboard --competition <id> --cutoff two_day|thirty_day
 *   pnpm --filter @coin/qa audit:leaderboard --competition <id> --cutoff live --codes <archivo>.codes.csv
 *
 * - Un corte: su foto entera (`leaderboard_snapshots`), con los precios que quedaron en `audit_log`.
 * - En vivo: `GET /leaderboard` con cada cuenta del archivo, que inician sesión. Sin nadie operando.
 *
 * Lee `DATABASE_URL`; en vivo, también `REDIS_URL` y `API_URL`. La base se abre en una transacción de
 * solo lectura. Sale con 1 si hay una diferencia. En el servidor: `tests/audit/README.md`.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';
import {
  LEADERBOARD_TOP_N,
  SYMBOLS,
  leaderboardCutoffSchema,
  leaderboardResponseSchema,
  loginResponseSchema,
  type LeaderboardCutoff,
  type LeaderboardResponse,
  type LeaderboardRow,
} from '@coin/shared';
import { createDb, type Db, type Tx } from '../../apps/api/src/db/prisma.js';
import { LIVE_CACHE_MS } from '../../apps/api/src/modules/leaderboard/leaderboard.js';
import { lastTickKey } from '../../apps/api/src/modules/orders/tick-source.js';
import { isMain, userPath } from '../../apps/api/src/scripts/cli.js';
import { parseCsv } from '../../apps/api/src/scripts/csv.js';
import {
  ledgerMismatches,
  reconstructRanking,
  scaled,
  type ReconstructedRow,
} from './reconstruct-ranking.js';

type SnapshotCutoff = Exclude<LeaderboardCutoff, 'live'>;
type Bids = ReadonlyMap<string, string>;
/** `problems` vacío es que no hay diferencias. */
export type AuditResult = { accounts: number; problems: string[]; notes: string[] };
/** Lo que respondió `GET /leaderboard` a una cuenta. */
export type SeenRanking = { accountId: string; response: LeaderboardResponse };

/** Intentos de la auditoría en vivo: si el precio cambia en plena lectura, se repite. */
const LIVE_ATTEMPTS = 10;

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

export function expectedResponse(rows: ReconstructedRow[], viewer: string) {
  const mine = rows.find((row) => row.accountId === viewer);
  return {
    rows: rows.slice(0, LEADERBOARD_TOP_N).map((row) => expectedRow(row, viewer)),
    me: mine ? expectedRow(mine, viewer) : null,
  };
}

async function ledgerProblems(db: Db | Tx, competitionId: string): Promise<string[]> {
  const accounts = await ledgerMismatches(db, competitionId);
  return accounts.map((id) => `Cuenta ${id}: el saldo no es la suma de su libro.`);
}

/** La foto de un corte contra el libro a esa hora, cuenta por cuenta. */
export async function auditSnapshot(
  db: Db | Tx,
  competitionId: string,
  cutoff: SnapshotCutoff,
): Promise<AuditResult> {
  const competition = await db.competition.findUnique({ where: { id: competitionId } });
  if (!competition) throw new Error(`No existe la competencia ${competitionId}.`);
  const cutoffAt = cutoff === 'two_day' ? competition.twoDayCutoffAt : competition.endsAt;
  const records = await db.auditLog.findMany({
    where: { action: 'leaderboard.snapshot', entityId: `${competitionId}:${cutoff}` },
  });
  const [record] = records;
  if (!record || records.length > 1) {
    throw new Error(`Hay ${records.length} fotos de ${cutoff} en audit_log; debe haber una.`);
  }
  const taken = record.payload as {
    cutoffAt: number;
    source: string;
    driftMs: number;
    ticks: { symbol: string; bid: string | null }[];
  };
  const bids = new Map(
    taken.ticks.flatMap(({ symbol, bid }) => (bid === null ? [] : [[symbol, bid] as const])),
  );
  const at = new Date(taken.cutoffAt);
  const problems = await ledgerProblems(db, competitionId);
  if (cutoffAt?.getTime() !== taken.cutoffAt) {
    problems.push(
      `La foto es de ${at.toISOString()} y el corte de la competencia, ${cutoffAt?.toISOString()}.`,
    );
  }

  const expected = await reconstructRanking(db, competitionId, at, bids);
  const stored = await db.leaderboardSnapshot.findMany({ where: { competitionId, cutoff } });
  const storedOf = new Map(stored.map((row) => [row.accountId, row]));
  for (const row of expected) {
    const saved = storedOf.get(row.accountId);
    storedOf.delete(row.accountId);
    if (!saved) {
      problems.push(`Cuenta ${row.accountId}: falta en la foto; le toca el puesto ${row.rank}.`);
      continue;
    }
    const wrong = [
      saved.rank !== row.rank && `puesto ${saved.rank}, debe ser ${row.rank}`,
      scaled(saved.equity.toFixed(), 2) !== row.equityCents &&
        `equity ${saved.equity.toFixed(2)}, debe ser ${Number(row.equityCents) / 100}`,
      scaled(saved.returnPct.toFixed(), 6) !== row.returnMicro &&
        `retorno ${saved.returnPct.toFixed(6)}, debe ser ${Number(row.returnMicro) / 1_000_000}`,
      saved.takenAt.getTime() !== taken.cutoffAt && `hora ${saved.takenAt.toISOString()}`,
    ].filter(Boolean);
    if (wrong.length > 0) problems.push(`Cuenta ${row.accountId}: ${wrong.join('; ')}.`);
  }
  for (const accountId of storedOf.keys()) {
    problems.push(`Cuenta ${accountId}: está en la foto y no le toca.`);
  }
  return {
    accounts: expected.length,
    problems,
    notes: [
      `Foto de ${at.toISOString()} (${taken.source}); precios leídos ${taken.driftMs / 1000} s después.`,
    ],
  };
}

/** Los precios que hubo mientras corría `read`, en orden y con la hora en que se vio cada uno. */
async function watchBids<T>(
  live: Pick<LiveSource, 'readBids' | 'now'>,
  read: () => Promise<T>,
): Promise<{ result: T; seen: { at: number; bids: Bids }[] }> {
  const seen: { at: number; bids: Bids }[] = [];
  const sample = async (): Promise<void> => {
    const at = live.now();
    const bids = await live.readBids();
    const last = seen.at(-1)?.bids;
    if (!last || JSON.stringify([...last]) !== JSON.stringify([...bids])) seen.push({ at, bids });
  };
  await sample();
  let done = false;
  const reading = read().finally(() => (done = true));
  const sampling = (async () => {
    // Sin pausa: con 31 símbolos que cambian varias veces por segundo, cada combinación dura poco.
    while (!done) {
      await new Promise((resolve) => setImmediate(resolve));
      await sample();
    }
  })();
  const [result] = await Promise.all([reading, sampling]);
  return { result, seen };
}

export type LiveSource = {
  /** El último `bid` de cada símbolo, leídos todos a la vez. */
  readBids(): Promise<Bids>;
  /** `GET /leaderboard` con cada cuenta. */
  readRankings(): Promise<SeenRanking[]>;
  now(): number;
  sleep(ms: number): Promise<void>;
};

/**
 * El ranking en vivo contra el libro. La API no dice con qué precios lo calculó, así que se prueban los
 * que hubo durante la lectura: pasa si con alguno todas las respuestas son iguales.
 */
export async function auditLive(
  db: Db | Tx,
  competitionId: string,
  live: LiveSource,
): Promise<AuditResult> {
  let problems: string[] = [];
  let accounts = 0;
  for (let attempt = 1; attempt <= LIVE_ATTEMPTS; attempt++) {
    const startedAt = live.now();
    const { result: rankings, seen } = await watchBids(live, () => live.readRankings());
    const asOf = rankings[0]?.response.asOf;
    if (asOf === undefined) throw new Error('No hay cuentas con las que leer el ranking.');
    problems = ['La API cambió de ranking en plena lectura.'];
    // Con un ranking calculado antes de empezar a mirar los precios no se sabe cuáles usó.
    if (asOf >= startedAt && rankings.every(({ response }) => response.asOf === asOf)) {
      const usable = seen.filter((_, i) => (seen[i + 1]?.at ?? Infinity) >= asOf);
      for (const { bids } of usable) {
        const expected = await reconstructRanking(db, competitionId, null, bids);
        accounts = expected.length;
        const wrong = ({ accountId, response }: SeenRanking): string[] => {
          const difference = firstDifference(response, expectedResponse(expected, accountId));
          return difference ? [`Cuenta ${accountId}: ${difference}`] : [];
        };
        // Con otros precios ya falla la primera: solo se comparan todas si esa coincide.
        problems = wrong(rankings[0] as SeenRanking);
        if (problems.length === 0) problems = rankings.flatMap(wrong);
        if (problems.length === 0) break;
      }
      if (problems.length === 0) {
        return {
          accounts,
          problems: await ledgerProblems(db, competitionId),
          notes: [
            `Ranking de ${new Date(asOf).toISOString()}, visto por ${rankings.length} cuentas (intento ${attempt}).`,
          ],
        };
      }
    }
    await live.sleep(LIVE_CACHE_MS);
  }
  return {
    accounts,
    problems: [...problems, ...(await ledgerProblems(db, competitionId))],
    notes: [`${LIVE_ATTEMPTS} intentos. Si alguien estaba operando, repite sin nadie operando.`],
  };
}

const ROW_KEYS = ['rank', 'displayName', 'returnPct', 'equity', 'isMe'] as const;
type Ranking = { rows: LeaderboardRow[]; me: LeaderboardRow | null };

function values(row: LeaderboardRow | null | undefined): unknown[] | null {
  return row ? ROW_KEYS.map((key) => row[key]) : null;
}

/** La primera diferencia, sin nombres, o `null` si son iguales. */
function firstDifference({ rows, me }: Ranking, expected: Ranking): string | null {
  const show = (row: LeaderboardRow | null | undefined): string =>
    row ? `puesto ${row.rank}, equity ${row.equity}, retorno ${row.returnPct} %` : 'nada';
  const same = (a: LeaderboardRow | null | undefined, b: LeaderboardRow | null | undefined) =>
    JSON.stringify(values(a)) === JSON.stringify(values(b));
  for (let i = 0; i < Math.max(rows.length, expected.rows.length); i++) {
    if (!same(rows[i], expected.rows[i])) {
      return `fila ${i + 1}: muestra ${show(rows[i])}; debe ser ${show(expected.rows[i])}.`;
    }
  }
  if (same(me, expected.me)) return null;
  return `su puesto: muestra ${show(me)}; debe ser ${show(expected.me)}.`;
}

/** Corre `audit` con la base en solo lectura, viendo un mismo instante si `frozen`. */
export function readOnly<T>(db: Db, frozen: boolean, audit: (tx: Tx) => Promise<T>): Promise<T> {
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      return audit(tx);
    },
    {
      isolationLevel: frozen ? 'RepeatableRead' : 'ReadCommitted',
      maxWait: 10_000,
      timeout: 600_000,
    },
  );
}

/** Los códigos de un `*.codes.csv`, por el nombre de su columna. */
function readCodes(path: string): string[] {
  const [header, ...rows] = parseCsv(readFileSync(path, 'utf8'));
  const column = header?.fields.indexOf('code') ?? -1;
  if (column < 0) throw new Error('El archivo de códigos no tiene la columna `code`.');
  return rows.map((row) => row.fields[column] ?? '');
}

/** Inicia sesión con cada código. El error no muestra el código. */
async function logIn(
  apiUrl: string,
  codes: string[],
): Promise<{ accountId: string; cookie: string }[]> {
  const sessions = [];
  for (const [i, code] of codes.entries()) {
    const response = await fetch(`${apiUrl}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    if (response.status !== 200) {
      throw new Error(`La cuenta de la fila ${i + 1} no pudo entrar: ${response.status}.`);
    }
    const cookie = response.headers.getSetCookie().map((value) => value.split(';')[0]);
    const { accountId } = loginResponseSchema.parse(await response.json());
    sessions.push({ accountId, cookie: cookie.join('; ') });
  }
  return sessions;
}

type RedisClient = { mget(keys: string[]): Promise<(string | null)[]>; disconnect(): void };

/** `ioredis` es de la API: `@coin/qa` no suma la dependencia. */
function openRedis(url: string): RedisClient {
  const apiRequire = createRequire(new URL('../../apps/api/package.json', import.meta.url));
  const { Redis } = apiRequire('ioredis') as { Redis: new (url: string) => RedisClient };
  return new Redis(url);
}

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Falta ${name}.`);
  return value;
}

async function liveFromServer(codesPath: string): Promise<LiveSource & { close(): void }> {
  const apiUrl = env('API_URL');
  const redisUrl = env('REDIS_URL');
  const sessions = await logIn(apiUrl, readCodes(codesPath));
  const redis = openRedis(redisUrl);
  return {
    now: Date.now,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    async readBids() {
      const ticks = await redis.mget(SYMBOLS.map(lastTickKey));
      return new Map(
        ticks.flatMap((raw, i) =>
          raw ? [[SYMBOLS[i] as string, String((JSON.parse(raw) as { bid: number }).bid)]] : [],
        ),
      );
    },
    readRankings: () =>
      Promise.all(
        sessions.map(async ({ accountId, cookie }) => {
          const response = await fetch(`${apiUrl}/leaderboard?cutoff=live`, {
            headers: { cookie },
          });
          if (response.status !== 200) throw new Error(`GET /leaderboard: ${response.status}.`);
          return { accountId, response: leaderboardResponseSchema.parse(await response.json()) };
        }),
      ),
    close: () => redis.disconnect(),
  };
}

async function main(): Promise<void> {
  const { values: options } = parseArgs({
    options: {
      competition: { type: 'string' },
      cutoff: { type: 'string' },
      codes: { type: 'string' },
    },
  });
  const { competition, codes } = options;
  const cutoff = leaderboardCutoffSchema.safeParse(options.cutoff);
  if (!competition || !cutoff.success || (cutoff.data === 'live') !== Boolean(codes)) {
    throw new Error(
      'Uso: --competition <id> --cutoff two_day|thirty_day, o --cutoff live --codes <archivo>',
    );
  }
  const db = createDb(env('DATABASE_URL'));
  try {
    let result: AuditResult;
    if (cutoff.data === 'live') {
      const live = await liveFromServer(userPath(codes as string));
      try {
        result = await readOnly(db, false, (tx) => auditLive(tx, competition, live));
      } finally {
        live.close();
      }
    } else {
      const { data } = cutoff;
      result = await readOnly(db, true, (tx) => auditSnapshot(tx, competition, data));
    }
    for (const line of [...result.notes, ...result.problems]) console.log(line);
    console.log(`${result.accounts} cuentas, ${result.problems.length} diferencias.`);
    // Una competencia equivocada no tiene cuentas: eso no es pasar.
    if (result.accounts === 0 || result.problems.length > 0) process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}

if (isMain(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
