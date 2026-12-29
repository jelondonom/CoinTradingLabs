import type { SymbolSummary } from '@coin/shared';

/** Resumen de 24 h de ejemplo: abrió en 100 y se movió entre 90 y 110. */
export function aSummary(overrides: Partial<SymbolSummary> = {}): SymbolSummary {
  return {
    symbol: 'BTCUSD',
    open24h: 100,
    high24h: 110,
    low24h: 90,
    volumeUsd24h: 14_210_400_000,
    closes: [110, 90, 105],
    ...overrides,
  };
}
