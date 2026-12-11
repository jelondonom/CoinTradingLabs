import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.js';
import { priceSourceNote } from './price-source.js';

describe('priceSourceNote (D-33)', () => {
  it('siempre empieza con "Dinero ficticio de práctica."', () => {
    for (const symbol of ['BTCUSD', 'AAPL', 'XAUUSD', 'EURUSD'] as const) {
      expect(priceSourceNote(symbol).startsWith(t('ticket.practice'))).toBe(true);
    }
  });

  it('cripto y EURUSD: spot; acciones y materias primas: perpetuo que sigue al activo', () => {
    expect(priceSourceNote('BTCUSD')).toContain('spot');
    expect(priceSourceNote('EURUSD')).toContain('spot');
    expect(priceSourceNote('AAPL')).toContain('perpetuo de Binance que sigue a AAPL');
    expect(priceSourceNote('AAPL')).toContain('bolsa');
    expect(priceSourceNote('XAUUSD')).toContain('perpetuo de Binance que sigue a XAUUSD');
    expect(priceSourceNote('XAUUSD')).not.toContain('spot');
  });
});
