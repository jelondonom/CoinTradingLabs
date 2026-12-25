import { fileURLToPath } from 'node:url';
import { build, type Rolldown } from 'vite';
import { expect, it } from 'vitest';
import { LICENSES_FILE } from './licenses.js';

it('el build lleva el texto de la licencia de cada librería', async () => {
  const { output } = (await build({
    root: fileURLToPath(new URL('.', import.meta.url)),
    logLevel: 'error',
    build: { write: false },
  })) as Rolldown.RolldownOutput;
  const file = output.find(({ fileName }) => fileName === LICENSES_FILE);
  const [, ...libraries] = String(file?.type === 'asset' && file.source).split(/^## /m);

  expect(libraries.map((library) => library.split(' - ')[0])).toEqual(
    expect.arrayContaining(['fancy-canvas', 'lightweight-charts', 'react', 'react-dom', 'zod']),
  );
  // Si un paquete no trae su licencia, Vite escribe solo el nombre.
  for (const library of libraries) expect(library).toMatch(/copyright/i);
}, 30_000);
