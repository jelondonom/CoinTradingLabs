/** Lo mínimo de un control para darle el foco. Permite probar sin navegador. */
type Focusable = { readonly disabled?: boolean; focus: () => void };

/**
 * Da el foco al primer control que exista y no esté desactivado: un botón desactivado no lo recibe
 * y el foco se perdería en la página. Devuelve `true` si alguno lo recibió.
 */
export function focusFirst(...candidates: readonly (Focusable | null | undefined)[]): boolean {
  const target = candidates.find((candidate) => candidate && !candidate.disabled);
  target?.focus();
  return target !== undefined;
}

/**
 * Da el foco al elemento con ese `id`. Se usa antes de quitar de la página el botón que se acaba de
 * pulsar ("Reintentar", "Ver en vivo"): si no, el siguiente Tab empieza desde arriba.
 */
export function focusById(id: string): void {
  document.getElementById(id)?.focus();
}
