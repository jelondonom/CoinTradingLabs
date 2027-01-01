/**
 * Propiedades de `checkProtection` (`docs/engine-rules.md` §13, D-42): qué líneas de stop loss y take
 * profit se pueden poner. Comparan el motor con la tabla de la regla, escrita aquí con enteros. Son
 * deterministas: semilla fija, sin reloj ni red.
 */
import { staleAfterMs, type Instrument } from '@coin/shared';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  checkProtection,
  isStopLossCrossed,
  isTakeProfitCrossed,
} from '../../apps/api/src/engine/index.js';
import {
  NOW,
  futureTickArb,
  instrumentArb,
  isStaleTick,
  scaled,
  tickArb,
  toScaled,
  toScaledOrThrow,
} from './engine-harness.js';

const RUNS = { seed: 20270101, numRuns: 500 } as const;

/** Precio de cada línea como texto exacto, o `null` si no tiene. */
type Lines = { stopLoss: string | null; takeProfit: string | null };
type Case = {
  instrument: Instrument;
  tick: { bid: string; ask: string; ageMs: number } | null;
  current: Lines;
  next: Lines;
};

/** Lo que ve el motor: las líneas guardadas llegan de la base como texto; las pedidas, del JSON. */
function check({ instrument, tick, current, next }: Case) {
  const asJson = (line: string | null) => (line === null ? null : Number(line));
  return checkProtection({
    now: NOW,
    tick: tick && { bid: tick.bid, ask: tick.ask, ts: NOW - tick.ageMs },
    staleAfterMs: staleAfterMs(instrument.symbol),
    pricePrecision: instrument.pricePrecision,
    current,
    next: { stopLoss: asJson(next.stopLoss), takeProfit: asJson(next.takeProfit) },
  });
}

/** Un precio en la unidad de `NUMERIC(20,8)`. */
const units = (price: string | null) => (price === null ? null : toScaledOrThrow(price, 8));

/** La tabla de §13, filas 2 a 5. La fila 1 (posición ajena o cerrada) es de la ruta. */
function expected({ instrument, tick, current, next }: Case): string {
  // Fila 2.
  for (const line of [next.stopLoss, next.takeProfit]) {
    if (line === null) continue;
    if (toScaled(line, instrument.pricePrecision) === null) return 'bad_price';
    if (toScaledOrThrow(line, 8) >= 10n ** 20n) return 'bad_price';
  }
  // Fila 3.
  const [stopLoss, takeProfit] = [units(next.stopLoss), units(next.takeProfit)];
  if (stopLoss !== null && takeProfit !== null && stopLoss >= takeProfit) return 'wrong_order';
  // Filas 4 y 5: solo la línea nueva o movida.
  const newStopLoss = stopLoss === units(current.stopLoss) ? null : stopLoss;
  const newTakeProfit = takeProfit === units(current.takeProfit) ? null : takeProfit;
  if (newStopLoss === null && newTakeProfit === null) return 'accepted';
  if (!tick) return 'no_price';
  if (isStaleTick(instrument.symbol, tick.ageMs)) return 'stale_price';
  const bid = toScaledOrThrow(tick.bid, 8);
  if (newStopLoss !== null && bid <= newStopLoss) return 'already_crossed';
  if (newTakeProfit !== null && bid >= newTakeProfit) return 'already_crossed';
  return 'accepted';
}

const outcome = (result: ReturnType<typeof check>): string => {
  if (result.status === 'accepted') return 'accepted';
  return result.reason === 'invalid_protection' ? result.detail : result.reason;
};

/** Una línea alrededor de `bid`: en el borde, a unos pasos o lejos, siempre mayor que cero. */
const lineArb = (bid: string, { pricePrecision }: Instrument) =>
  fc
    .oneof(fc.integer({ min: -2, max: 2 }), fc.integer({ min: -100_000, max: 100_000 }))
    .map((steps) => toScaledOrThrow(bid, pricePrecision) + BigInt(steps))
    .map((price) => scaled(price < 1n ? 1n : price, pricePrecision));

/** Una línea que no cabe: con un decimal de más, o de 1e12 (`NUMERIC(20,8)` guarda 12 enteros). */
const badLineArb = ({ pricePrecision }: Instrument) =>
  fc.oneof(
    fc
      .tuple(fc.integer({ min: 0, max: 100_000 }), fc.integer({ min: 1, max: 9 }))
      .map(([price, last]) => scaled(price * 10 + last, pricePrecision + 1)),
    fc.constant('1000000000000'),
  );

