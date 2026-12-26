import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { THEME_KEY } from './theme-store.js';

const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function fakeStorage(saved?: string): StorageLike {
  const data = new Map(saved === undefined ? [] : [[THEME_KEY, saved]]);
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
}

/** El navegador lo tiene bloqueado: leer o escribir lanza un error. */
const blockedStorage: StorageLike = {
  getItem: () => {
    throw new Error('SecurityError');
  },
  setItem: () => {
    throw new Error('SecurityError');
  },
};

/** Abre `index.html` con ese almacenamiento y carga el store, como hace el navegador. */
async function openPage(localStorage: StorageLike) {
  const dataset = { theme: /<html[^>]* data-theme="(\w+)"/.exec(html)?.[1] };
  const document = { documentElement: { dataset } };
  runInNewContext(/<script>(.*?)<\/script>/s.exec(html)![1]!, { localStorage, document });
  vi.stubGlobal('localStorage', localStorage);
  vi.stubGlobal('document', document);
  vi.resetModules();
  const { useThemeStore } = await import('./theme-store.js');
  return { page: dataset, store: useThemeStore };
}

afterEach(() => vi.unstubAllGlobals());

describe('tema al abrir la página', () => {
  it.each([
    ['la primera vez', undefined, 'dark'],
    ['si eligió oscuro', 'dark', 'dark'],
    ['si eligió claro', 'light', 'light'],
    ['si lo guardado no es un tema', 'azul', 'dark'],
  ])('%s', async (_case, saved, expected) => {
    const { page, store } = await openPage(fakeStorage(saved));
    expect(page.theme).toBe(expected);
    expect(store.getState().theme).toBe(expected);
  });
});

describe('cambiar de tema', () => {
  it('respeta la elección al volver, en los dos sentidos', async () => {
    const storage = fakeStorage();
    for (const expected of ['light', 'dark']) {
      const before = await openPage(storage);
      before.store.getState().toggleTheme();
      expect(before.page.theme).toBe(expected);

      const after = await openPage(storage);
      expect(after.page.theme).toBe(expected);
      expect(after.store.getState().theme).toBe(expected);
    }
  });

  it('la página ya tiene el tema nuevo cuando el store avisa', async () => {
    const { page, store } = await openPage(fakeStorage());
    const seen: unknown[] = [];
    store.subscribe(({ theme }) => seen.push([theme, page.theme]));
    store.getState().toggleTheme();
    expect(seen).toEqual([['light', 'light']]);
  });

  it('con el almacenamiento bloqueado cambia igual, y al volver queda en oscuro', async () => {
    const { page, store } = await openPage(blockedStorage);
    expect(page.theme).toBe('dark');
    store.getState().toggleTheme();
    expect(page.theme).toBe('light');
    expect(store.getState().theme).toBe('light');
    expect((await openPage(blockedStorage)).page.theme).toBe('dark');
  });
});
