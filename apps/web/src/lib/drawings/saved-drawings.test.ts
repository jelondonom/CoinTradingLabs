import { SYMBOLS } from '@coin/shared';
import { describe, expect, it } from 'vitest';
import { MAX_DRAWINGS, MAX_DRAWING_NAME, readDrawings } from './saved-drawings.js';

const point = (price: number) => ({ time: 1_798_700_400_000, price });
const horizontal = (price: number) => ({ tool: 'horizontal', points: [point(price)] });

/** Los dibujos de BTCUSD que quedan al leer esa lista. */
const read = (list: unknown) => readDrawings({ BTCUSD: list }).BTCUSD;

describe('dibujos guardados', () => {
  it('los de cada símbolo, en su orden y con todo lo suyo', () => {
    const saved = {
      BTCUSD: [
        { id: 4, ...horizontal(47_000), name: 'Soporte' },
        { id: 2, tool: 'fibonacci', points: [point(46_000), point(48_000)], hidden: true },
      ],
      EURUSD: [{ id: 1, tool: 'trend', points: [point(1.1), point(1.2)] }],
    };
    expect(readDrawings(saved)).toEqual({ ...readDrawings({}), ...saved });
  });

  it.each([null, undefined, 7, 'BTCUSD', [], { BTCUSD: 7 }, { BTCUSD: { 0: horizontal(1) } }])(
    'si lo guardado es %o, ninguno',
    (saved) => {
      const none = SYMBOLS.map((symbol) => [symbol, []]);
      expect(readDrawings(saved)).toEqual(Object.fromEntries(none));
    },
  );

  it('los de un símbolo que ya no está en el catálogo no se leen', () => {
    expect(readDrawings({ VIEJO: [horizontal(1)] })).not.toHaveProperty('VIEJO');
  });

  it.each([
    ['no es un dibujo', null],
    ['es de una herramienta que no existe', { tool: 'gann', points: [point(1), point(2)] }],
    ['su herramienta es de otro tipo', { tool: ['trend'], points: [point(1), point(2)] }],
    ['no tiene puntos', { tool: 'horizontal' }],
    ['le falta un punto', { tool: 'trend', points: [point(1)] }],
    ['un punto está vacío', { tool: 'trend', points: [point(1), null] }],
    ['un precio es cero', { tool: 'trend', points: [point(1), point(0)] }],
    ['un precio es un texto', { tool: 'horizontal', points: [{ ...point(1), price: '1' }] }],
    ['una hora no es entera', { tool: 'horizontal', points: [{ ...point(1), time: 1.5 }] }],
  ])('se salta el que no sirve: %s', (_case, broken) => {
    expect(read([broken, horizontal(2)])).toEqual([{ id: 1, ...horizontal(2) }]);
  });

  it('deja solo los puntos que pide la herramienta, y de cada uno, la hora y el precio', () => {
    const points = [{ ...point(1), color: 'red' }, point(2)];
    expect(read([{ tool: 'horizontal', points }])).toEqual([{ id: 1, ...horizontal(1) }]);
  });

  it('caben treinta', () => {
    const many = Array.from({ length: 40 }, (_, i) => horizontal(i + 1));
    expect(read(many)).toHaveLength(MAX_DRAWINGS);
    expect(read(many).at(-1)).toMatchObject(horizontal(30));
  });

  it('dos nunca comparten el `id`', () => {
    const ids = [5, 5, undefined, 2, 0, -3, 1.5, '9', 7];
    const drawings = read(ids.map((id) => ({ id, ...horizontal(1) })));
    expect(drawings.map(({ id }) => id)).toEqual([5, 6, 7, 2, 8, 9, 10, 11, 12]);
  });

  it.each([
    ['  Soporte ', 'Soporte'],
    ['   ', undefined],
    [7, undefined],
    ['a'.repeat(50), 'a'.repeat(MAX_DRAWING_NAME)],
  ])('con el nombre %o queda %o', (name, expected) => {
    expect(read([{ ...horizontal(1), name }])[0]!.name).toBe(expected);
  });

  it('solo está oculto si dice que sí', () => {
    const drawings = read([true, 'sí', false].map((hidden) => ({ ...horizontal(1), hidden })));
    expect(drawings.map(({ hidden }) => hidden)).toEqual([true, undefined, undefined]);
  });
});
