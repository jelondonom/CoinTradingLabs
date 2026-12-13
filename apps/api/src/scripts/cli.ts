import { isAbsolute, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createDb, type Db } from '../db/prisma.js';
import { loadEnv } from '../env.js';

/** Error esperado de un script: se muestra su texto, sin traza, y el proceso sale con 1. */
export class ScriptError extends Error {
  constructor(readonly lines: string[]) {
    super(lines.join('\n'));
    this.name = 'ScriptError';
  }
}

/** `true` si el módulo es el que se ejecutó (`node script.js` o `tsx script.ts`), no un import. */
export function isMain(moduleUrl: string): boolean {
  const entry = process.argv[1];
  return entry !== undefined && pathToFileURL(resolve(entry)).href === moduleUrl;
}

/**
 * Ruta que escribió quien corre el comando. Con `pnpm --filter @coin/api …` el proceso arranca en
 * `apps/api`, así que una ruta relativa se resuelve contra la carpeta original (`INIT_CWD`).
 */
export function userPath(path: string): string {
  return isAbsolute(path) ? path : resolve(process.env.INIT_CWD ?? process.cwd(), path);
}

/** Corre `main` con la base de `DATABASE_URL` y la cierra al final; los errores salen limpios. */
export async function runScript(main: (db: Db) => Promise<string[]>): Promise<void> {
  const env = loadEnv();
  const db = createDb(env.databaseUrl);
  try {
    const lines = await main(db);
    for (const line of lines) process.stdout.write(`${line}\n`);
  } catch (error) {
    if (error instanceof ScriptError) {
      for (const line of error.lines) process.stderr.write(`${line}\n`);
    } else {
      process.stderr.write(
        `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
      );
    }
    process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}
