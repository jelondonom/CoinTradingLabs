import {
  candleSchema,
  type Candle,
  type CandleInterval,
  type InstrumentSymbol,
  type Tick,
} from '@coin/shared';
import { describe, expect, it } from 'vitest';
import { CandleAggregator, type CandleUpdate } from './candle-aggregator.js';

const minute = 60_000;
const hour = 60 * minute;
const start = 30_000_000 * minute;
/** 2026-12-05 10:00 UTC: alineado a 1h, no a 4h ni a 1d. */
const ten = Date.UTC(2026, 11, 5, 10);

function tick(last: number, ts: number, symbol: InstrumentSymbol = 'BTCUSD'): Tick {
  return { symbol, bid: last - 1, ask: last + 1, last, ts };
}

/** Vela de 1m terminada, como las del historial de Binance. */
function oneMinute(openTime: number, prices: Partial<Candle> = {}): Candle {
  return {
    symbol: 'BTCUSD',
    interval: '1m',
    openTime,
    open: 100,
    high: 100,
    low: 100,
    close: 100,
    volume: 7,
    ...prices,
  };
}

const of = (update: CandleUpdate, interval: CandleInterval) =>
  update.candles.find((candle) => candle.interval === interval);
const closedOf = (closed: readonly Candle[], interval: CandleInterval) =>
  closed.filter((candle) => candle.interval === interval);

