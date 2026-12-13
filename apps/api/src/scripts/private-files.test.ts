import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PendingFiles, enclosingProjectCheckout, privatePaths } from './private-files.js';

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'coin-reparto-'));
}

describe('privatePaths (D-20, G6)', () => {
  it('deriva el archivo de cuentas en la misma carpeta', () => {
    const dir = tempDir();
    expect(privatePaths(join(dir, 'asistentes.codes.csv'))).toEqual({
      codes: resolve(dir, 'asistentes.codes.csv'),
      accounts: resolve(dir, 'asistentes.cuentas.csv'),
    });
  });

  it('exige el sufijo .codes.csv', () => {
    expect(() => privatePaths(join(tempDir(), 'asistentes.csv'))).toThrow('.codes.csv');
  });

  it('se niega a escribir dentro de una copia del proyecto', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    expect(enclosingProjectCheckout(here)).not.toBeNull();
    expect(() => privatePaths(join(here, 'x.codes.csv'))).toThrow(
      'dentro del repositorio del proyecto',
    );
    expect(enclosingProjectCheckout(tempDir())).toBeNull();
  });

  it('nunca sobrescribe: ni el de códigos ni el de cuentas', () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'a.codes.csv'), 'x');
    expect(() => privatePaths(join(dir, 'a.codes.csv'))).toThrow('ya existe');
    writeFileSync(join(dir, 'b.cuentas.csv'), 'x');
    expect(() => privatePaths(join(dir, 'b.codes.csv'))).toThrow('ya existe');
  });
});

describe('PendingFiles', () => {
  it('escribe con nombre temporal y publica al confirmar', async () => {
    const dir = tempDir();
    const final = join(dir, 'a.codes.csv');
    const pending = await PendingFiles.write([{ path: final, content: 'hola' }]);
    expect(readdirSync(dir)).toEqual([expect.stringMatching(/^a\.codes\.csv\.tmp-[0-9a-f]+$/)]);
    await pending.commit();
    expect(readdirSync(dir)).toEqual(['a.codes.csv']);
    expect(readFileSync(final, 'utf8')).toBe('hola');
    if (process.platform !== 'win32') expect(statSync(final).mode & 0o777).toBe(0o600);
  });

  it('al descartar no queda nada', async () => {
    const dir = tempDir();
    const pending = await PendingFiles.write([
      { path: join(dir, 'a.codes.csv'), content: 'x' },
      { path: join(dir, 'a.cuentas.csv'), content: 'y' },
    ]);
    await pending.discard();
    expect(readdirSync(dir)).toEqual([]);
  });

  it('no publica encima de un archivo que apareció mientras tanto', async () => {
    const dir = tempDir();
    const final = join(dir, 'a.codes.csv');
    const pending = await PendingFiles.write([{ path: final, content: 'nuevo' }]);
    writeFileSync(final, 'de otro');
    await expect(pending.commit()).rejects.toThrow();
    expect(readFileSync(final, 'utf8')).toBe('de otro');
    expect(readFileSync(pending.currentPaths[0] as string, 'utf8')).toBe('nuevo');
  });
});
