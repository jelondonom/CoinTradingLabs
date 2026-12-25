/**
 * Cálculo que avanza vela por vela. `next` cierra la vela y la guarda. `peek` da el mismo valor sin
 * guardar nada: sirve para la vela en curso, que cambia con cada precio. Los dos devuelven `null`
 * mientras falta historial.
 */
export type Calculator<Input, Output> = {
  next: (input: Input) => Output | null;
  peek: (input: Input) => Output | null;
};

/**
 * Arma `next` y `peek` con una sola fórmula, para que el historial y los precios en vivo no puedan
 * dar distinto. `step` debe guardar su estado solo cuando `mode` es `next`.
 */
export function createCalculator<Input, Output>(
  step: (mode: 'next' | 'peek', input: Input) => Output | null,
): Calculator<Input, Output> {
  return { next: (input) => step('next', input), peek: (input) => step('peek', input) };
}

/** Deja en `null` las velas anteriores a `bar`, contada desde 1. */
export function hideUntil<Input, Output>(
  bar: number,
  calculator: Calculator<Input, Output>,
): Calculator<Input, Output> {
  let closed = 0;
  return createCalculator((mode, input) => {
    const output = calculator[mode](input);
    const visible = closed + 1 >= bar;
    if (mode === 'next') closed += 1;
    return visible ? output : null;
  });
}
