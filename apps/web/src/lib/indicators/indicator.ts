import type { Candle } from '@coin/shared';
import { hideUntil, type Calculator } from './calculator.js';

/** Lo que un indicador lee de cada vela. */
export type IndicatorCandle = Pick<Candle, 'high' | 'low' | 'close' | 'volume'>;

/**
 * Valores de una vela, uno por línea. `null` en una línea que todavía no empieza. Squeeze agrega uno
 * que no es una línea: si hay compresión.
 */
export type IndicatorPoint = Readonly<Record<string, number | null>>;

export type IndicatorParams = Readonly<Record<string, number>>;

/** Valor por defecto y límites de un parámetro. Con `step: 1` solo acepta enteros. */
export type ParamSpec = Readonly<{ default: number; min: number; max: number; step: number }>;

export type Indicator = Readonly<{
  /** Sobre el precio o en un panel aparte. */
  place: 'price' | 'pane';
  /** Su orden y el nombre de las líneas salen en los `data-testid`: ver `docs/qa/data-testid.md`. */
  params: Readonly<Record<string, ParamSpec>>;
  /** Líneas que calcula, en el orden de la leyenda. */
  lines: readonly string[];
  /**
   * Empieza un cálculo nuevo. Un parámetro que falta toma su valor por defecto; uno desconocido o
   * fuera de sus límites lanza `RangeError`. Con `truncated` (existen velas más viejas que no
   * llegaron) deja vacío el inicio mientras el valor dependa de dónde empezó la cuenta.
   */
  create: (
    params?: IndicatorParams,
    options?: { truncated?: boolean },
  ) => Calculator<IndicatorCandle, IndicatorPoint>;
}>;

type Definition<Param extends string, Line extends string> = {
  place: Indicator['place'];
  params: Record<Param, ParamSpec>;
  lines: readonly Line[];
  /**
   * Vela, contada desde 1, desde la que tener más historial ya no cambia lo que se ve. Solo hace
   * falta en los indicadores que arrastran todo su pasado, como la EMA.
   */
  settledBar?: (params: Record<Param, number>) => number;
  create: (
    params: Record<Param, number>,
  ) => Calculator<IndicatorCandle, Record<Line, number | null>>;
};

/**
 * Período de un indicador. Con el máximo, las 1.000 velas que da el servidor todavía alcanzan para
 * que la línea se separe de su arranque: una EMA mucho más larga que 200 no lo lograría.
 */
export function periodParam(initial: number, max = 200): ParamSpec {
  return { default: initial, min: 2, max, step: 1 };
}

/** Si `value` sirve para un parámetro: está en sus límites y, con `step: 1`, es un entero. */
export function isAllowed({ min, max, step }: ParamSpec, value: unknown): value is number {
  if (typeof value !== 'number' || !(value >= min && value <= max)) return false;
  return step !== 1 || Number.isInteger(value);
}

function readParams<Param extends string>(
  specs: Record<Param, ParamSpec>,
  given: IndicatorParams,
): Record<Param, number> {
  const unknown = Object.keys(given).find((name) => !Object.hasOwn(specs, name));
  if (unknown !== undefined) throw new RangeError(`Parámetro desconocido: ${unknown}.`);
  const params = {} as Record<Param, number>;
  for (const name of Object.keys(specs) as Param[]) {
    const { default: initial, min, max, step } = specs[name];
    const value = given[name] ?? initial;
    if (!isAllowed(specs[name], value)) {
      const kind = step === 1 ? 'un entero' : 'un número';
      throw new RangeError(`${name} debe ser ${kind} de ${min} a ${max} (vale ${value}).`);
    }
    params[name] = value;
  }
  return params;
}

/** Declara un indicador del catálogo: revisa sus parámetros antes de calcular. */
export function defineIndicator<Param extends string, Line extends string>(
  definition: Definition<Param, Line>,
): Indicator {
  return {
    place: definition.place,
    params: definition.params,
    lines: definition.lines,
    create: (given = {}, { truncated = false } = {}) => {
      const params = readParams(definition.params, given);
      const calculator = definition.create(params);
      if (!truncated || !definition.settledBar) return calculator;
      return hideUntil(definition.settledBar(params), calculator);
    },
  };
}
