import { DEFAULT_STALE_AFTER_MS, staleAfterMs } from '@coin/shared';
import { describe, expect, it } from 'vitest';
import { symbolState, type SymbolStateInput } from './symbol-state.js';

/** Un símbolo con precio vigente y conexión: `live`. Cada caso cambia solo lo que prueba. */
const LIVE: SymbolStateInput = {
  symbol: 'BTCUSD',
  hasTick: true,
  stale: false,
  marketOpen: true,
  connected: true,
  msSinceTick: 0,
};

describe('symbolState', () => {
  it('con tick, precio vigente, abierto y con conexión es live', () => {
    expect(symbolState(LIVE)).toBe('live');
  });

  it('sin ningún tick es no-price, pase lo que pase con lo demás', () => {
    expect(symbolState({ ...LIVE, hasTick: false })).toBe('no-price');
    expect(symbolState({ ...LIVE, hasTick: false, stale: true, marketOpen: false })).toBe(
      'no-price',
    );
    expect(symbolState({ ...LIVE, hasTick: false, connected: false, msSinceTick: 1e9 })).toBe(
      'no-price',
    );
  });

  it('marcado obsoleto por el servidor es stale, aunque también venga cerrado (D-05)', () => {
    expect(symbolState({ ...LIVE, stale: true })).toBe('stale');
    expect(symbolState({ ...LIVE, stale: true, marketOpen: false })).toBe('stale');
  });

  it('cerrado sin estar obsoleto es unavailable (M3), también sin conexión', () => {
    expect(symbolState({ ...LIVE, marketOpen: false })).toBe('unavailable');
    expect(symbolState({ ...LIVE, marketOpen: false, connected: false, msSinceTick: 1e9 })).toBe(
      'unavailable',
    );
  });

  it('sin conexión sigue live hasta staleAfterMs y pasa a stale después (D-29)', () => {
    const offline = { ...LIVE, connected: false };
    expect(symbolState({ ...offline, msSinceTick: DEFAULT_STALE_AFTER_MS })).toBe('live');
    expect(symbolState({ ...offline, msSinceTick: DEFAULT_STALE_AFTER_MS + 1 })).toBe('stale');
  });

  it('el umbral sin conexión es el de cada símbolo, de @coin/shared', () => {
    const offline = { ...LIVE, symbol: 'EURUSD' as const, connected: false };
    const limit = staleAfterMs('EURUSD');
    expect(limit).toBeGreaterThan(DEFAULT_STALE_AFTER_MS);
    expect(symbolState({ ...offline, msSinceTick: DEFAULT_STALE_AFTER_MS + 1 })).toBe('live');
    expect(symbolState({ ...offline, msSinceTick: limit + 1 })).toBe('stale');
  });

  it('con conexión, un silencio largo no basta: lo decide el status del servidor', () => {
    expect(symbolState({ ...LIVE, msSinceTick: 1e9 })).toBe('live');
  });
});
