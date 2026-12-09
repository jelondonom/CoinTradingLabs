/**
 * Propiedades de la orden por monto (D-09, `docs/engine-rules.md` §5 y §6) contra el motor real
 * (`executeAmountOrder`). La cantidad esperada sale de un oráculo con enteros (`amountUnits`), no
 * del decimal del motor. Son deterministas: semilla fija, sin reloj, red ni base de datos.
 */
import { INITIAL_BALANCE_USD, type Instrument } from '@coin/shared';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { dec } from '../../apps/api/src/engine/index.js';
import {
  amountArb,
  amountCeilCents,
  amountUnits,
  apply,
  applyAmount,
  equityOf,
  expectedOutcome,
  instrumentArb,
  materialize,
  minOrderCents,
  newSim,
  notionalCents,
  NOW,
  scaled,
  tickArb,
  toScaledOrThrow,
  type AmountCommand,
  type Sim,
} from './engine-harness.js';

const RUNS = { seed: 20270101, numRuns: 500 } as const;

type Tick = { bid: string; ask: string; ageMs: number };

/** Orden por monto sobre una cuenta nueva que, si `holdUsd > 0`, ya compró por ese presupuesto. */
type Scenario = {
  instrument: Instrument;
  tick: Tick;
  holdUsd: number;
  side: 'buy' | 'sell';
  amountUsd: string;
};

function scenarioArb(
  overrides: Partial<{ [K in keyof Scenario]: fc.Arbitrary<Scenario[K]> }> = {},
): fc.Arbitrary<Scenario> {
  return instrumentArb.chain((instrument) =>
    fc.record({
      instrument: fc.constant(instrument),
      tick: tickArb(instrument),
      holdUsd: fc.oneof(fc.constant(0), fc.integer({ min: 10, max: 40_000 })),
      side: fc.constantFrom('buy' as const, 'sell' as const),
      amountUsd: amountArb,
      ...overrides,
    }),
  );
}

/** Prepara la cuenta del escenario y la orden por monto, sin ejecutarla. */
function setup(scenario: Scenario): { sim: Sim; command: AmountCommand } {
  const sim = newSim();
  const base = { instrument: scenario.instrument, tradable: true, tick: scenario.tick, now: NOW };
  if (scenario.holdUsd > 0) {
    apply(sim, materialize(sim, { ...base, size: { kind: 'budget', usd: scenario.holdUsd } }));
  }
  return { sim, command: { ...base, side: scenario.side, amountUsd: scenario.amountUsd } };
}

/** Unidades mínimas que el oráculo espera: `ask` en compras, `bid` en ventas. */
function expectedUnits(command: AmountCommand): bigint {
  const tick = command.tick as Tick;
  const price = command.side === 'buy' ? tick.ask : tick.bid;
  return amountUnits(command.amountUsd, price, command.instrument.quantityPrecision);
}

function heldUnits(sim: Sim, instrument: Instrument): bigint {
  const position = sim.positions.get(instrument.symbol);
  return position ? toScaledOrThrow(position.quantity.toFixed(), instrument.quantityPrecision) : 0n;
}

function cents(value: { toFixed(): string }): bigint {
  return toScaledOrThrow(value.toFixed(), 2);
}

