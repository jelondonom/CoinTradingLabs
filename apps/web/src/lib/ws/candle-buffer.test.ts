import type { Candle } from '@coin/shared';
import { describe, expect, it, vi } from 'vitest';
import { CandleBuffer } from './candle-buffer.js';

function candle(openTime: number, close: number, overrides: Partial<Candle> = {}): Candle {
  return {
    symbol: 'BTCUSD',
    interval: '1m',
    openTime,
    open: 100,
    high: 110,
    low: 90,
    close,
    volume: 0,
    ...overrides,
  };
}

describe('CandleBuffer', () => {
  it('actualiza la vela en curso y agrega la siguiente', () => {
    const buffer = new CandleBuffer('1m');
    buffer.push(candle(60_000, 101));
    buffer.push(candle(60_000, 102));
    buffer.push(candle(120_000, 103));
    expect(buffer.get('BTCUSD').map((c) => c.close)).toEqual([102, 103]);
  });

  it('ignora otras temporalidades y velas atrasadas', () => {
    const buffer = new CandleBuffer('1m');
    buffer.push(candle(120_000, 101));
    expect(buffer.push(candle(60_000, 99))).toBe(false);
    expect(buffer.push(candle(180_000, 99, { interval: '5m' }))).toBe(false);
    expect(buffer.get('BTCUSD')).toHaveLength(1);
  });

  it('separa las velas por símbolo', () => {
    const buffer = new CandleBuffer('1m');
    buffer.push(candle(60_000, 101));
    buffer.push(candle(60_000, 5, { symbol: 'AAPL' }));
    expect(buffer.get('AAPL')).toHaveLength(1);
    expect(buffer.get('ETHUSD')).toEqual([]);
  });

  it('reset fija la temporalidad y descarta todas las velas', () => {
    const buffer = new CandleBuffer('1m');
    buffer.push(candle(60_000, 101));
    buffer.push(candle(60_000, 5, { symbol: 'AAPL' }));
    buffer.reset('5m');
    expect(buffer.getInterval()).toBe('5m');
    expect(buffer.get('BTCUSD')).toEqual([]);
    expect(buffer.get('AAPL')).toEqual([]);
  });

  describe('replaceHistory', () => {
    it('pone el historial antes de las velas en vivo que llegaron mientras tanto', () => {
      const buffer = new CandleBuffer('1m');
      buffer.push(candle(180_000, 103));
      buffer.replaceHistory('BTCUSD', [candle(60_000, 101), candle(120_000, 102)]);
      expect(buffer.get('BTCUSD').map((c) => c.close)).toEqual([101, 102, 103]);
    });

    it('en la última vela del historial gana la de mayor volumen; si empatan, la del WebSocket', () => {
      const buffer = new CandleBuffer('1m');
      buffer.push(candle(120_000, 200, { volume: 5 }));
      buffer.replaceHistory('BTCUSD', [candle(60_000, 101), candle(120_000, 102, { volume: 9 })]);
      expect(buffer.get('BTCUSD').map((c) => c.close)).toEqual([101, 102]);

      buffer.push(candle(120_000, 300, { volume: 9 }));
      buffer.replaceHistory('BTCUSD', [candle(60_000, 101), candle(120_000, 102, { volume: 9 })]);
      expect(buffer.get('BTCUSD').map((c) => c.close)).toEqual([101, 300]);
    });

    it('al reconectar, el historial llena el hueco y corrige las velas viejas en vivo', () => {
      const buffer = new CandleBuffer('1m');
      buffer.push(candle(60_000, 1));
      buffer.push(candle(120_000, 2));
      // Hueco: la conexión se cayó y volvió en la vela de 300_000.
      buffer.push(candle(300_000, 5));
      buffer.replaceHistory('BTCUSD', [
        candle(60_000, 11),
        candle(120_000, 12),
        candle(180_000, 13),
        candle(240_000, 14),
      ]);
      expect(buffer.get('BTCUSD').map((c) => c.close)).toEqual([11, 12, 13, 14, 5]);
    });

    it('ignora velas de otro símbolo u otra temporalidad, y un historial vacío', () => {
      const buffer = new CandleBuffer('1m');
      buffer.push(candle(60_000, 101));
      buffer.replaceHistory('BTCUSD', []);
      buffer.replaceHistory('BTCUSD', [
        candle(0, 1, { symbol: 'AAPL' }),
        candle(0, 2, { interval: '5m' }),
      ]);
      expect(buffer.get('BTCUSD').map((c) => c.close)).toEqual([101]);
    });

    it('guarda como mucho 1000 velas, las más recientes', () => {
      const buffer = new CandleBuffer('1m');
      const history = Array.from({ length: 1000 }, (_, i) => candle(i * 60_000, i));
      buffer.push(candle(1000 * 60_000, 1000));
      buffer.replaceHistory('BTCUSD', history);
      const stored = buffer.get('BTCUSD');
      expect(stored).toHaveLength(1000);
      expect(stored[0]?.close).toBe(1);
      expect(stored.at(-1)?.close).toBe(1000);
    });

    it('después del historial, push sigue actualizando la vela en curso', () => {
      const buffer = new CandleBuffer('1m');
      buffer.replaceHistory('BTCUSD', [candle(60_000, 101), candle(120_000, 102)]);
      expect(buffer.push(candle(120_000, 103))).toBe(true);
      expect(buffer.get('BTCUSD').map((c) => c.close)).toEqual([101, 103]);
    });
  });

  describe('lastBeforeGap', () => {
    const withCandles = (...minutes: number[]) => {
      const buffer = new CandleBuffer('1m');
      for (const minute of minutes) buffer.push(candle(minute * 60_000, 100));
      return buffer;
    };

    it('sin huecos es la última vela; sin velas, nada', () => {
      expect(withCandles(1, 2, 3).lastBeforeGap('BTCUSD')).toBe(180_000);
      expect(withCandles(1).lastBeforeGap('BTCUSD')).toBe(60_000);
      expect(withCandles().lastBeforeGap('BTCUSD')).toBeUndefined();
    });

    it('con huecos es la vela anterior al primero', () => {
      expect(withCandles(1, 2, 4, 5, 8).lastBeforeGap('BTCUSD')).toBe(120_000);
    });

    it('un hueco se mide con la temporalidad del buffer', () => {
      const buffer = new CandleBuffer('5m');
      for (const minute of [5, 10, 20]) {
        buffer.push(candle(minute * 60_000, 100, { interval: '5m' }));
      }
      expect(buffer.lastBeforeGap('BTCUSD')).toBe(600_000);
    });
  });

  it('avisa a los suscriptores hasta que se dan de baja', () => {
    const buffer = new CandleBuffer('1m');
    const listener = vi.fn();
    const unsubscribe = buffer.subscribe(listener);
    buffer.push(candle(60_000, 101));
    unsubscribe();
    buffer.push(candle(120_000, 102));
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