describe('CandleAggregator', () => {
  it('acumula open, high, low y close dentro del mismo minuto', () => {
    const aggregator = new CandleAggregator();
    aggregator.update(tick(100, start + 1_000));
    aggregator.update(tick(105, start + 2_000));
    aggregator.update(tick(98, start + 3_000));
    const update = aggregator.update(tick(101, start + 4_000));

    const candle = of(update, '1m');
    expect(candle).toMatchObject({ openTime: start, open: 100, high: 105, low: 98, close: 101 });
    expect(candleSchema.safeParse(candle).success).toBe(true);
    expect(update.closed).toEqual([]);
    expect(update.candles.map((c) => c.interval)).toEqual(['1m', '5m', '15m', '1h', '4h', '1d']);
  });

  it('al cambiar de minuto abre una vela nueva y devuelve la terminada', () => {
    const aggregator = new CandleAggregator();
    aggregator.update(tick(100, start + 1_000));
    aggregator.update(tick(104, start + 59_000));
    const update = aggregator.update(tick(110, start + minute));

    expect(of(update, '1m')).toMatchObject({ openTime: start + minute, open: 110, high: 110 });
    expect(update.closed).toEqual([
      expect.objectContaining({
        interval: '1m',
        openTime: start,
        open: 100,
        high: 104,
        close: 104,
      }),
    ]);
    expect(of(update, '5m')).toMatchObject({ openTime: start, open: 100, high: 110, close: 110 });
  });

  it('un tick de un minuto ya terminado no cambia las velas en curso ni cierra nada', () => {
    const aggregator = new CandleAggregator();
    aggregator.update(tick(100, start));
    aggregator.update(tick(110, start + minute));
    const late = aggregator.update(tick(90, start + 30_000));

    expect(late.closed).toEqual([]);
    expect(of(late, '1m')).toMatchObject({ openTime: start + minute, low: 110 });
    expect(of(late, '5m')).toMatchObject({ low: 100 });
  });

  it('currentCandle da la vela en curso, o nada si no hubo ticks', () => {
    const aggregator = new CandleAggregator();
    expect(aggregator.currentCandle('BTCUSD', '1m')).toBeUndefined();
    expect(aggregator.currentCandle('BTCUSD', '1h')).toBeUndefined();
    aggregator.update(tick(100, start));
    expect(aggregator.currentCandle('BTCUSD', '1m')).toMatchObject({ openTime: start, close: 100 });
    expect(aggregator.currentCandle('BTCUSD', '1d')).toMatchObject({ interval: '1d', close: 100 });
  });

  describe('velas derivadas de las de 1m (paso 3)', () => {
    it('60 velas de 1m dan una de 1h: open de la primera, extremos, close de la última, volumen 0 sin klines', () => {
      const aggregator = new CandleAggregator();
      const closed: Candle[] = [];
      for (let i = 0; i < 60; i++) {
        closed.push(...aggregator.update(tick(100 + i, ten + i * minute + 1_000)).closed);
        closed.push(...aggregator.update(tick(200 - i, ten + i * minute + 30_000)).closed);
      }
      closed.push(...aggregator.update(tick(150, ten + hour + 1_000)).closed);

      expect(closedOf(closed, '1m')).toHaveLength(60);
      expect(closedOf(closed, '5m')).toHaveLength(12);
      expect(closedOf(closed, '15m')).toHaveLength(4);
      expect(closedOf(closed, '1h')).toEqual([
        {
          symbol: 'BTCUSD',
          interval: '1h',
          openTime: ten,
          open: 100,
          high: 200,
          low: 100,
          close: 141,
          volume: 0,
        },
      ]);
      expect(closedOf(closed, '4h')).toEqual([]);
      expect(aggregator.currentCandle('BTCUSD', '1h')).toMatchObject({ openTime: ten + hour });
    });

    it('4h se alinea a las 00, 04, 08… UTC y 1d a las 00:00 UTC', () => {
      const aggregator = new CandleAggregator();
      const update = aggregator.update(tick(100, Date.UTC(2026, 11, 5, 5, 30, 10)));

      expect(of(update, '15m')?.openTime).toBe(Date.UTC(2026, 11, 5, 5, 30));
      expect(of(update, '4h')?.openTime).toBe(Date.UTC(2026, 11, 5, 4));
      expect(of(update, '1d')?.openTime).toBe(Date.UTC(2026, 11, 5));
    });

    it('los minutos sin ticks no inventan velas ni precios (G2)', () => {
      const aggregator = new CandleAggregator();
      aggregator.update(tick(100, start + 1_000));
      const update = aggregator.update(tick(130, start + 3 * minute + 1_000));

      expect(update.closed).toEqual([expect.objectContaining({ interval: '1m', openTime: start })]);
      expect(of(update, '5m')).toMatchObject({ open: 100, high: 130, low: 100, close: 130 });
    });

    it('cada símbolo lleva sus propias velas', () => {
      const aggregator = new CandleAggregator();
      aggregator.update(tick(100, start, 'BTCUSD'));
      aggregator.update(tick(5, start, 'ETHUSD'));
      expect(aggregator.currentCandle('BTCUSD', '1h')?.close).toBe(100);
      expect(aggregator.currentCandle('ETHUSD', '1h')?.close).toBe(5);
    });
  });

  describe('seed (vela en curso de Binance, paso 2)', () => {
    const binance = (
      openTime: number,
      interval: CandleInterval = '1m',
      prices: Partial<Candle> = {},
    ): Candle => ({
      symbol: 'BTCUSD',
      interval,
      openTime,
      open: 95,
      high: 130,
      low: 90,
      close: 100,
      volume: 55,
      ...prices,
    });

    it('sin vela en curso, la siembra con su volumen y los ticks siguen sobre ella', () => {
      const aggregator = new CandleAggregator();
      aggregator.seed(binance(start));
      expect(aggregator.currentCandle('BTCUSD', '1m')).toEqual(binance(start));

      const update = aggregator.update(tick(140, start + 30_000));
      expect(of(update, '1m')).toMatchObject({
        open: 95,
        high: 140,
        low: 90,
        close: 140,
        volume: 55,
      });
    });

    it('con la misma vela, toma el open de Binance y los extremos de las dos', () => {
      const aggregator = new CandleAggregator();
      aggregator.update(tick(100, start + 40_000));
      aggregator.update(tick(135, start + 50_000));
      aggregator.seed(binance(start));

      expect(aggregator.currentCandle('BTCUSD', '1m')).toMatchObject({
        open: 95,
        high: 135,
        low: 90,
        close: 135,
        volume: 55,
      });
    });

    it('una vela de 1m sembrada también llega a las velas mayores', () => {
      const aggregator = new CandleAggregator();
      aggregator.update(tick(100, start + 40_000));
      aggregator.seed(binance(start));
      expect(aggregator.currentCandle('BTCUSD', '5m')).toMatchObject({
        open: 95,
        high: 130,
        low: 90,
        close: 100,
      });
    });

    it('una vela más nueva reemplaza la actual sin darla por terminada', () => {
      const aggregator = new CandleAggregator();
      aggregator.update(tick(100, start + 1_000));
      aggregator.seed(binance(start + 5 * minute));

      expect(aggregator.currentCandle('BTCUSD', '1m')?.openTime).toBe(start + 5 * minute);
      const { closed } = aggregator.update(tick(101, start + 6 * minute));
      expect(closedOf(closed, '1m')).toEqual([
        expect.objectContaining({ openTime: start + 5 * minute, open: 95 }),
      ]);
    });

    it('una vela más vieja se ignora', () => {
      const aggregator = new CandleAggregator();
      aggregator.update(tick(100, start + minute));
      expect(aggregator.seed(binance(start))).toEqual([]);

      expect(aggregator.currentCandle('BTCUSD', '1m')).toMatchObject({
        openTime: start + minute,
        open: 100,
      });
    });

    it('una vela mayor de Binance fija el open del período: ni el historial ni los ticks lo cambian', () => {
      const aggregator = new CandleAggregator();
      aggregator.update(tick(100, ten + 30 * minute));
      // Binance responde a las 10:30: su volumen de la hora ya incluye el minuto 10.
      aggregator.seed(binance(ten, '1h'), ten + 30 * minute);
      aggregator.foldHistory([oneMinute(ten + 10 * minute, { open: 80, high: 85, low: 80 })]);
      aggregator.update(tick(101, ten + 30 * minute + 5_000));

      expect(aggregator.currentCandle('BTCUSD', '1h')).toMatchObject({
        openTime: ten,
        open: 95,
        high: 130,
        low: 80,
        close: 101,
        volume: 55,
      });
    });
  });

  describe('foldHistory (historial de 1m de una reconexión, paso 3)', () => {
    it('una caída que cruza la hora: la vela de 1h se completa con el historial', () => {
      const aggregator = new CandleAggregator();
      aggregator.update(tick(100, ten + 1_000));
      aggregator.update(tick(110, ten + 58 * minute + 1_000));
      // Se cae el feed; vuelve a las 11:03 y el tick cierra la de 10:00 solo con lo visto en vivo.
      const { closed: live } = aggregator.update(tick(120, ten + hour + 3 * minute + 1_000));
      expect(closedOf(live, '1h')).toEqual([expect.objectContaining({ high: 110, close: 110 })]);

      const closed = aggregator.foldHistory([
        oneMinute(ten + 57 * minute, { high: 105, low: 100, close: 104 }),
        oneMinute(ten + 58 * minute, { open: 110, high: 112, low: 108, close: 111 }),
        oneMinute(ten + 59 * minute, { open: 111, high: 150, low: 109, close: 140 }),
        oneMinute(ten + hour, { open: 140, high: 141, low: 139, close: 139 }),
        oneMinute(ten + hour + minute, { open: 139, high: 139, low: 80, close: 90 }),
      ]);

      expect(closedOf(closed, '1h')).toEqual([
        {
          symbol: 'BTCUSD',
          interval: '1h',
          openTime: ten,
          open: 100,
          high: 150,
          low: 100,
          close: 140,
          // Los tres minutos de esa hora que trae el historial, de 7 cada uno.
          volume: 21,
        },
      ]);
      // La de 11:00 sigue en curso: toma el open y los extremos del historial y el close del tick.
      expect(aggregator.currentCandle('BTCUSD', '1h')).toMatchObject({
        openTime: ten + hour,
        open: 140,
        low: 80,
        close: 120,
      });
    });

    it('arma enteros los períodos de la caída que el historial cubre', () => {
      const aggregator = new CandleAggregator();
      aggregator.update(tick(100, ten + 30 * minute + 1_000));
      aggregator.update(tick(200, ten + 3 * hour + 10 * minute + 1_000));

      const history: Candle[] = [];
      for (let t = ten + 30 * minute; t < ten + 3 * hour + 10 * minute; t += minute) {
        const price = 100 + Math.floor((t - ten) / hour) * 10;
        history.push(oneMinute(t, { open: price, high: price + 1, low: price - 1, close: price }));
      }
      const closed = aggregator.foldHistory(history);

      expect(
        closedOf(closed, '1h').map((c) => [(c.openTime - ten) / hour, c.open, c.high, c.close]),
      ).toEqual([
        [0, 100, 101, 100],
        [1, 110, 111, 110],
        [2, 120, 121, 120],
      ]);
      // La de 4h de 08:00 la cerró el tick de las 13:10; el historial la completa hasta las 11:59.
      expect(closedOf(closed, '4h').map((c) => [c.openTime, c.open, c.high, c.close])).toEqual([
        [Date.UTC(2026, 11, 5, 8), 100, 111, 110],
      ]);
      expect(aggregator.currentCandle('BTCUSD', '1h')).toMatchObject({
        openTime: ten + 3 * hour,
        open: 130,
        close: 200,
      });
      // Cada hora suma los minutos de 7 que cubre el historial: 30, 60 y 60.
      expect(closedOf(closed, '1h').map((c) => c.volume)).toEqual([210, 420, 420]);
    });

    it('no toca velas mayores más viejas que la vela en curso si no hubo una terminada aquí', () => {
      const aggregator = new CandleAggregator();
      aggregator.update(tick(100, ten + 5 * minute));
      const history = Array.from({ length: 65 }, (_, i) => oneMinute(ten - hour + i * minute));

      expect(aggregator.foldHistory(history)).toEqual([]);
    });

    it('si el historial no empalma (caída larga), solo arma los períodos que cubre enteros', () => {
      const aggregator = new CandleAggregator();
      aggregator.update(tick(100, ten + 30 * minute));
      aggregator.update(tick(200, ten + 4 * hour + 10 * minute));

      // Las velas que da Binance empiezan a las 12:15: la de 10:00 queda como la vio el feed y la
      // de 12:00 no se arma con un pedazo.
      const history: Candle[] = [];
      for (let t = ten + 2 * hour + 15 * minute; t < ten + 4 * hour + 10 * minute; t += minute) {
        history.push(oneMinute(t, { open: 150, high: 160, low: 140, close: 150 }));
      }
      const closed = aggregator.foldHistory(history);

      expect(closedOf(closed, '1h').map((c) => (c.openTime - ten) / hour)).toEqual([3]);
    });

    it('caída larga con el historial antes del primer tick: no guarda velas a medias', () => {
      const aggregator = new CandleAggregator();
      aggregator.update(tick(100, ten + 1_000));
      aggregator.update(tick(101, ten + 20 * minute + 1_000));
      // Sin ticks desde las 10:20; el historial (las últimas velas) empieza a las 12:15.
      const history: Candle[] = [];
      for (let t = ten + 2 * hour + 15 * minute; t < ten + 4 * hour + 10 * minute; t += minute) {
        history.push(oneMinute(t, { open: 150, high: 160, low: 140, close: 150 }));
      }
      const closed = aggregator.foldHistory(history);

      // Ni la de 10:00 (el feed la vio hasta las 10:20) ni la de 12:00 (empieza a las 12:15).
      expect(closedOf(closed, '1h').map((c) => (c.openTime - ten) / hour)).toEqual([3]);
      expect(aggregator.currentCandle('BTCUSD', '1h')?.openTime).toBe(ten + 4 * hour);
    });

    it('no vuelve a guardar la última terminada si el historial no la cambia', () => {
      const aggregator = new CandleAggregator();
      aggregator.update(tick(100, ten + 1_000));
      aggregator.update(tick(100, ten + 5 * minute + 1_000));

      const closed = aggregator.foldHistory([oneMinute(ten, { volume: 9 })]);
      expect(closedOf(closed, '5m')).toEqual([]);
    });

    it('una vela mayor que llegó directo de Binance ya no la toca el historial de 1m', () => {
      const aggregator = new CandleAggregator();
      aggregator.update(tick(100, ten + 1_000));
      aggregator.update(tick(110, ten + 5 * minute + 1_000));
      aggregator.acceptClosed([
        { ...oneMinute(ten, { open: 100, high: 120, low: 95, close: 110 }), interval: '5m' },
      ]);

      const closed = aggregator.foldHistory([oneMinute(ten + minute, { high: 130 })]);
      expect(closedOf(closed, '5m')).toEqual([]);
    });

    it('sin vela en curso no arma nada: la arman los ticks o la semilla', () => {
      const aggregator = new CandleAggregator();
      expect(aggregator.foldHistory([oneMinute(ten), oneMinute(ten + minute)])).toEqual([]);
      expect(aggregator.currentCandle('BTCUSD', '1h')).toBeUndefined();
    });
  });

  describe('volumen de Binance (klines de 1m)', () => {
    /** Kline de 1m: sus precios son de operaciones y solo cuentan si no hubo ticks. */
    const kline = (openTime: number, volume: number) =>
      oneMinute(openTime, { open: 500, high: 500, low: 500, close: 500, volume });

    it('la vela en curso lleva el volumen del kline y el OHLC de los ticks', () => {
      const aggregator = new CandleAggregator();
      aggregator.update(tick(100, ten + 1_000));
      const result = aggregator.applyKline(kline(ten, 4), false);

      expect(result).toEqual({ closed: [], incomplete: [] });
      expect(aggregator.currentCandle('BTCUSD', '1m')).toMatchObject({ open: 100, volume: 4 });
      const update = aggregator.update(tick(101, ten + 2_000));
      expect(update.candles.map((c) => c.volume)).toEqual([4, 4, 4, 4, 4, 4]);
    });

    it('el cierre reescribe las velas ya terminadas con el volumen completo', () => {
      const aggregator = new CandleAggregator();
      for (let i = 0; i < 5; i++) {
        aggregator.update(tick(100 + i, ten + i * minute + 1_000));
        if (i < 4) aggregator.applyKline(kline(ten + i * minute, 10), true);
      }
      aggregator.applyKline(kline(ten + 4 * minute, 3), false);
      // El tick de las 10:05 cierra la de 1m y la de 5m con lo que haya: falta el cierre.
      const { closed } = aggregator.update(tick(200, ten + 5 * minute + 100));
      expect(closed.map((c) => [c.interval, c.volume])).toEqual([
        ['1m', 3],
        ['5m', 43],
      ]);

      const result = aggregator.applyKline(kline(ten + 4 * minute, 12), true);
      expect(result.closed).toEqual([
        expect.objectContaining({ interval: '1m', openTime: ten + 4 * minute, volume: 12 }),
        expect.objectContaining({ interval: '5m', openTime: ten, open: 100, volume: 52 }),
      ]);
      expect(result.closed[0]).toMatchObject({ open: 104, close: 104 });
      expect(result.incomplete).toEqual([]);
    });

    it('un minuto sin ticks sale del kline, como del historial', () => {
      const aggregator = new CandleAggregator();
      aggregator.update(tick(100, ten + 1_000));
      aggregator.update(tick(110, ten + 2 * minute + 1_000));

      const result = aggregator.applyKline(kline(ten + minute, 6), true);
      expect(result.closed).toEqual([
        expect.objectContaining({ openTime: ten + minute, open: 500, volume: 6 }),
      ]);
      expect(aggregator.currentCandle('BTCUSD', '5m')).toMatchObject({ high: 500, close: 110 });
    });

    it('si el minuto en curso cierra sin que haya otro tick, termina la vela anterior', () => {
      const aggregator = new CandleAggregator();
      aggregator.update(tick(100, ten + 1_000));
      aggregator.applyKline(kline(ten, 2), true);

      const result = aggregator.applyKline(kline(ten + minute, 0), true);
      expect(result.closed.map((c) => [c.openTime - ten, c.open, c.volume])).toEqual([
        [0, 100, 2],
        [minute, 500, 0],
      ]);
    });

    it('avisa las velas mayores que terminan sin tener todos sus minutos', () => {
      const aggregator = new CandleAggregator();
      // Arrancó a las 10:03: a la vela de 5m le faltan tres minutos.
      aggregator.update(tick(100, ten + 3 * minute + 1_000));
      aggregator.applyKline(kline(ten + 3 * minute, 1), true);
      expect(aggregator.applyKline(kline(ten + 4 * minute, 1), true).incomplete).toEqual([
        { symbol: 'BTCUSD', interval: '5m', openTime: ten },
      ]);
    });

    it('espera el cierre del minuto anterior si Binance dio volumen de él y no lo ha cerrado', () => {
      const aggregator = new CandleAggregator();
      aggregator.update(tick(100, ten + 1_000));
      aggregator.update(tick(101, ten + minute + 1_000));
      // Sin klines de ese minuto no hay nada que esperar (simulado, o un minuto sin operaciones).
      expect(aggregator.awaitingFinal('BTCUSD')).toBeUndefined();

      aggregator.applyKline(kline(ten + minute, 1), false);
      aggregator.update(tick(102, ten + 2 * minute + 100));
      expect(aggregator.awaitingFinal('BTCUSD')).toBe(ten + minute);
      expect(aggregator.candleAt('BTCUSD', '1m', ten + minute)).toMatchObject({ close: 101 });

      aggregator.applyKline(kline(ten + minute, 1), true);
      expect(aggregator.awaitingFinal('BTCUSD')).toBeUndefined();
    });
  });
});
