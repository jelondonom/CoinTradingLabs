import { afterEach, expect, it, vi } from 'vitest';
import { blockedStorage, fakeStorage } from '../testing/fake-storage.js';
import { saveChoice, savedChoice } from './saved-choice.js';

const KEY = 'coin.prueba';
const OPTIONS = ['a', 'b'] as const;

afterEach(() => vi.unstubAllGlobals());

it('devuelve lo que se guardó', () => {
  vi.stubGlobal('localStorage', fakeStorage());
  saveChoice(KEY, 'b');
  expect(savedChoice(KEY, OPTIONS, 'a')).toBe('b');
});

it.each<Record<string, string>>([{}, { [KEY]: '' }, { [KEY]: 'c' }])(
  'con %o, la inicial',
  (saved) => {
    vi.stubGlobal('localStorage', fakeStorage(saved));
    expect(savedChoice(KEY, OPTIONS, 'a')).toBe('a');
  },
);

it('con el almacenamiento bloqueado, la inicial, y guardar no falla', () => {
  vi.stubGlobal('localStorage', blockedStorage);
  saveChoice(KEY, 'b');
  expect(savedChoice(KEY, OPTIONS, 'a')).toBe('a');
});
