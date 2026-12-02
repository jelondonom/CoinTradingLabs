/**
 * Ayudantes de query string. Uso interno de los contratos: `index.ts` no los exporta.
 */

/** En la query string, un valor vacío o solo con espacios (`from=`, `limit=`) cuenta como no enviado. */
export const emptyAsUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;
