/**
 * Crea las cuentas de la competencia desde la lista de asistentes (D-20, G3–G6).
 *
 *   pnpm --filter @coin/api accounts:import <entrada.csv> <salida.codes.csv>
 *     [--competition <id>] [--dry-run] [--append]
 *
 * Todo o nada: si algo falla, no queda ni una cuenta ni un código. Los códigos nunca salen por
 * consola ni al log: solo van al archivo `.codes.csv`. Uso completo en `README.md`.
 */
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import type { Db } from '../db/prisma.js';
import { createAccountInTx } from '../modules/accounts/create-account.js';
import { generateEnrollmentCode, hashEnrollmentCode } from '../modules/auth/enrollment-code.js';
import { parseAttendees, type Attendee } from './attendees.js';
import { ScriptError, isMain, runScript, userPath } from './cli.js';
import { toCsv } from './csv.js';
import { PendingFiles, privatePaths } from './private-files.js';

export type ImportOptions = {
  /** Lista de asistentes (`fullName,displayName[,email]`). */
  input: string;
  /** Archivo de códigos; el de cuentas va al lado (`.cuentas.csv`). */
  output: string;
  /** Obligatoria si hay más de una competencia en la base. */
  competitionId?: string;
  /** Valida todo sin escribir nada. */
  dryRun?: boolean;
  /** Agrega cuentas a una competencia que ya tiene (inscripciones tardías). */
  append?: boolean;
  now: Date;
};

/** Tiempo máximo de la transacción que crea todas las cuentas (800 caben con holgura). */
const IMPORT_TX_TIMEOUT_MS = 10 * 60_000;

export async function importAccounts(db: Db, options: ImportOptions): Promise<string[]> {
  const list = parseAttendees(await readFile(options.input, 'utf8'));
  if (list.errors.length > 0) {
    throw new ScriptError(['La lista tiene errores; no se creó nada:', ...list.errors]);
  }
  let paths;
  try {
    paths = privatePaths(options.output);
  } catch (error) {
    throw new ScriptError([error instanceof Error ? error.message : String(error)]);
  }
  const competitionId = await resolveCompetition(db, options.competitionId);
  const existing = await db.account.count({ where: { competitionId } });
  if (existing > 0 && !options.append) {
    throw new ScriptError([
      `La competencia ${competitionId} ya tiene ${existing} cuentas; no se creó nada.`,
      'Para agregar inscripciones tardías, usa --append con archivos de salida nuevos.',
    ]);
  }

  const warnings = list.warnings.map((warning) => `Aviso: ${warning}`);
  const codes = await uniqueCodes(db, list.attendees.length);
  if (options.dryRun) {
    return [
      `Prueba (--dry-run): ${list.attendees.length} cuentas para la competencia ${competitionId}.`,
      'No se escribió nada.',
      ...warnings,
    ];
  }

  const accountIds = list.attendees.map(() => randomUUID());
  const pending = await PendingFiles.write([
    { path: paths.codes, content: codesCsv(list.attendees, codes, list.hasEmail) },
    { path: paths.accounts, content: accountsCsv(list.attendees, accountIds, list.hasEmail) },
  ]);
  try {
    await db.$transaction(
      async (tx) => {
        // Otra corrida pudo crear cuentas entre la revisión y la transacción.
        if (!options.append && (await tx.account.count({ where: { competitionId } })) > 0) {
          throw new ScriptError([
            `La competencia ${competitionId} ya tiene cuentas; no se creó nada.`,
          ]);
        }
        for (const [index, attendee] of list.attendees.entries()) {
          await createAccountInTx(tx, {
            competitionId,
            displayName: attendee.displayName,
            enrollmentCode: codes[index] as string,
            accountId: accountIds[index] as string,
            now: options.now,
          });
        }
      },
      { maxWait: 10_000, timeout: IMPORT_TX_TIMEOUT_MS },
    );
  } catch (error) {
    await pending.discard();
    throw error;
  }

  try {
    await pending.commit();
  } catch (error) {
    throw new ScriptError([
      `Las ${list.attendees.length} cuentas se crearon, pero los archivos no quedaron con su nombre final.`,
      `Los archivos están en: ${pending.currentPaths.join(', ')}. Quita a mano el final .tmp-…; no los borres.`,
      `Causa: ${error instanceof Error ? error.message : String(error)}`,
    ]);
  }
  return [
    `Competencia ${competitionId}: ${list.attendees.length} cuentas creadas.`,
    `Códigos (para imprimir; se borra al terminar de repartir): ${paths.codes}`,
    `Cuentas (para verificar ganadores): ${paths.accounts}`,
    ...warnings,
  ];
}

async function resolveCompetition(db: Db, competitionId: string | undefined): Promise<string> {
  if (competitionId) {
    const found = await db.competition.findUnique({ where: { id: competitionId } });
    if (!found) throw new ScriptError([`No existe la competencia ${competitionId}.`]);
    return found.id;
  }
  const all = await db.competition.findMany({ select: { id: true, name: true } });
  if (all.length === 1) return (all[0] as { id: string }).id;
  if (all.length === 0) {
    throw new ScriptError(['No hay ninguna competencia: créala antes con competition:create.']);
  }
  throw new ScriptError([
    'Hay más de una competencia: indica cuál con --competition <id>.',
    ...all.map((competition) => `  ${competition.id}  ${competition.name}`),
  ]);
}

/** Códigos nuevos: distintos entre sí y de los que ya están en la base (por su hash). */
async function uniqueCodes(db: Db, count: number): Promise<string[]> {
  const byHash = new Map<string, string>();
  while (byHash.size < count) {
    const fresh = new Map<string, string>();
    while (byHash.size + fresh.size < count) {
      const code = generateEnrollmentCode();
      const hash = hashEnrollmentCode(code);
      if (!byHash.has(hash)) fresh.set(hash, code);
    }
    const taken = await db.user.findMany({
      where: { loginId: { in: [...fresh.keys()] } },
      select: { loginId: true },
    });
    for (const { loginId } of taken) fresh.delete(loginId);
    for (const [hash, code] of fresh) byHash.set(hash, code);
  }
  return [...byHash.values()];
}

function codesCsv(attendees: Attendee[], codes: string[], hasEmail: boolean): string {
  return toCsv([
    ['fullName', 'displayName', 'code', ...(hasEmail ? ['email'] : [])],
    ...attendees.map((attendee, index) => [
      attendee.fullName,
      attendee.displayName,
      codes[index] as string,
      ...(hasEmail ? [attendee.email ?? ''] : []),
    ]),
  ]);
}

function accountsCsv(attendees: Attendee[], accountIds: string[], hasEmail: boolean): string {
  return toCsv([
    ['accountId', 'fullName', 'displayName', ...(hasEmail ? ['email'] : [])],
    ...attendees.map((attendee, index) => [
      accountIds[index] as string,
      attendee.fullName,
      attendee.displayName,
      ...(hasEmail ? [attendee.email ?? ''] : []),
    ]),
  ]);
}

if (isMain(import.meta.url)) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      competition: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      append: { type: 'boolean', default: false },
    },
  });
  const [input, output] = positionals;
  if (!input || !output || positionals.length !== 2) {
    process.stderr.write(
      'Uso: accounts:import <entrada.csv> <salida.codes.csv> [--competition <id>] [--dry-run] [--append]\n',
    );
    process.exitCode = 1;
  } else {
    await runScript((db) =>
      importAccounts(db, {
        input: userPath(input),
        output: userPath(output),
        competitionId: values.competition,
        dryRun: values['dry-run'],
        append: values.append,
        now: new Date(),
      }),
    );
  }
}
