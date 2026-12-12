import { describe, expect, it } from 'vitest';
import { rankStandings, rankingReturn, standingEquity, type Standing } from './ranking.js';

function standing(overrides: Partial<Standing> & { accountId: string }): Standing {
  return {
    displayName: overrides.accountId,
    createdAt: 1_000,
    initialBalance: '100000.00',
    balance: '100000.00',
    positions: [],
    fillCount: 0,
    lastFillAt: null,
    ...overrides,
  };
}

const NO_BIDS = new Map<string, string>();

describe('rankingReturn (D-25)', () => {
  it('trunca hacia −∞ a 6 decimales de fracción (4 en porcentaje)', () => {
    // 5,12349 % → 5,1234 %
    expect(rankingReturn('105123.49', '100000.00').toString()).toBe('0.051234');
    // −5,12341 % → −5,1235 %
    expect(rankingReturn('94876.59', '100000.00').toString()).toBe('-0.051235');
    // Sin decimales que cortar, queda igual.
    expect(rankingReturn('90000.00', '100000.00').toString()).toBe('-0.1');
    expect(rankingReturn('100000.00', '100000.00').toString()).toBe('0');
    // Un centavo de pérdida ya baja del 0 %.
    expect(rankingReturn('99999.99', '100000.00').toString()).toBe('-0.000001');
    expect(() => rankingReturn('1', '0')).toThrow(RangeError);
  });
});

describe('standingEquity (§7)', () => {
  it('saldo más cada posición al bid; sin tick, a su costo; las cantidades en cero no suman', () => {
    const bids = new Map([['BTCUSD', '60000.00']]);
    const equity = standingEquity(
      {
        balance: '40000.00',
        positions: [
          { symbol: 'BTCUSD', quantity: '0.5', costBasis: '29000.00' },
          { symbol: 'ETHUSD', quantity: '2', costBasis: '6000.00' },
          { symbol: 'SOLUSD', quantity: '0', costBasis: '0' },
        ],
      },
      bids,
    );
    expect(equity.toFixed(2)).toBe('76000.00');
  });

  it('un bid en cero cuenta como sin tick', () => {
    const equity = standingEquity(
      { balance: '0', positions: [{ symbol: 'BTCUSD', quantity: '1', costBasis: '10.00' }] },
      new Map([['BTCUSD', '0']]),
    );
    expect(equity.toFixed(2)).toBe('10.00');
  });
});

describe('rankStandings (D-25 y R3)', () => {
  it('primero el mayor retorno', () => {
    const ranked = rankStandings(
      [
        standing({ accountId: 'a', balance: '99000.00' }),
        standing({ accountId: 'b', balance: '101000.00' }),
        standing({ accountId: 'c', balance: '100000.00' }),
      ],
      NO_BIDS,
    );
    expect(ranked.map((row) => [row.rank, row.accountId])).toEqual([
      [1, 'b'],
      [2, 'c'],
      [3, 'a'],
    ]);
    expect(ranked[0]?.returnFraction.toString()).toBe('0.01');
    expect(ranked[0]?.equity.toFixed(2)).toBe('101000.00');
  });

  it('el retorno se compara ya truncado: diferencias por debajo de 0,0001 % empatan', () => {
    const ranked = rankStandings(
      [
        // 0,00009 % y 0,00001 %: los dos truncan a 0 %.
        standing({ accountId: 'a', balance: '100000.09', fillCount: 3 }),
        standing({ accountId: 'b', balance: '100000.01', fillCount: 1 }),
      ],
      NO_BIDS,
    );
    expect(ranked.map((row) => row.accountId)).toEqual(['b', 'a']);
  });

  it('con el mismo retorno, menos fills; luego el último fill más temprano', () => {
    const ranked = rankStandings(
      [
        standing({ accountId: 'muchos', fillCount: 4, lastFillAt: 2_000 }),
        standing({ accountId: 'tarde', fillCount: 2, lastFillAt: 9_000 }),
        standing({ accountId: 'temprano', fillCount: 2, lastFillAt: 5_000 }),
      ],
      NO_BIDS,
    );
    expect(ranked.map((row) => row.accountId)).toEqual(['temprano', 'tarde', 'muchos']);
  });

  it('sin fills cuenta la creación de la cuenta; R3: luego la creada primero y luego el id', () => {
    const ranked = rankStandings(
      [
        // Sin fills, "llegó" al retorno al crearse (3.000).
        standing({ accountId: 'sin-fills', createdAt: 3_000 }),
        // Las dos llegaron a las 1.000 y se crearon a la vez: decide el id.
        standing({ accountId: 'z', createdAt: 1_000 }),
        standing({ accountId: 'b', createdAt: 1_000 }),
      ],
      NO_BIDS,
    );
    expect(ranked.map((row) => row.accountId)).toEqual(['b', 'z', 'sin-fills']);

    const sameReach = rankStandings(
      [
        standing({ accountId: 'nueva', createdAt: 2_000, fillCount: 1, lastFillAt: 5_000 }),
        standing({ accountId: 'vieja', createdAt: 1_000, fillCount: 1, lastFillAt: 5_000 }),
      ],
      NO_BIDS,
    );
    expect(sameReach.map((row) => row.accountId)).toEqual(['vieja', 'nueva']);
  });

  it('puestos seguidos desde 1 y valoración con los bids dados', () => {
    const bids = new Map([['BTCUSD', '50000.00']]);
    const ranked = rankStandings(
      [
        standing({
          accountId: 'a',
          balance: '50000.00',
          positions: [{ symbol: 'BTCUSD', quantity: '1', costBasis: '50010.00' }],
          fillCount: 1,
          lastFillAt: 1_500,
        }),
        standing({ accountId: 'b' }),
      ],
      bids,
    );
    expect(ranked.map((row) => [row.rank, row.accountId, row.equity.toFixed(2)])).toEqual([
      [1, 'b', '100000.00'],
      [2, 'a', '100000.00'],
    ]);
    expect(rankStandings([], bids)).toEqual([]);
  });
});
