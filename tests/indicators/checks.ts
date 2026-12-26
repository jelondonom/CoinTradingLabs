/**
 * Pruebas que pasa cualquier versión correcta de cada indicador (D-40). Cada función recibe quién
 * lo calcula: las fórmulas de control (`control.test.ts`) y las de `apps/web` (`web.test.ts`). Cómo
 * usarla: `docs/qa/indicadores-referencia.md`, "Cómo compararse".
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type * as control from './control.js';
import { readTaLib, type Line, type ReferenceCandle } from './ta-lib.js';

export const RUNS = { seed: 20270101, numRuns: 200 } as const;

export type Lines = Record<string, Line>;

/** Compara vela por vela. Si algo no coincide, muestra las primeras cinco diferencias. */
export function expectLines(actual: Lines, expected: Lines, tolerance = 1e-8): void {
  for (const [name, line] of Object.entries(expected)) {
    const got = actual[name] ?? [];
    const problems = line.flatMap((value, i) => {
      const same =
        value === null ? got[i] === null : Math.abs((got[i] ?? NaN) - value) <= tolerance;
      return same ? [] : [`${name}, vela ${i + 1}: ${got[i]} en vez de ${value}`];
    });
    expect(problems.slice(0, 5)).toEqual([]);
    expect(got, name).toHaveLength(line.length);
  }
}

/** Velas de un solo precio, para los ejemplos que solo miran el cierre. */
export const fromCloses = (closes: number[]): ReferenceCandle[] =>
  closes.map((close, i) => ({
    openTime: i * 60_000,
    open: close,
    high: close,
    low: close,
    close,
    volume: 0,
  }));

const fromHighLowClose = (prices: [number, number, number][]): ReferenceCandle[] =>
  prices.map(([high, low, close], i) => ({
    openTime: i * 60_000,
    open: close,
    high,
    low,
    close,
    volume: 0,
  }));

/** Velas al azar con precios en centavos: tramos quietos, tendencias, saltos y ruido. */
export const candlesArb: fc.Arbitrary<ReferenceCandle[]> = fc
  .record({
    start: fc.integer({ min: 100, max: 10_000_000 }),
    legs: fc.array(
      fc.record({
        bars: fc.oneof(fc.constant(1), fc.integer({ min: 1, max: 30 })),
        move: fc.oneof(fc.constant(0), fc.integer({ min: -400, max: 400 })),
        up: fc.nat(150),
        down: fc.nat(150),
      }),
      { maxLength: 24 },
    ),
  })
  .map(({ start, legs }) => {
    const candles: ReferenceCandle[] = [];
    let open = start;
    for (const { bars, move, up, down } of legs) {
      for (let bar = 0; bar < bars; bar += 1) {
        const close = Math.max(open + move, 1);
        candles.push({
          openTime: candles.length * 60_000,
          open: open / 100,
          high: (Math.max(open, close) + up) / 100,
          low: Math.max(Math.min(open, close) - down, 1) / 100,
          close: close / 100,
          volume: up,
        });
        open = close;
      }
    }
    return candles;
  });

const highestPrice = (candles: ReferenceCandle[]): number =>
  Math.max(...candles.map((candle) => candle.high), 1);

/**
 * El precio sube o baja lo mismo en cada vela, o se queda quieto. Aquí el valor de cada indicador
 * sale con lápiz y papel para cualquier período, también los que TA-Lib no publica. Los precios
 * llegan a 100.000 y se mueven centavos: una fórmula que pierde precisión se nota.
 */
const trendArb = fc
  .record({
    start: fc.integer({ min: 500_000, max: 10_000_000 }),
    step: fc.oneof(fc.constant(0), fc.integer({ min: -20, max: 20 })),
    wick: fc.nat(15),
  })
  .map(({ start, step, wick }) => {
    const candles = fromHighLowClose(
      Array.from({ length: 120 }, (_, i) => {
        const close = start + step * i;
        return [(close + wick) / 100, (close - wick) / 100, close / 100];
      }),
    );
    /** La línea que da `value` en cada vela desde `first`. */
    const line = (first: number, value: (close: number) => number): Line =>
      candles.map(({ close }, i) => (i < first ? null : value(close)));
    return { candles, step: step / 100, wick: wick / 100, line, tolerance: start * 1e-12 };
  });

