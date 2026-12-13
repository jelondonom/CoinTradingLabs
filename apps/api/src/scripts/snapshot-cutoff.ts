/**
 * Toma a mano la foto de un corte del ranking que el respaldo ya no toma (más de 15 min tarde),
 * solo con la orden explícita del Gerente (P1 de la tarea 9, S1). Usa los precios del momento en
 * que se corre y deja la orden en `audit_log`.
 *
 *   pnpm --filter @coin/api ranking:snapshot --competition <id> --cutoff two_day|thirty_day \
 *     --order "<orden del Gerente, por escrito>"
 */
import { leaderboardCutoffSchema } from '@coin/shared';
import { Redis } from 'ioredis';
import { parseArgs } from 'node:util';
import type { Db } from '../db/prisma.js';
import { loadEnv } from '../env.js';
import { keyOf, readTicks, storeSnapshot } from '../modules/leaderboard/snapshot-scheduler.js';
import { RedisTickSource, type TickSource } from '../modules/orders/tick-source.js';
import { ScriptError, isMain, runScript } from './cli.js';

/** Una orden de menos de esto no dice qué se decidió. */
const MIN_ORDER_LENGTH = 10;

export async function takeManualSnapshot(
  deps: { db: Db; ticks: TickSource; now: () => number },
  input: { competitionId: string; cutoff: string; order: string },
): Promise<string[]> {
  const cutoff = leaderboardCutoffSchema.exclude(['live']).safeParse(input.cutoff);
  if (!cutoff.success) throw new ScriptError(['--cutoff tiene que ser two_day o thirty_day.']);
  const order = input.order.trim();
  if (order.length < MIN_ORDER_LENGTH) {
    throw new ScriptError(['--order tiene que traer la orden del Gerente, por escrito.']);
  }
  const competition = await deps.db.competition.findUnique({ where: { id: input.competitionId } });
  if (!competition) throw new ScriptError([`No existe la competencia ${input.competitionId}.`]);
  const cutoffAt = cutoff.data === 'two_day' ? competition.twoDayCutoffAt : competition.endsAt;
  if (!cutoffAt) throw new ScriptError(['La competencia no tiene fecha para ese corte.']);
  if (cutoffAt.getTime() > deps.now()) {
    throw new ScriptError([`El corte todavía no llega (${cutoffAt.toISOString()}).`]);
  }

  const symbols = (await deps.db.instrument.findMany({ select: { symbol: true } })).map(
    (row) => row.symbol,
  );
  const reading = await readTicks(deps, symbols);
  const due = {
    key: keyOf(competition.id, cutoff.data),
    competitionId: competition.id,
    cutoff: cutoff.data,
    at: cutoffAt.getTime(),
  };
  const accounts = await storeSnapshot(deps, due, reading, 'manual', { order });
  if (accounts === null) throw new ScriptError(['La foto de ese corte ya existe: no se tocó.']);
  if (accounts === 0) throw new ScriptError(['El corte no tiene cuentas: no hay foto.']);
  const lateMinutes = Math.floor((reading.readAt - due.at) / 60_000);
  return [
    `Foto ${cutoff.data} de la competencia ${competition.id} tomada: ${accounts} cuentas.`,
    `Precios leídos ${lateMinutes} min después del corte (${new Date(reading.readAt).toISOString()}).`,
    ...priceWarnings(reading),
  ];
}

/** Un precio de más de un minuto puede ser un Datos de Mercado caído: se avisa con su edad. */
const OLD_TICK_MS = 60_000;

function priceWarnings(reading: Awaited<ReturnType<typeof readTicks>>): string[] {
  const warnings: string[] = [];
  for (const { symbol, tick } of reading.ticks) {
    if (!tick) warnings.push(`Aviso: ${symbol} sin precio; sus posiciones quedan sin valorar.`);
    else if (reading.readAt - tick.ts > OLD_TICK_MS) {
      const minutes = Math.floor((reading.readAt - tick.ts) / 60_000);
      warnings.push(`Aviso: el precio de ${symbol} tiene ${minutes} min.`);
    }
  }
  return warnings;
}

if (isMain(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      competition: { type: 'string' },
      cutoff: { type: 'string' },
      order: { type: 'string' },
    },
  });
  await runScript(async (db) => {
    if (!values.competition || !values.cutoff || values.order === undefined) {
      throw new ScriptError([
        'Uso: ranking:snapshot --competition <id> --cutoff two_day|thirty_day --order "<orden del Gerente>"',
      ]);
    }
    const redis = new Redis(loadEnv().redisUrl, { maxRetriesPerRequest: 1 });
    try {
      return await takeManualSnapshot(
        { db, ticks: new RedisTickSource(redis), now: () => Date.now() },
        { competitionId: values.competition, cutoff: values.cutoff, order: values.order },
      );
    } finally {
      redis.disconnect();
    }
  });
}
