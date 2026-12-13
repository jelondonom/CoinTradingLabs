import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { link, open, unlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const CODES_SUFFIX = '.codes.csv';
const ACCOUNTS_SUFFIX = '.cuentas.csv';

/** Los dos archivos de reparto (G6): códigos para imprimir y cuentas para verificar ganadores. */
export type PrivatePaths = { codes: string; accounts: string };

/**
 * Valida la ruta de salida de los códigos y deriva la de cuentas
 * (`asistentes.codes.csv` → `asistentes.cuentas.csv`, misma carpeta):
 * - termina en `.codes.csv`, para que la cubra `.gitignore`;
 * - no cae dentro de una copia de este proyecto (los códigos nunca van al repo);
 * - ninguno de los dos archivos existe todavía: nunca se sobrescribe un reparto.
 */
export function privatePaths(codesPath: string): PrivatePaths {
  const codes = resolve(codesPath);
  if (!codes.endsWith(CODES_SUFFIX)) {
    throw new Error(`El archivo de códigos tiene que terminar en ${CODES_SUFFIX}.`);
  }
  const accounts = codes.slice(0, -CODES_SUFFIX.length) + ACCOUNTS_SUFFIX;
  const repo = enclosingProjectCheckout(dirname(codes));
  if (repo)
    throw new Error(`No se escriben códigos dentro del repositorio del proyecto (${repo}).`);
  for (const path of [codes, accounts]) {
    if (existsSync(path)) throw new Error(`${path} ya existe: no se sobrescribe un reparto.`);
  }
  return { codes, accounts };
}

/**
 * La copia de este proyecto (el repositorio o una de sus carpetas de trabajo) que contiene `dir`,
 * si hay una: una carpeta con `.git` (carpeta o archivo) y `apps/api/prisma/schema.prisma`. Otros
 * repositorios git más arriba (por ejemplo, la carpeta personal) no cuentan.
 */
export function enclosingProjectCheckout(dir: string): string | null {
  let current = resolve(dir);
  for (;;) {
    if (
      existsSync(resolve(current, '.git')) &&
      existsSync(resolve(current, 'apps/api/prisma/schema.prisma'))
    ) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

/**
 * Archivos escritos con un nombre temporal, solo para el dueño (`0600`), que se publican con su
 * nombre final al confirmar la transacción (`commit`) o se borran si falla (`discard`). Publicar es
 * un `link` sin sobrescribir: si alguien creó el archivo final mientras tanto, falla.
 */
export class PendingFiles {
  private constructor(private readonly files: { temp: string; final: string }[]) {}

  static async write(entries: { path: string; content: string }[]): Promise<PendingFiles> {
    const suffix = `.tmp-${randomBytes(6).toString('hex')}`;
    const written: { temp: string; final: string }[] = [];
    try {
      for (const { path, content } of entries) {
        const temp = path + suffix;
        const handle = await open(temp, 'wx', 0o600);
        written.push({ temp, final: path });
        try {
          await handle.writeFile(content, 'utf8');
          await handle.sync();
        } finally {
          await handle.close();
        }
      }
    } catch (error) {
      await Promise.allSettled(written.map(({ temp }) => unlink(temp)));
      throw error;
    }
    return new PendingFiles(written);
  }

  /** Dónde está cada archivo ahora: con su nombre final si ya se publicó, si no el temporal. */
  get currentPaths(): string[] {
    return this.files.map(({ temp, final }, index) => (index < this.published ? final : temp));
  }

  private published = 0;

  async commit(): Promise<void> {
    for (const { temp, final } of this.files.slice(this.published)) {
      await link(temp, final);
      this.published += 1;
      await unlink(temp);
    }
  }

  async discard(): Promise<void> {
    await Promise.allSettled(this.files.map(({ temp }) => unlink(temp)));
  }
}