export const periodArb = fc.record({ period: fc.integer({ min: 2, max: 40 }) });
/** La rápida y la lenta vienen en cualquier orden, o iguales. */
export const macdArb = fc.record({
  fast: fc.integer({ min: 2, max: 40 }),
  slow: fc.integer({ min: 2, max: 40 }),
  signal: fc.integer({ min: 2, max: 20 }),
});
export const squeezeArb = fc.record({
  period: fc.integer({ min: 2, max: 40 }),
  bands: fc.constantFrom(1.5, 2, 2.5),
  channel: fc.constantFrom(1, 1.5, 2),
});

/** Lo que vale para todos, con velas y parámetros al azar. */
function itFollowsTheRules<P>(indicator: {
  calculate: (candles: ReferenceCandle[], params: P) => Lines;
  params: fc.Arbitrary<P>;
  /** Por línea, la primera vela con valor, contando desde 0. */
  first: (params: P) => Record<string, number>;
  /** Líneas que no cambian cuando todos los precios se multiplican por lo mismo. */
  scaleFree?: string[];
}): void {
  const { calculate, params: paramsArb, first, scaleFree = [] } = indicator;

  it('da un valor por vela: vacío al principio y desde ahí siempre un número', () => {
    fc.assert(
      fc.property(candlesArb, paramsArb, (candles, params) => {
        const lines = calculate(candles, params);
        for (const [name, start] of Object.entries(first(params))) {
          const line = lines[name] ?? [];
          expect(line, name).toHaveLength(candles.length);
          const wrong = line.findIndex((value, i) =>
            i < start ? value !== null : !Number.isFinite(value),
          );
          expect(wrong, `${name}: vela con un valor que no corresponde, desde 0`).toBe(-1);
        }
      }),
      RUNS,
    );
  });

  it('una vela nueva no cambia los valores anteriores', () => {
    fc.assert(
      fc.property(candlesArb, paramsArb, fc.nat(), (candles, params, cut) => {
        const kept = cut % (candles.length + 1);
        const whole = Object.entries(calculate(candles, params));
        expect(calculate(candles.slice(0, kept), params)).toEqual(
          Object.fromEntries(whole.map(([name, line]) => [name, line.slice(0, kept)])),
        );
      }),
      RUNS,
    );
  });

  it('con precios mil veces más altos o más bajos, el dibujo es el mismo', () => {
    // Una potencia de 2 no redondea: se compara exacto, y sale a la luz cualquier límite fijo.
    fc.assert(
      fc.property(
        candlesArb,
        paramsArb,
        fc.constantFrom(1024, 1 / 1024),
        (candles, params, factor) => {
          const scaled = candles.map((candle) => ({
            ...candle,
            open: candle.open * factor,
            high: candle.high * factor,
            low: candle.low * factor,
            close: candle.close * factor,
          }));
          const lines = Object.entries(calculate(candles, params));
          expect(calculate(scaled, params)).toEqual(
            Object.fromEntries(
              lines.map(([name, line]) => [
                name,
                scaleFree.includes(name)
                  ? line
                  : line.map((value) => (value === null ? null : value * factor)),
              ]),
            ),
          );
        },
      ),
      RUNS,
    );
  });
}

/** Todos los valores de una línea están entre `min` y `max`. */
function expectBetween(line: Line, min: number, max: number): void {
  const outside = line.filter((value) => value !== null && !(value >= min && value <= max));
  expect(outside).toEqual([]);
}

/** Entre 0 y 100. El margen es para el redondeo de la última cifra. */
const expectPercent = (line: Line): void => expectBetween(line, -1e-9, 100 + 1e-9);

function itStaysWithinTheCloses(
  average: (candles: ReferenceCandle[], params: { period: number }) => Line,
): void {
  it('nunca sale del rango de los cierres', () => {
    fc.assert(
      fc.property(candlesArb, periodArb, (candles, params) => {
        const closes = candles.map((candle) => candle.close);
        const margin = highestPrice(candles) * 1e-10;
        const line = average(candles, params);
        expectBetween(line, Math.min(...closes) - margin, Math.max(...closes) + margin);
      }),
      RUNS,
    );
  });
}

export function checkSma(name: string, sma: typeof control.sma): void {
  describe(`SMA: ${name}`, () => {
    it('da lo que sale a mano', () => {
      expectLines(sma(fromCloses([1, 2, 3, 10, 4]), { period: 3 }), {
        sma: [null, null, 2, 5, 17 / 3],
      });
    });

    it('coincide con TA-Lib 0.8.4', () => {
      const { candles, output } = readTaLib('sma');
      expectLines(sma(candles, { period: 30 }), { sma: output('outReal') });
    });

    it('en una subida o bajada pareja va medio período atrás del precio', () => {
      fc.assert(
        fc.property(trendArb, periodArb, ({ candles, step, line, tolerance }, { period }) => {
          const lag = (step * (period - 1)) / 2;
          expectLines(
            sma(candles, { period }),
            { sma: line(period - 1, (close) => close - lag) },
            tolerance,
          );
        }),
        RUNS,
      );
    });

    itStaysWithinTheCloses((candles, params) => sma(candles, params).sma);

    itFollowsTheRules({
      calculate: sma,
      params: periodArb,
      first: ({ period }) => ({ sma: period - 1 }),
    });
  });
}

