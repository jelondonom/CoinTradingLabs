import {
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { cx } from '../../lib/cx.js';
import { DESKTOP_QUERY, useMediaQuery } from '../../lib/use-media-query.js';
import { clickUnless } from './button.js';
import { Modal, type ModalProps } from './modal.js';

/** Lo que separa al menú de su botón y del borde de la ventana, en px. */
const GAP = 6;

/** Del lado de `button` donde hay más espacio, y creciendo hacia el centro de la pantalla. */
function placeBy(button: Element): CSSProperties {
  const { top, right, bottom, left } = button.getBoundingClientRect();
  const { clientWidth, clientHeight } = document.documentElement;
  const below = clientHeight - bottom;
  return {
    ...(top > below ? { bottom: clientHeight - top + GAP } : { top: bottom + GAP }),
    ...(left + right > clientWidth ? { right: clientWidth - right } : { left }),
    maxHeight: Math.max(top, below) - 2 * GAP,
  };
}

/** El buscador y las opciones, en orden. */
const stopsIn = (content: Element) => [...content.querySelectorAll<HTMLElement>('input, button')];

/** ↓ y ↑ pasan por todos, y dan la vuelta en los extremos. */
function moveWithArrows(event: KeyboardEvent) {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  // Sin esto, la flecha también desplaza la lista.
  event.preventDefault();
  const stops = stopsIn(event.currentTarget);
  const next = stops.indexOf(event.target as HTMLElement) + (event.key === 'ArrowDown' ? 1 : -1);
  stops.at(next % stops.length)?.focus();
}

type MenuProps = Omit<ModalProps, 'initialFocus' | 'style' | 'title'> & {
  /** Qué se elige: “Indicadores”. Es su nombre y, en celular, su título. */
  label: string;
  /** El botón que lo abre, con `aria-expanded`. En escritorio, el menú sale pegado a él. */
  anchor: RefObject<HTMLElement | null>;
  /** Un `Field` para buscar. Sigue a la vista mientras las opciones se desplazan. */
  search?: ReactNode;
};

/**
 * Lista de `MenuOption`, pegada al botón que la abre. En celular es una hoja que sube desde abajo.
 * Como `Dialog`, está abierta mientras está en la página: `{open && <Menu …>}`.
 */
export function Menu({ label, anchor, search, className, children, ...props }: MenuProps) {
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const [place, setPlace] = useState<CSSProperties>();
  const firstStop = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    if (!isDesktop) return;
    const follow = () => {
      if (anchor.current) setPlace(placeBy(anchor.current));
    };
    follow();
    document.addEventListener('scroll', follow, true);
    window.addEventListener('resize', follow);
    return () => {
      document.removeEventListener('scroll', follow, true);
      window.removeEventListener('resize', follow);
    };
  }, [anchor, isDesktop]);

  return (
    <Modal
      {...props}
      variant="menu"
      title={label}
      initialFocus={firstStop}
      style={isDesktop ? place : undefined}
      // Con buscador, el alto de la hoja no cambia: si no, el campo se movería al escribir.
      className={cx(search ? 'max-lg:h-[85%]' : null, className)}
    >
      <div
        ref={(content) => {
          firstStop.current = (content && stopsIn(content)[0]) ?? null;
        }}
        onKeyDown={moveWithArrows}
        className="flex min-h-0 flex-1 flex-col gap-1.5 p-2"
      >
        {search}
        <div className="min-h-11 flex-1 overflow-y-auto scrollbar-thin lg:min-h-8">{children}</div>
      </div>
    </Modal>
  );
}

type MenuOptionProps = Omit<ComponentProps<'button'>, 'aria-disabled'> & {
  /** Al lado del nombre: “Media móvil simple”. */
  description?: string;
  /** A la derecha: “En la gráfica” o, si está deshabilitada, por qué. */
  detail?: string;
};

/** Una opción de `Menu`: 44 px de alto en celular y 32 en escritorio. La elegida lleva `aria-pressed`. */
export function MenuOption({
  description,
  detail,
  disabled,
  onClick,
  className,
  children,
  ...props
}: MenuOptionProps) {
  return (
    <button
      type="button"
      {...props}
      {...clickUnless(disabled, onClick)}
      className={cx(
        'relative flex min-h-11 w-full items-center gap-2 px-2.5 py-1 text-left lg:min-h-8',
        'hover:bg-raised focus-visible:-outline-offset-2! aria-pressed:bg-raised',
        // Un borde, y no un fondo: el alto contraste de Windows borra los fondos.
        'aria-pressed:after:absolute aria-pressed:after:inset-y-0 aria-pressed:after:left-0 aria-pressed:after:border-l-3 aria-pressed:after:border-brand',
        // Sin la caja de rayas de los botones: varias seguidas se verían más que las elegidas.
        'aria-disabled:cursor-not-allowed! aria-disabled:bg-transparent aria-disabled:text-muted',
        className,
      )}
    >
      <span className="flex min-w-0 flex-1 flex-wrap gap-x-2">
        <span className="font-semibold">{children}</span>
        {description && <span className="text-muted">{description}</span>}
      </span>
      {detail && <span className="flex-none text-xs text-muted">{detail}</span>}
    </button>
  );
}
