/**
 * Crea la competencia (G5) o corrige sus fechas antes del inicio (S2).
 *
 *   pnpm --filter @coin/api competition:create --name "<nombre>" --starts-at <ISO> \
 *     --ends-at <ISO> --two-day-cutoff-at <ISO>
 *   pnpm --filter @coin/api competition:create --update <id> [--name …] [--starts-at …] …
 *
 * Las fechas llevan zona horaria (`2027-10-25T13:00:00-05:00` o `…Z`). Las reales siguen pendientes
 * (D-37): no hay valores por defecto. Uso completo en `README.md`.
 */
import { INITIAL_BALANCE_USD } from '@coin/shared';
import { parseArgs } from 'node:util';
import type { Db } from '../db/prisma.js';
import { ScriptError, isMain, runScript } from './cli.js';

/** ISO 8601 con zona horaria obligatoria: una fecha sin zona se leería distinto en cada máquina. */
const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

export function parseInstant(name: string, value: string): Date {
  const date = new Date(value);
  if (!ISO_WITH_ZONE.test(value) || Number.isNaN(date.getTime())) {
    throw new ScriptError([
      `--${name} tiene que ser una fecha ISO 8601 con zona horaria, por ejemplo 2027-10-25T13:00:00-05:00.`,
    ]);
  }
  return date;
}

export type CompetitionDates = { startsAt: Date; endsAt: Date; twoDayCutoffAt: Date };

/** `inicio < corte del día 2 <= fin`, como el CHECK de la base, con un mensaje claro. */
function checkDates(dates: CompetitionDates): void {
  if (!(dates.startsAt < dates.twoDayCutoffAt && dates.twoDayCutoffAt <= dates.endsAt)) {
    throw new ScriptError([
      'Las fechas tienen que cumplir inicio < corte del día 2 <= fin (el fin es el corte de los 30 días).',
    ]);
  }
}

function describe(id: string, name: string, dates: CompetitionDates): string[] {
  return [
    `Competencia ${id}: ${name}`,
    `  inicio:            ${dates.startsAt.toISOString()}`,
    `  corte del día 2:   ${dates.twoDayCutoffAt.toISOString()}`,
    `  fin (corte 30 d):  ${dates.endsAt.toISOString()}`,
  ];
}

export async function createCompetition(
  db: Db,
  input: { name: string } & CompetitionDates,
): Promise<string[]> {
  const name = input.name.trim();
  if (!name) throw new ScriptError(['--name no puede estar vacío.']);
  checkDates(input);
  const same = await db.competition.findFirst({ where: { name }, select: { id: true } });
  if (same) {
    throw new ScriptError([
      `Ya existe una competencia con ese nombre (${same.id}). Para corregir sus fechas usa --update ${same.id}.`,
    ]);
  }
  const competition = await db.competition.create({
    data: {
      name,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      twoDayCutoffAt: input.twoDayCutoffAt,
      initialBalance: INITIAL_BALANCE_USD.toFixed(2),
      leverage: 1,
    },
  });
  return ['Creada.', ...describe(competition.id, name, input)];
}

/** Corrige nombre o fechas solo antes del inicio (S2: un corte en marcha cambiaría los premios). */
export async function updateCompetition(
  db: Db,
  id: string,
  changes: Partial<{ name: string } & CompetitionDates>,
  now: Date,
): Promise<string[]> {
  const current = await db.competition.findUnique({ where: { id } });
  if (!current) throw new ScriptError([`No existe la competencia ${id}.`]);
  if (now >= current.startsAt) {
    throw new ScriptError([
      `La competencia ${id} ya empezó (${current.startsAt.toISOString()}): sus fechas no se cambian.`,
    ]);
  }
  const name = changes.name?.trim() ?? current.name;
  if (!name) throw new ScriptError(['--name no puede estar vacío.']);
  const dates: CompetitionDates = {
    startsAt: changes.startsAt ?? current.startsAt,
    endsAt: changes.endsAt ?? current.endsAt,
    twoDayCutoffAt: changes.twoDayCutoffAt ?? current.twoDayCutoffAt ?? new Date(Number.NaN),
  };
  if (Number.isNaN(dates.twoDayCutoffAt.getTime())) {
    throw new ScriptError([
      'La competencia no tiene corte del día 2: pásalo con --two-day-cutoff-at.',
    ]);
  }
  checkDates(dates);
  if (dates.startsAt <= now) {
    throw new ScriptError([
      'El nuevo inicio ya pasó: una corrección no puede empezar la competencia antes de tiempo.',
    ]);
  }
  // Condición en la escritura: si empezó entre la lectura y aquí, no cambia nada.
  const updated = await db.competition.updateMany({
    where: { id, startsAt: { gt: now } },
    data: { name, ...dates },
  });
  if (updated.count !== 1) throw new ScriptError([`La competencia ${id} ya empezó: no se cambió.`]);
  return ['Corregida.', ...describe(id, name, dates)];
}

if (isMain(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      update: { type: 'string' },
      name: { type: 'string' },
      'starts-at': { type: 'string' },
      'ends-at': { type: 'string' },
      'two-day-cutoff-at': { type: 'string' },
    },
  });
  await runScript(async (db) => {
    const date = (name: 'starts-at' | 'ends-at' | 'two-day-cutoff-at'): Date | undefined => {
      const value = values[name];
      return value === undefined ? undefined : parseInstant(name, value);
    };
    const startsAt = date('starts-at');
    const endsAt = date('ends-at');
    const twoDayCutoffAt = date('two-day-cutoff-at');
    if (values.update) {
      return updateCompetition(
        db,
        values.update,
        {
          ...(values.name !== undefined && { name: values.name }),
          ...(startsAt && { startsAt }),
          ...(endsAt && { endsAt }),
          ...(twoDayCutoffAt && { twoDayCutoffAt }),
        },
        new Date(),
      );
    }
    if (!values.name || !startsAt || !endsAt || !twoDayCutoffAt) {
      throw new ScriptError([
        'Uso: competition:create --name "<nombre>" --starts-at <ISO> --ends-at <ISO> --two-day-cutoff-at <ISO>',
        '     competition:create --update <id> [--name …] [--starts-at …] [--ends-at …] [--two-day-cutoff-at …]',
      ]);
    }
    return createCompetition(db, { name: values.name, startsAt, endsAt, twoDayCutoffAt });
  });
}
