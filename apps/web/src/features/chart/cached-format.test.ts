import { expect, it, vi } from 'vitest';
import { cachedFormat } from './cached-format.js';

it('escribe cada número una sola vez, y no guarda textos sin límite', () => {
  const format = vi.fn((value: number) => `$${value}`);
  const cached = cachedFormat(format);
  expect([cached(1), cached(2), cached(1), cached(1)]).toEqual(['$1', '$2', '$1', '$1']);
  expect(format).toHaveBeenCalledTimes(2);

  // Al llenarse empieza de nuevo: el 1 se vuelve a escribir.
  for (let value = 3; value <= 101; value++) cached(value);
  expect(cached(1)).toBe('$1');
  expect(format.mock.calls.filter(([value]) => value === 1)).toHaveLength(2);
});
