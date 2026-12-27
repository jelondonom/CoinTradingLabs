/** El plazo de Android para un doble toque. Nadie alcanza a leer antes lo que acaba de salir. */
const DOUBLE_TAP_MS = 300;

/**
 * Se llama cuando la página cambia bajo el dedo, por ejemplo al abrir o cerrar una ventana. El segundo clic
 * de un doble clic no cuenta: caería en lo que haya quedado en ese punto ("Confirmar", un monto rápido, la
 * barra de abajo). `detail` cuenta los clics seguidos en un mismo punto; con el dedo, un celular puede
 * dejarlo en 1, y por eso ahí decide el tiempo. El teclado no cambia.
 */
export function ignoreSecondClick(): void {
  const changedAt = performance.now();
  const onClick = (event: MouseEvent) => {
    const touch = (event as Partial<PointerEvent>).pointerType === 'touch';
    if (event.detail > 1 || (touch && event.timeStamp - changedAt < DOUBLE_TAP_MS)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    document.removeEventListener('click', onClick, { capture: true });
  };
  document.addEventListener('click', onClick, { capture: true });
}