export function checkEma(name: string, ema: typeof control.ema): void {
  describe(`EMA: ${name}`, () => {
    it('da lo que sale a mano: empieza con la SMA', () => {
      expectLines(ema(fromCloses([1, 2, 3, 10, 4]), { period: 3 }), {
        ema: [null, null, 2, 6, 5],
      });
    });

    it('coincide con TA-Lib 0.8.4', () => {
      const { candles, output } = readTaLib('ema');
      expectLines(ema(candles, { period: 30 }), { ema: output('outReal') });
    });

    it('en una subida o bajada pareja va medio período atrás del precio', () => {
      fc.assert(
        fc.property(trendArb, periodArb, ({ candles, step, line, tolerance }, { period }) => {
          const lag = (step * (period - 1)) / 2;
          expectLines(
            ema(candles, { period }),
            { ema: line(period - 1, (close) => close - lag) },
            tolerance,
          );
        }),
        RUNS,
      );
    });

    itStaysWithinTheCloses((candles, params) => ema(candles, params).ema);

    itFollowsTheRules({
      calculate: ema,
      params: periodArb,
      first: ({ period }) => ({ ema: period - 1 }),
    });
  });
}

const bollingerArb = fc.record({
  period: fc.integer({ min: 2, max: 40 }),
  width: fc.constantFrom(1, 1.5, 2, 3),
});

export function checkBollinger(name: string, bollinger: typeof control.bollinger): void {
  describe(`Bollinger: ${name}`, () => {
    it('da lo que sale a mano: la desviación se divide entre N', () => {
      const candles = fromCloses([2, 4, 4, 4, 5, 5, 7, 9]);
      const empty = Array.from({ length: 7 }, () => null);
      expectLines(bollinger(candles, { period: 8, width: 2 }), {
        upper: [...empty, 9],
        middle: [...empty, 5],
        lower: [...empty, 1],
      });
    });

    it('coincide con TA-Lib 0.8.4', () => {
      const { candles, output } = readTaLib('bbands');
      expectLines(bollinger(candles, { period: 20, width: 2 }), {
        upper: output('outRealUpperBand'),
        middle: output('outRealMiddleBand'),
        lower: output('outRealLowerBand'),
      });
    });

    it('en una subida o bajada pareja, las bandas quedan a la distancia exacta', () => {
      fc.assert(
        fc.property(trendArb, bollingerArb, ({ candles, step, line, tolerance }, params) => {
          const { period, width } = params;
          const lag = (step * (period - 1)) / 2;
          const half = width * Math.abs(step) * Math.sqrt((period ** 2 - 1) / 12);
          expectLines(
            bollinger(candles, params),
            {
              upper: line(period - 1, (close) => close - lag + half),
              middle: line(period - 1, (close) => close - lag),
              lower: line(period - 1, (close) => close - lag - half),
            },
            tolerance,
          );
        }),
        RUNS,
      );
    });

    it('la media queda siempre entre las dos bandas', () => {
      fc.assert(
        fc.property(candlesArb, periodArb, (candles, { period }) => {
          const { upper, middle, lower } = bollinger(candles, { period, width: 2 });
          const crossed = middle.findIndex((center, i) => {
            const [top = null, bottom = null] = [upper[i], lower[i]];
            return (
              center !== null &&
              !(top !== null && bottom !== null && bottom <= center && center <= top)
            );
          });
          expect(crossed).toBe(-1);
        }),
        RUNS,
      );
    });

    itFollowsTheRules({
      calculate: bollinger,
      params: bollingerArb,
      first: ({ period }) => ({ upper: period - 1, middle: period - 1, lower: period - 1 }),
    });
  });
}

