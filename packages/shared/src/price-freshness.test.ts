import { describe, expect, it } from 'vitest';
import { SYMBOLS, type InstrumentSymbol } from './instrument.js';
import { DEFAULT_STALE_AFTER_MS, staleAfterMs } from './price-freshness.js';

/** Símbolos con umbral de 60 s: EURUSD y NGASUSD desde el 2026-11-16, y los 7 de G5 (2026-12-18). */
const SIXTY_SECONDS: readonly InstrumentSymbol[] = [
  'EURUSD',
  'NGASUSD',
  'NFLX',
  'LLY',
  'XPTUSD',
  'AMZN',
  'MSFT',
  'AVGO',
  'ORCL',
];

describe('staleAfterMs (D-11)', () => {
  it.each(SIXTY_SECONDS)('%s se vuelve obsoleto a los 60 s', (symbol) => {
    expect(staleAfterMs(symbol)).toBe(60_000);
  });

  it.each(SYMBOLS.filter((symbol) => !SIXTY_SECONDS.includes(symbol)))(
    '%s sigue en 30 s',
    (symbol) => {
      expect(DEFAULT_STALE_AFTER_MS).toBe(30_000);
      expect(staleAfterMs(symbol)).toBe(DEFAULT_STALE_AFTER_MS);
    },
  );
});
