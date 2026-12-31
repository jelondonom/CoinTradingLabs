/** El plazo de Android para un doble toque. Nadie alcanza a leer antes lo que acaba de salir. */
const DOUBLE_TAP_MS = 300;

/**
 * Se llama cuando la página cambia bajo el dedo, por ejemplo al abrir o cerrar una ventana. El segundo clic
 * de un doble clic no cuenta: caería en lo que haya quedado en ese punto ("Confirmar", un monto rápido, la
 * barra de abajo). `detail` cuenta los clics seguidos en un mismo punto; con el dedo, un celular puede
 * dejarlo en 1, y por eso ahí decide el tiempo. El teclado (`detail` 0) no cambia.
 */
export function ignoreSecondClick(): void {
  const changedAt = performance.now();
  /** Cómo empezó el clic. En Safari, el clic de un dedo dice que es de un ratón; este dato no se equivoca. */
  let press: PointerEvent | null = null;
  const onPointerDown = (event: PointerEvent) => {
    press = event;
  };
  const onClick = (event: MouseEvent) => {
    const { pointerType, timeStamp } = press ?? (event as PointerEvent);
    const byHand = pointerType === 'touch' || pointerType === 'pen';
    const secondTap = byHand && timeStamp - changedAt < DOUBLE_TAP_MS;
    if (event.detail > 1 || (event.detail === 1 && secondTap)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    document.removeEventListener('pointerdown', onPointerDown, { capture: true });
    document.removeEventListener('click', onClick, { capture: true });
  };
  document.addEventListener('pointerdown', onPointerDown, { capture: true });
  document.addEventListener('click', onClick, { capture: true });
}
