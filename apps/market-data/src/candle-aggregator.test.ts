import { candleSchema, type Candle, type Tick } from '@coin/shared';
import { describe, expect, it } from 'vitest';
import { CandleAggregator } from './candle-aggregator.js';

const minute = 60_000;
const start = 30_000_000 * minute;

function tick(last: number, ts: number): Tick {
  return { symbol: 'BTCUSD', bid: last - 1, ask: last + 1, last, ts };
}

describe('CandleAggregator', () => {
  it('acumula open, high, low y close dentro del mismo minuto', () => {
    const aggregator = new CandleAggregator();
    aggregator.update(tick(100, start + 1_000), '1m');
    aggregator.update(tick(105, start + 2_000), '1m');
    aggregator.update(tick(98, start + 3_000), '1m');
    const { candle, closed } = aggregator.update(tick(101, start + 4_000), '1m');

    expect(candle).toMatchObject({ openTime: start, open: 100, high: 105, low: 98, close: 101 });
    expect(candleSchema.safeParse(candle).success).toBe(true);
    expect(closed).toBeUndefined();
  });

  it('al cambiar de minuto abre una vela nueva y devuelve la terminada', () => {
    const aggregator = new CandleAggregator();
    aggregator.update(tick(100, start + 1_000), '1m');
    aggregator.update(tick(104, start + 59_000), '1m');
    const { candle, closed } = aggregator.update(tick(110, start + minute), '1m');

    expect(candle).toMatchObject({ openTime: start + minute, open: 110, high: 110, low: 110 });
    expect(closed).toMatchObject({ openTime: start, open: 100, high: 104, close: 104 });
  });

  it('lleva cada intervalo por separado', () => {
    const aggregator = new CandleAggregator();
    aggregator.update(tick(100, start), '5m');
    aggregator.update(tick(100, start), '1m');
    const fiveMinutes = aggregator.update(tick(120, start + minute), '5m');
    const oneMinute = aggregator.update(tick(120, start + minute), '1m');

    expect(fiveMinutes).toEqual({
      candle: expect.objectContaining({ openTime: start, close: 120 }),
    });
    expect(oneMinute.candle).toMatchObject({ openTime: start + minute, open: 120 });
    expect(oneMinute.closed).toMatchObject({ openTime: start });
  });

  it('un tick de un minuto ya terminado no cambia la vela en curso ni cierra nada', () => {
    const aggregator = new CandleAggregator();
    aggregator.update(tick(100, start), '1m');
    aggregator.update(tick(110, start + minute), '1m');
    const late = aggregator.update(tick(90, start + 30_000), '1m');

    expect(late).toEqual({
      candle: expect.objectContaining({ openTime: start + minute, low: 110 }),
    });
    expect(aggregator.currentCandle('BTCUSD', '1m')).toMatchObject({ openTime: start + minute });
  });

  it('currentCandle da la vela en curso, o nada si no hubo ticks', () => {
    const aggregator = new CandleAggregator();
    expect(aggregator.currentCandle('BTCUSD', '1m')).toBeUndefined();
    aggregator.update(tick(100, start), '1m');
    expect(aggregator.currentCandle('BTCUSD', '1m')).toMatchObject({ openTime: start, close: 100 });
  });

  describe('seed (vela en curso de Binance, paso 2)', () => {
    const binance = (openTime: number, prices: Partial<Candle> = {}): Candle => ({
      symbol: 'BTCUSD',
      interval: '1m',
      openTime,
      open: 95,
      high: 130,
      low: 90,
      close: 100,
      volume: 55,
      ...prices,
    });

    it('sin vela en curso, la siembra con volumen 0 y los ticks siguen sobre ella', () => {
      const aggregator = new CandleAggregator();
      aggregator.seed(binance(start));
      expect(aggregator.currentCandle('BTCUSD', '1m')).toEqual({ ...binance(start), volume: 0 });

      const { candle } = aggregator.update(tick(140, start + 30_000), '1m');
      expect(candle).toMatchObject({ open: 95, high: 140, low: 90, close: 140, volume: 0 });
    });

    it('con la misma vela, toma el open de Binance y los extremos de las dos', () => {
      const aggregator = new CandleAggregator();
      aggregator.update(tick(100, start + 40_000), '1m');
      aggregator.update(tick(135, start + 50_000), '1m');
      aggregator.seed(binance(start));

      expect(aggregator.currentCandle('BTCUSD', '1m')).toMatchObject({
        open: 95,
        high: 135,
        low: 90,
        close: 135,
        volume: 0,
      });
    });

    it('una vela más nueva reemplaza la actual sin darla por terminada', () => {
      const aggregator = new CandleAggregator();
      aggregator.update(tick(100, start + 1_000), '1m');
      aggregator.seed(binance(start + 5 * minute));

      expect(aggregator.currentCandle('BTCUSD', '1m')?.openTime).toBe(start + 5 * minute);
      const { closed } = aggregator.update(tick(101, start + 6 * minute), '1m');
      expect(closed).toMatchObject({ openTime: start + 5 * minute, open: 95 });
    });

    it('una vela más vieja se ignora', () => {
      const aggregator = new CandleAggregator();
      aggregator.update(tick(100, start + minute), '1m');
      aggregator.seed(binance(start));

      expect(aggregator.currentCandle('BTCUSD', '1m')).toMatchObject({
        openTime: start + minute,
        open: 100,
      });
    });
  });
});