describe('orden por monto (D-09)', () => {
  it('P1: una compra nunca gasta más que amountUsd redondeado al centavo hacia arriba', () => {
    let filled = 0;
    fc.assert(
      fc.property(scenarioArb({ side: fc.constant('buy' as const) }), (scenario) => {
        const { sim, command } = setup(scenario);
        const balanceBefore = cents(sim.balance);
        const { result } = applyAmount(sim, command);
        if (result.status !== 'filled') return;
        filled += 1;
        const cap = amountCeilCents(command.amountUsd);
        expect(cents(result.notional)).toBeLessThanOrEqual(cap);
        expect(balanceBefore - cents(sim.balance)).toBeLessThanOrEqual(cap);
      }),
      RUNS,
    );
    // Sin compras ejecutadas la propiedad no prueba nada.
    expect(filled).toBeGreaterThan(RUNS.numRuns / 4);
  });

  it('P2: a precio fijo, ninguna secuencia de compras y ventas por monto sube el equity', () => {
    const scenarios = instrumentArb.chain((instrument) =>
      fc.record({
        instrument: fc.constant(instrument),
        tick: tickArb(instrument),
        orders: fc.array(
          fc.record({
            side: fc.constantFrom('buy' as const, 'sell' as const),
            amountUsd: amountArb,
          }),
          { minLength: 1, maxLength: 60 },
        ),
      }),
    );
    const initial = dec(INITIAL_BALANCE_USD);
    let fills = 0;
    let sellFills = 0;
    fc.assert(
      fc.property(scenarios, ({ instrument, tick, orders }) => {
        const sim = newSim();
        for (const order of orders) {
          const { result } = applyAmount(sim, {
            instrument,
            tradable: true,
            tick,
            now: NOW,
            ...order,
          });
          if (result.status === 'filled' && order.side === 'sell') sellFills += 1;
          expect(equityOf(sim).lte(initial), equityOf(sim).toFixed()).toBe(true);
        }
        fills += sim.fills;
      }),
      RUNS,
    );
    // Las ventas también deben ejecutarse: el redondeo de una venta puede crear dinero.
    expect(fills).toBeGreaterThan(RUNS.numRuns);
    expect(sellFills).toBeGreaterThan(RUNS.numRuns / 2);
  });

  it('P3: cantidad = floor(amountUsd / precio) a quantityPrecision, al ask en compras y al bid en ventas', () => {
    fc.assert(
      fc.property(scenarioArb(), (scenario) => {
        const { sim, command } = setup(scenario);
        const tick = command.tick as Tick;
        const { quantityPrecision } = command.instrument;
        const units = expectedUnits(command);
        const heldBefore = heldUnits(sim, command.instrument);

        const { quantity, result } = applyAmount(sim, command);
        expect(toScaledOrThrow(quantity.toFixed(), quantityPrecision)).toBe(units);
        if (result.status !== 'filled') return;
        expect(result.price.toFixed()).toBe(
          dec(command.side === 'buy' ? tick.ask : tick.bid).toFixed(),
        );
        const change = heldUnits(sim, command.instrument) - heldBefore;
        expect(command.side === 'buy' ? change : -change).toBe(units);
      }),
      RUNS,
    );
  });

  it('P3b: con la cantidad del oráculo, el resultado es el de la tabla de validaciones (§5)', () => {
    fc.assert(
      fc.property(scenarioArb(), (scenario) => {
        const { sim, command } = setup(scenario);
        const quantity = scaled(expectedUnits(command), command.instrument.quantityPrecision);
        const expected = expectedOutcome(sim, { ...command, quantity });
        const { result } = applyAmount(sim, command);
        expect(result.status === 'filled' ? 'filled' : result.reason).toBe(expected);
      }),
      RUNS,
    );
  });

  it('P4a: un monto que no alcanza una unidad de quantityPrecision da invalid_quantity con cantidad 0', () => {
    // Monto con 4 decimales por debajo del precio de una unidad mínima.
    const scenarios = instrumentArb.chain((instrument) =>
      tickArb(instrument)
        .map((tick) => {
          // Precio de una unidad mínima al `bid` (el menor de los dos), en diezmilésimas de USD y al
          // techo: un monto por debajo no compra ni vende una unidad.
          const divisor = 10n ** BigInt(8 + instrument.quantityPrecision);
          const unitPrice4 = (toScaledOrThrow(tick.bid, 8) * 10_000n + divisor - 1n) / divisor;
          return { instrument, tick, maxBelow: unitPrice4 - 1n };
        })
        .filter(({ maxBelow }) => maxBelow >= 1n)
        .chain((base) =>
          fc.record({
            base: fc.constant(base),
            holdUsd: fc.oneof(fc.constant(0), fc.integer({ min: 10, max: 40_000 })),
            side: fc.constantFrom('buy' as const, 'sell' as const),
            amount4: fc.bigInt({ min: 1n, max: base.maxBelow }),
          }),
        ),
    );
    fc.assert(
      fc.property(scenarios, ({ base, holdUsd, side, amount4 }) => {
        const { sim, command } = setup({
          instrument: base.instrument,
          tick: base.tick,
          holdUsd,
          side,
          amountUsd: scaled(amount4, 4),
        });
        expect(expectedUnits(command)).toBe(0n);
        const balanceBefore = sim.balance.toFixed();
        const { quantity, result } = applyAmount(sim, command);
        expect(quantity.isZero()).toBe(true);
        expect(result).toEqual({ status: 'rejected', reason: 'invalid_quantity' });
        expect(sim.balance.toFixed()).toBe(balanceBefore);
      }),
      RUNS,
    );
  });

  it('P4b: bajo el mínimo de 10 USD da below_minimum (salvo vender toda la posición)', () => {
    const below = fc
      .integer({ min: 1, max: Number(minOrderCents()) - 1 })
      .map((amountCents) => scaled(amountCents, 2));
    let checked = 0;
    fc.assert(
      fc.property(scenarioArb({ amountUsd: below }), (scenario) => {
        const { sim, command } = setup(scenario);
        const units = expectedUnits(command);
        const closes = command.side === 'sell' && units === heldUnits(sim, command.instrument);
        fc.pre(units >= 1n && !closes);
        checked += 1;
        const { result } = applyAmount(sim, command);
        expect(result).toEqual({ status: 'rejected', reason: 'below_minimum' });
      }),
      RUNS,
    );
    // `fc.pre` descarta casos: sin este conteo la propiedad podría probar muy pocos.
    expect(checked).toBe(RUNS.numRuns);
  });

  it('P5: vender por más que la posición da insufficient_position, sin recortar la cantidad', () => {
    const scenarios = scenarioArb({ side: fc.constant('sell' as const) }).chain((scenario) =>
      fc.integer({ min: 1_000, max: 1_000_000 }).map((extraCents) => ({
        ...scenario,
        amountUsd: scaled(BigInt(scenario.holdUsd) * 200n + BigInt(extraCents), 2),
      })),
    );
    let checked = 0;
    fc.assert(
      fc.property(scenarios, (scenario) => {
        const { sim, command } = setup(scenario);
        const tick = command.tick as Tick;
        const { quantityPrecision } = command.instrument;
        const units = expectedUnits(command);
        const held = heldUnits(sim, command.instrument);
        // Las filas 5 y 6 van antes: la venta debe tener cantidad y llegar al mínimo.
        fc.pre(
          units > held && notionalCents('sell', units, tick, quantityPrecision) >= minOrderCents(),
        );
        checked += 1;
        const positionBefore = sim.positions.get(command.instrument.symbol);
        const balanceBefore = sim.balance.toFixed();

        const { quantity, result } = applyAmount(sim, command);
        expect(result).toEqual({ status: 'rejected', reason: 'insufficient_position' });
        expect(toScaledOrThrow(quantity.toFixed(), quantityPrecision)).toBe(units);
        expect(sim.positions.get(command.instrument.symbol)).toBe(positionBefore);
        expect(sim.balance.toFixed()).toBe(balanceBefore);
      }),
      RUNS,
    );
    expect(checked).toBe(RUNS.numRuns);
  });
});
