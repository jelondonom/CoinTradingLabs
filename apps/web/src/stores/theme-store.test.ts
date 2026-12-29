import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { blockedStorage, fakeStorage, type StorageLike } from '../testing/fake-storage.js';
import { THEME_KEY } from './theme-store.js';

const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

const saved = (theme?: string) => fakeStorage(theme === undefined ? {} : { [THEME_KEY]: theme });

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
  ])('%s', async (_case, theme, expected) => {
    const { page, store } = await openPage(saved(theme));
    expect(page.theme).toBe(expected);
    expect(store.getState().theme).toBe(expected);
  });
});

describe('cambiar de tema', () => {
  it('respeta la elección al volver, en los dos sentidos', async () => {
    const storage = saved();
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
    const { page, store } = await openPage(saved());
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