export function checkRsi(name: string, rsi: typeof control.rsi): void {
  describe(`RSI: ${name}`, () => {
    it('da lo que sale a mano, con el suavizado de Wilder', () => {
      expectLines(rsi(fromCloses([10, 11, 10, 12]), { period: 2 }), {
        rsi: [null, null, 50, 250 / 3],
      });
    });

    it('coincide con TA-Lib 0.8.4', () => {
      const { candles, output } = readTaLib('rsi');
      expectLines(rsi(candles, { period: 14 }), { rsi: output('outReal') });
    });

    it('si solo sube es 100, si solo baja es 0 y quieto es 50', () => {
      fc.assert(
        fc.property(trendArb, periodArb, ({ candles, step, line }, params) => {
          const value = 50 + 50 * Math.sign(step);
          expectLines(rsi(candles, params), { rsi: line(params.period, () => value) });
        }),
        RUNS,
      );
    });

    it('siempre está entre 0 y 100', () => {
      fc.assert(
        fc.property(candlesArb, periodArb, (candles, params) => {
          expectPercent(rsi(candles, params).rsi);
        }),
        RUNS,
      );
    });

    itFollowsTheRules({
      calculate: rsi,
      params: periodArb,
      first: ({ period }) => ({ rsi: period }),
      scaleFree: ['rsi'],
    });
  });
}

export function checkMacd(name: string, macd: typeof control.macd): void {
  describe(`MACD: ${name}`, () => {
    it('da lo que sale a mano: las dos EMA empiezan en la misma vela', () => {
      // En la vela 3 la rápida vale 2 y la lenta 3. Con su propio inicio, la rápida valdría 3.
      const lines = macd(fromCloses([5, 1, 3, 8, 2]), { fast: 2, slow: 3, signal: 2 });
      expectLines(lines, {
        macd: [null, null, null, 1 / 2, -5 / 12],
        signal: [null, null, null, -1 / 4, -13 / 36],
        histogram: [null, null, null, 3 / 4, -1 / 18],
      });
    });

    it('coincide con TA-Lib 0.8.4', () => {
      const { candles, output } = readTaLib('macd');
      expectLines(macd(candles, { fast: 12, slow: 26, signal: 9 }), {
        macd: output('outMACD'),
        signal: output('outMACDSignal'),
        histogram: output('outMACDHist'),
      });
    });

    it('si la rápida es más larga que la lenta, las intercambia, como TA-Lib', () => {
      const { candles } = readTaLib('macd');
      expect(macd(candles, { fast: 26, slow: 12, signal: 9 })).toEqual(
        macd(candles, { fast: 12, slow: 26, signal: 9 }),
      );
    });

    it('en una subida o bajada pareja, la línea y la señal son iguales y no cambian', () => {
      fc.assert(
        fc.property(trendArb, macdArb, ({ candles, step, line, tolerance }, params) => {
          const { fast, slow, signal } = params;
          const first = Math.max(fast, slow) + signal - 2;
          const distance = (step * Math.abs(slow - fast)) / 2;
          expectLines(
            macd(candles, params),
            {
              macd: line(first, () => distance),
              signal: line(first, () => distance),
              histogram: line(first, () => 0),
            },
            tolerance,
          );
        }),
        RUNS,
      );
    });

    it('el histograma es la línea menos la señal', () => {
      fc.assert(
        fc.property(candlesArb, macdArb, (candles, params) => {
          const { macd: line, signal, histogram } = macd(candles, params);
          const expected = line.map((value, i) =>
            value === null ? null : value - (signal[i] ?? NaN),
          );
          expectLines({ histogram }, { histogram: expected }, highestPrice(candles) * 1e-10);
        }),
        RUNS,
      );
    });

    itFollowsTheRules({
      calculate: macd,
      params: macdArb,
      first: ({ fast, slow, signal }) => {
        const start = Math.max(fast, slow) + signal - 2;
        return { macd: start, signal: start, histogram: start };
      },
    });
  });
}

