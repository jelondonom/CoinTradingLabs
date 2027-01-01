import { MAX_TICK_FUTURE_MS } from '@coin/shared';
import { describe, expect, it } from 'vitest';
import {
  checkProtection,
  findCrossedLine,
  isStopLossCrossed,
  isTakeProfitCrossed,
  type ProtectionInput,
  type ProtectionLines,
} from './protection.js';

const NOW = 1_800_000_000_000;
const STALE_MS = 30_000;
const NONE: ProtectionLines = { stopLoss: null, takeProfit: null };

/** BTCUSD con `bid` 60.000 y `ask` 60.010, y 2 decimales de precio. */
function check(next: ProtectionLines, over: Partial<ProtectionInput> = {}) {
  return checkProtection({
    now: NOW,
    tick: { bid: '60000.00', ask: '60010.00', ts: NOW },
    staleAfterMs: STALE_MS,
    pricePrecision: 2,
    current: NONE,
    next,
    ...over,
  });
}

const invalid = (detail: string) => ({ status: 'rejected', reason: 'invalid_protection', detail });

describe('disparo de una línea (D-42)', () => {
  it('stop loss con bid ≤ línea; take profit con bid ≥ línea', () => {
    expect(isStopLossCrossed('58000.00', '58000.01')).toBe(false);
    expect(isStopLossCrossed('58000.00', '58000.00')).toBe(true);
    expect(isStopLossCrossed('58000.00', '57000.00')).toBe(true);
    expect(isTakeProfitCrossed('65000.00', '64999.99')).toBe(false);
    expect(isTakeProfitCrossed('65000.00', '65000.00')).toBe(true);
    expect(isTakeProfitCrossed('65000.00', '66000.00')).toBe(true);
  });
});

describe('checkProtection (D-42)', () => {
  it('dice cuál línea cruzó un bid, y a qué precio estaba', () => {
    const lines = { stopLoss: '58000', takeProfit: '65000' };
    const crossed = (bid: string) => {
      const line = findCrossedLine(lines, bid);
      return line && [line.trigger, line.price.toFixed()];
    };
    expect(crossed('58000.01')).toBeNull();
    expect(crossed('64999.99')).toBeNull();
    expect(crossed('58000')).toEqual(['stop_loss', '58000']);
    expect(crossed('1')).toEqual(['stop_loss', '58000']);
    expect(crossed('65000')).toEqual(['take_profit', '65000']);
    expect(findCrossedLine({ stopLoss: null, takeProfit: null }, '1')).toBeNull();
  });

  it('acepta las dos líneas, una o ninguna, y dice si algo cambió', () => {
    const both = check({ stopLoss: 58000.5, takeProfit: 65000 });
    expect(both).toMatchObject({ status: 'accepted', changed: true });
    if (both.status !== 'accepted') throw new Error('Debía aceptarse.');
    expect(both.stopLoss?.toFixed(2)).toBe('58000.50');
    expect(both.takeProfit?.toFixed(2)).toBe('65000.00');
    expect(check({ stopLoss: 58000, takeProfit: null })).toMatchObject({ takeProfit: null });
    expect(check(NONE)).toMatchObject({ status: 'accepted', changed: false });
  });

  it('las mismas líneas no son un cambio, aunque lleguen escritas de otra forma', () => {
    const current = { stopLoss: '58000.00000000', takeProfit: '65000.00000000' };
    expect(check({ stopLoss: 58000, takeProfit: 65000 }, { current })).toMatchObject({
      status: 'accepted',
      changed: false,
    });
    expect(check({ stopLoss: 58000, takeProfit: 65000.01 }, { current })).toMatchObject({
      changed: true,
    });
  });

  it('rechaza una línea que ya se dispararía, comparada con el bid y no con el ask', () => {
    expect(check({ stopLoss: 59999.99, takeProfit: null })).toMatchObject({ status: 'accepted' });
    expect(check({ stopLoss: 60000, takeProfit: null })).toEqual(invalid('already_crossed'));
    // Entre el bid y el ask: el take profit todavía no se dispara; el stop loss, sí.
    expect(check({ stopLoss: null, takeProfit: 60005 })).toMatchObject({ status: 'accepted' });
    expect(check({ stopLoss: 60005, takeProfit: null })).toEqual(invalid('already_crossed'));
    expect(check({ stopLoss: null, takeProfit: 60000 })).toEqual(invalid('already_crossed'));
  });

  it('el stop loss debe quedar por debajo del take profit, también si solo se mueve uno', () => {
    expect(check({ stopLoss: 65000, takeProfit: 58000 })).toEqual(invalid('wrong_order'));
    expect(check({ stopLoss: 58000, takeProfit: 58000 })).toEqual(invalid('wrong_order'));
    const current = { stopLoss: '58000', takeProfit: null };
    expect(check({ stopLoss: 58000, takeProfit: 57000 }, { current })).toEqual(
      invalid('wrong_order'),
    );
  });

  it('rechaza cero, negativos, decimales de más y precios que no caben en la columna', () => {
    expect(check({ stopLoss: 58000.12, takeProfit: null })).toMatchObject({ status: 'accepted' });
    for (const bad of [0, -1, 58000.123, 1e-9, 1e12, 1e300]) {
      expect(check({ stopLoss: null, takeProfit: bad }), String(bad)).toEqual(invalid('bad_price'));
    }
    expect(check({ stopLoss: null, takeProfit: 999_999_999_999 })).toMatchObject({
      status: 'accepted',
    });
  });

  it('poner o mover una línea exige precio vigente', () => {
    const next = { stopLoss: 58000, takeProfit: null };
    const current = { stopLoss: '57000', takeProfit: null };
    const noPrice = { status: 'rejected', reason: 'no_price' };
    const stale = { status: 'rejected', reason: 'stale_price' };
    expect(check(next, { tick: null })).toEqual(noPrice);
    expect(check(next, { tick: null, current })).toEqual(noPrice);
    const at = (ts: number) => ({ tick: { bid: '60000', ask: '60010', ts } });
    expect(check(next, at(NOW - STALE_MS))).toMatchObject({ status: 'accepted' });
    expect(check(next, at(NOW - STALE_MS - 1))).toEqual(stale);
    expect(check(next, at(NOW + MAX_TICK_FUTURE_MS + 1))).toEqual(stale);
  });

  it('quitar una línea siempre se puede: sin precio y con la otra quieta, aunque esté cruzada', () => {
    const current = { stopLoss: '61000', takeProfit: '65000' };
    for (const tick of [null, { bid: '60000', ask: '60010', ts: NOW }]) {
      expect(check(NONE, { current, tick })).toMatchObject({ status: 'accepted', changed: true });
      expect(check({ stopLoss: 61000, takeProfit: null }, { current, tick })).toMatchObject({
        status: 'accepted',
        changed: true,
        takeProfit: null,
      });
    }
  });
});
