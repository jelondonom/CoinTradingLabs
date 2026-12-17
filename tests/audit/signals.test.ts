/** La parte de las señales (R8) que no necesita base: regularidad y cercanía al mínimo. */
import { describe, expect, it } from 'vitest';
import { PROVISIONAL_THRESHOLDS, isNearMinimum, regularOrders } from './signals.js';

const START = 1_800_000_000_000;

/** Órdenes separadas por `gaps` milisegundos. */
function orders(gaps: number[]) {
  let time = START;
  return [0, ...gaps].map((gap, i) => ({ id: String(i), createdAt: new Date((time += gap)) }));
}

const regular = (n: number, gap = 5_000) => Array.from({ length: n }, () => gap);
const find = (gaps: number[]) => regularOrders(orders(gaps), PROVISIONAL_THRESHOLDS);

describe('regularOrders (S3)', () => {
  it('30 órdenes iguales son señal y 29 no', () => {
    expect(find(regular(29))).toHaveLength(30);
    expect(find(regular(28))).toHaveLength(0);
  });

  it('la desviación debe ser menor al 10 % del intervalo medio', () => {
    const alternating = (delta: number) => regular(30).map((g, i) => g + (i % 2 ? delta : -delta));
    expect(find(alternating(490))).toHaveLength(31);
    expect(find(alternating(510))).toHaveLength(0);
  });

  it('una pausa larga no esconde el tramo regular, y las órdenes de fuera no cuentan', () => {
    const found = find([...regular(29), 3_600_000, 1_000, 40_000, 7_000]);
    expect(found.map((o) => o.id)).toEqual(Array.from({ length: 30 }, (_, i) => String(i)));
  });

  it('órdenes en el mismo milisegundo también son regulares', () => {
    expect(find(regular(29, 0))).toHaveLength(30);
  });
});

it('isNearMinimum (S3): de 10 a 11 USD, con los dos bordes', () => {
  const near = [9.99, 10, 10.5, 11, 11.01].map((usd) => isNearMinimum(usd, PROVISIONAL_THRESHOLDS));
  expect(near).toEqual([false, true, true, true, false]);
});
