/** Cada cuánto se vuelve a pedir. */
export const MINUTE_MS = 60_000;
/** Más hasta 5 s al azar, para que cientos de pantallas no pidan todas a la vez. */
export const SPREAD_MS = 5_000;

type Source = {
  /** Pide el dato. */
  load: () => void;
  /** Cuándo empezó el último pedido (ms), sea de quien sea; `null` si nunca se pidió. */
  requestedAt: () => number | null;
};

/**
 * Mantiene al día un dato que el servidor no empuja: lo pide enseguida y después una vez por minuto.
 * Si otra parte de la página ya lo pidió, cuenta el minuto desde ese pedido.
 */
export function refreshEachMinute({ load, requestedAt }: Source) {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const wait = (next: () => void, ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(next, ms + Math.random() * SPREAD_MS);
  };
  const request = () => {
    load();
    wait(requestIfDue, MINUTE_MS);
  };
  const requestIfDue = () => {
    const age = Date.now() - (requestedAt() ?? -Infinity);
    // Una edad negativa es que el reloj del equipo se atrasó: sin mirarla, esperaría horas.
    if (age >= 0 && age < MINUTE_MS) wait(requestIfDue, MINUTE_MS - age);
    else request();
  };
  requestIfDue();

  return {
    /** Pide otra vez en unos segundos, sin esperar el minuto. */
    soon: () => wait(request, 0),
    stop: () => clearTimeout(timer),
  };
}