const caseArb: fc.Arbitrary<Case> = instrumentArb.chain((instrument) =>
  fc
    .oneof(
      { weight: 6, arbitrary: tickArb(instrument, staleAfterMs(instrument.symbol)) },
      { weight: 1, arbitrary: tickArb(instrument, 10 * staleAfterMs(instrument.symbol)) },
      { weight: 1, arbitrary: futureTickArb(instrument) },
    )
    .chain((tick) => {
      const line = lineArb(tick.bid, instrument);
      const saved = fc.option(line, { nil: null });
      return fc
        .record({
          hasTick: fc.integer({ min: 0, max: 7 }).map((n) => n > 0),
          current: fc.record({ stopLoss: saved, takeProfit: saved }),
          // Por cada línea: la misma que tenía, ninguna, otra o una que no cabe.
          next: fc.record({
            stopLoss: fc.oneof(
              { weight: 3, arbitrary: fc.constant('same' as const) },
              { weight: 1, arbitrary: fc.constant(null) },
              { weight: 4, arbitrary: line },
              { weight: 1, arbitrary: badLineArb(instrument) },
            ),
            takeProfit: fc.oneof(
              { weight: 3, arbitrary: fc.constant('same' as const) },
              { weight: 1, arbitrary: fc.constant(null) },
              { weight: 4, arbitrary: line },
              { weight: 1, arbitrary: badLineArb(instrument) },
            ),
          }),
        })
        .map(({ hasTick, current, next }) => ({
          instrument,
          tick: hasTick ? tick : null,
          current,
          next: {
            stopLoss: next.stopLoss === 'same' ? current.stopLoss : next.stopLoss,
            takeProfit: next.takeProfit === 'same' ? current.takeProfit : next.takeProfit,
          },
        }));
    }),
);

describe('stop loss y take profit: qué líneas se pueden poner', () => {
  it('decide la primera fila de la tabla que falla, y lo aceptado es justo lo pedido', () => {
    const seen = new Map<string, number>();
    fc.assert(
      fc.property(caseArb, (input) => {
        const result = check(input);
        expect(outcome(result)).toBe(expected(input));
        seen.set(outcome(result), (seen.get(outcome(result)) ?? 0) + 1);
        if (result.status !== 'accepted') return;
        const { current, next } = input;
        expect(units(result.stopLoss?.toFixed() ?? null)).toBe(units(next.stopLoss));
        expect(units(result.takeProfit?.toFixed() ?? null)).toBe(units(next.takeProfit));
        expect(result.changed).toBe(
          units(next.stopLoss) !== units(current.stopLoss) ||
            units(next.takeProfit) !== units(current.takeProfit),
        );
      }),
      { ...RUNS, numRuns: 2_000 },
    );
    // Sin casos de cada resultado, la comparación no probaría esa fila.
    for (const row of [
      'accepted',
      'bad_price',
      'wrong_order',
      'no_price',
      'stale_price',
      'already_crossed',
    ]) {
      expect(seen.get(row) ?? 0, row).toBeGreaterThanOrEqual(50);
    }
  });

  it('quitar una línea siempre se puede, también sin precio y con la otra ya cruzada', () => {
    const linesArb = fc.constantFrom<(keyof Lines)[]>(
      ['stopLoss'],
      ['takeProfit'],
      ['stopLoss', 'takeProfit'],
    );
    fc.assert(
      fc.property(caseArb, linesArb, (input, removed) => {
        const next = { ...input.current };
        for (const line of removed) next[line] = null;
        // Lo guardado cumple la fila 3; con las dos líneas al revés no habría caso que mirar.
        fc.pre(next.stopLoss === null || next.takeProfit === null);
        expect(check({ ...input, next }).status).toBe('accepted');
      }),
      RUNS,
    );
  });

  it('el cruce es exacto: en la línea sí, a un paso no, con texto o con número', () => {
    fc.assert(
      fc.property(
        instrumentArb,
        fc.integer({ min: 2, max: 2_000_000_000 }),
        ({ pricePrecision }, steps) => {
          const [below, line, above] = [steps - 1, steps, steps + 1].map((price) =>
            scaled(price, pricePrecision),
          ) as [string, string, string];
          for (const of of [String, Number]) {
            expect(isStopLossCrossed(of(line), below)).toBe(true);
            expect(isStopLossCrossed(of(line), line)).toBe(true);
            expect(isStopLossCrossed(of(line), above)).toBe(false);
            expect(isTakeProfitCrossed(of(line), below)).toBe(false);
            expect(isTakeProfitCrossed(of(line), line)).toBe(true);
            expect(isTakeProfitCrossed(of(line), above)).toBe(true);
          }
        },
      ),
      RUNS,
    );
  });
});