export function checkAdx(name: string, adx: typeof control.adx): void {
  describe(`ADX: ${name}`, () => {
    it('da lo que sale a mano: Wilder empieza con período − 1 movimientos', () => {
      // La vela 3 supera a la 2 por arriba (3) y por abajo (1): cuenta solo el movimiento mayor.
      // La vela 5 abre lejos del cierre anterior: su rango es 5, no 4.
      // La vela 6 supera a la 5 lo mismo por arriba que por abajo (0,5): no cuenta ninguno.
      const candles = fromHighLowClose([
        [10, 8, 9],
        [13, 9, 11],
        [16, 8, 12],
        [12, 7, 8],
        [13, 9, 12],
        [13.5, 8.5, 10],
      ]);
      expectLines(adx(candles, { period: 2 }), {
        plusDi: [null, null, 45, 22.5, 21.25, 10.625],
        minusDi: [null, null, 0, 10, 5, 2.5],
        adx: [null, null, null, 900 / 13, 17_900 / 273, 5_800 / 91],
      });
    });

    it('coincide con TA-Lib 0.8.4', () => {
      const { candles, output } = readTaLib('adx');
      expectLines(adx(candles, { period: 14 }), {
        adx: output('outReal'),
        plusDi: readTaLib('plus_di').output('outReal'),
        minusDi: readTaLib('minus_di').output('outReal'),
      });
    });

    it('en una subida o bajada pareja es 100, y con el precio quieto, 0', () => {
      fc.assert(
        fc.property(trendArb, periodArb, ({ candles, step, wick, line }, { period }) => {
          const range = Math.max(2 * wick, Math.abs(step) + wick);
          const share = step === 0 ? 0 : (100 * Math.abs(step)) / range;
          // Un centavo sobre un precio de 100.000 deja menos cifras: por eso aquí se tolera 1e-6.
          expectLines(
            adx(candles, { period }),
            {
              plusDi: line(period, () => (step > 0 ? share : 0)),
              minusDi: line(period, () => (step < 0 ? share : 0)),
              adx: line(2 * period - 1, () => (step === 0 ? 0 : 100)),
            },
            1e-6,
          );
        }),
        RUNS,
      );
    });

    it('ADX, +DI y −DI siempre están entre 0 y 100', () => {
      fc.assert(
        fc.property(candlesArb, periodArb, (candles, params) => {
          Object.values(adx(candles, params)).forEach(expectPercent);
        }),
        RUNS,
      );
    });

    itFollowsTheRules({
      calculate: adx,
      params: periodArb,
      first: ({ period }) => ({ plusDi: period, minusDi: period, adx: 2 * period - 1 }),
      scaleFree: ['plusDi', 'minusDi', 'adx'],
    });
  });
}

export function checkSqueeze(name: string, squeeze: typeof control.squeeze): void {
  describe(`Squeeze Momentum: ${name}`, () => {
    it('da lo que sale a mano, dentro y fuera de compresión', () => {
      // La desviación es 2,449. El rango promedio es 3,333 con mechas de 1 y 2,667 con mechas de 0,5.
      // Hay compresión si `bands` desviaciones miden menos que `channel` rangos.
      for (const { wick, bands, channel, on } of [
        { wick: 1, bands: 2, channel: 1.5, on: 1 }, // 4,899 y 5
        { wick: 0.5, bands: 2, channel: 1.5, on: 0 }, // 4,899 y 4
        { wick: 1, bands: 2.5, channel: 1.5, on: 0 }, // 6,124 y 5
        { wick: 0.5, bands: 1.5, channel: 1.5, on: 1 }, // 3,674 y 4
        { wick: 1, bands: 2, channel: 1, on: 0 }, // 4,899 y 3,333
        { wick: 0.5, bands: 2, channel: 2, on: 1 }, // 4,899 y 5,333
      ]) {
        const candles = fromHighLowClose(
          [10, 10, 10, 13, 16].map((close) => [close + wick, close - wick, close]),
        );
        expectLines(squeeze(candles, { period: 3, bands, channel }), {
          momentum: [null, null, null, null, 37 / 12],
          on: [null, null, null, null, on],
        });
      }
    });

    it('coincide con TA-Lib 0.8.4', () => {
      const { candles, output } = readTaLib('sqzmom');
      expectLines(squeeze(candles, { period: 20, bands: 2, channel: 1.5 }), {
        momentum: output('outMomentum'),
        // TA-Lib da el nivel de compresión: 2 es Keltner 1,5 y 3 es uno más estrecho.
        on: output('outSqueeze').map((level) => (level === null ? null : level >= 2 ? 1 : 0)),
      });
    });

    it('en una subida o bajada pareja, el momentum no cambia', () => {
      fc.assert(
        fc.property(trendArb, periodArb, ({ candles, step, line, tolerance }, { period }) => {
          expectLines(
            squeeze(candles, { period, bands: 2, channel: 1.5 }),
            { momentum: line(2 * period - 2, () => (step * (period - 1)) / 2) },
            tolerance,
          );
        }),
        RUNS,
      );
    });

    it('un precio que no se mueve nada no está en compresión', () => {
      const still = fromCloses(Array.from({ length: 6 }, () => 0.1));
      expectLines(squeeze(still, { period: 3, bands: 2, channel: 1.5 }), {
        momentum: [null, null, null, null, 0, 0],
        on: [null, null, null, null, 0, 0],
      });
    });

    itFollowsTheRules({
      calculate: squeeze,
      params: squeezeArb,
      first: ({ period }) => ({ momentum: 2 * period - 2, on: 2 * period - 2 }),
      scaleFree: ['on'],
    });
  });
}
