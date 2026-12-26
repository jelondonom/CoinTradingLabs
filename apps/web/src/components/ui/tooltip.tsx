import {
  useLayoutEffect,
  useState,
  type CSSProperties,
  type ReactNode,
  type SyntheticEvent,
} from 'react';
import { cx } from '../../lib/cx.js';

export type TooltipSide = 'bottom' | 'left' | 'right';

type TooltipProps = {
  text: string;
  /** `left` y `right` son para barras verticales: así no tapa el botón de al lado. */
  side?: TooltipSide;
  /** Un solo elemento: el que recibe el cursor y el foco. */
  children: ReactNode;
};

/** El alto que ocupa, en px. Si no cabe debajo, va encima. */
const HEIGHT = 40;

/** Pegado a `target` y creciendo hacia el centro de la pantalla: así no se corta en los bordes. */
function placeBy(target: Element, side: TooltipSide): CSSProperties {
  const { top, right, bottom, left, height } = target.getBoundingClientRect();
  const { clientWidth, clientHeight } = document.documentElement;
  if (side !== 'bottom') {
    const middle = { top: top + height / 2, translate: '0 -50%' };
    return side === 'left' ? { ...middle, right: clientWidth - left } : { ...middle, left: right };
  }
  return {
    ...(bottom + HEIGHT > clientHeight ? { bottom: clientHeight - top } : { top: bottom }),
    ...(left + right > clientWidth ? { right: clientWidth - right } : { left }),
  };
}

/**
 * Muestra el nombre de un botón de ícono al pasar el cursor o al llegar con el teclado. Esc lo quita.
 *
 * Solo repite lo que el botón ya le dice al lector de pantalla. Con el dedo no aparece: nunca debe
 * llevar algo que no esté en otra parte.
 *
 * Va con `position: fixed`: si un contenedor suyo lleva `transform`, `filter` o `backdrop-filter`, el
 * navegador mide desde ese contenedor y el nombre sale lejos del botón.
 */
export function Tooltip({ text, side = 'bottom', children }: TooltipProps) {
  /** El botón, mientras su nombre está a la vista. */
  const [target, setTarget] = useState<Element | null>(null);
  const [place, setPlace] = useState<CSSProperties>();
  const show = (event: SyntheticEvent) => setTarget(event.currentTarget.firstElementChild);
  const hide = () => setTarget(null);

  useLayoutEffect(() => {
    if (!target) return;
    const follow = () => setPlace(placeBy(target, side));
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setTarget(null);
    };
    follow();
    // Al llegar con Tab, Safari desplaza la página después de dar el foco.
    document.addEventListener('scroll', follow, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('scroll', follow, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [target, side]);

  return (
    <span
      // Sin caja propia: no cambia el orden de la barra o la fila donde está el botón.
      className="contents"
      onPointerEnter={(event) => {
        if (event.pointerType !== 'touch') show(event);
      }}
      onPointerLeave={hide}
      onPointerDown={hide}
      onFocus={(event) => {
        if (event.target.matches(':focus-visible')) show(event);
      }}
      onBlur={hide}
    >
      {children}
      {target && (
        <span
          aria-hidden="true"
          style={place}
          // La separación es relleno, no margen: el cursor puede pasar al texto sin que se cierre.
          className={cx('fixed z-50 animate-tooltip', side === 'bottom' ? 'py-1.5' : 'px-1.5')}
        >
          <span className="block rounded-control border border-control bg-raised px-2 py-0.5 text-xs whitespace-nowrap text-text">
            {text}
          </span>
        </span>
      )}
    </span>
  );
}
