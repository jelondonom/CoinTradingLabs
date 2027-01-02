import { useId, useLayoutEffect, useRef, type ComponentProps, type RefObject } from 'react';
import { t } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { ignoreSecondClick } from '../../lib/second-click.js';
import { useMediaQuery } from '../../lib/use-media-query.js';
import { IconButton } from './button.js';

/** Solo cambian en escritorio: en celular los dos son una hoja que sube desde abajo. */
const VARIANTS = {
  /** Al centro, con lo demás oscurecido. */
  dialog: { box: 'lg:m-auto lg:w-96', header: 'lg:min-h-11' },
  /** Pegado a un botón, que ya dice qué es: el título sobra. */
  menu: { box: 'lg:inset-auto lg:m-0 lg:w-80 lg:backdrop:bg-transparent', header: 'lg:hidden' },
} as const;

export type ModalProps = Omit<
  ComponentProps<'dialog'>,
  | 'aria-labelledby'
  | 'onCancel'
  | 'onClick'
  | 'onClose'
  | 'onKeyDown'
  | 'onPointerDown'
  | 'open'
  | 'ref'
  | 'title'
> & {
  title: string;
  /** Esc, la X o un toque afuera. Quien la puso en la página la quita: así se cierra. */
  onClose: () => void;
  /**
   * El botón o el campo que recibe el foco al abrir; si falta, la ventana misma. Donde se usa el dedo
   * es siempre la ventana: un campo sacaría el teclado y, en Safari, un botón saldría con su anillo.
   */
  initialFocus?: RefObject<HTMLElement | null>;
};

/** Base de `Dialog` y `Menu`: mientras está abierta, lo demás de la página no se puede usar. */
export function Modal({
  variant,
  title,
  onClose,
  initialFocus,
  className,
  children,
  ...props
}: ModalProps & { variant: keyof typeof VARIANTS }) {
  const look = VARIANTS[variant];
  const titleId = useId();
  const isTouch = useMediaQuery('(pointer: coarse)');
  const dialogRef = useRef<HTMLDialogElement>(null);
  /** Para no cerrarse cuando alguien selecciona un texto y suelta afuera. */
  const pressedOutside = useRef(false);

  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    const show = () => {
      if (dialog.open) return;
      dialog.showModal();
      ((!isTouch && initialFocus?.current) || dialog).focus();
    };
    show();
    ignoreSecondClick();
    // Al segundo Esc seguido, el navegador la cierra aunque la pantalla no la haya quitado: quedaría
    // invisible, y su botón no la volvería a abrir.
    dialog.addEventListener('close', show);
    return () => {
      dialog.removeEventListener('close', show);
      // El navegador devuelve el foco al botón que la abrió.
      dialog.close();
      ignoreSecondClick();
    };
  }, [initialFocus, isTouch]);

  return (
    <dialog
      {...props}
      ref={dialogRef}
      tabIndex={-1}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // Nada de lo que pasa adentro le llega a la fila o a la barra donde está montada.
      onPointerDown={(event) => {
        event.stopPropagation();
        pressedOutside.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        event.stopPropagation();
        if (pressedOutside.current && event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        // Con Enter hundido en el botón que la abrió, el foco ya está adentro: pulsaría algo de aquí.
        if (event.repeat && event.key === 'Enter') event.preventDefault();
      }}
      className={cx(
        'mt-auto max-h-[85%] w-full max-w-none flex-col rounded-t-overlay border-t border-control bg-surface text-text outline-none! open:flex',
        // Se desplaza lo de adentro. Ella misma, solo en una pantalla tan baja que no quepan sus botones.
        'overflow-x-hidden overflow-y-auto scrollbar-thin',
        'backdrop:bg-bg/72 max-lg:motion-safe:animate-sheet lg:rounded-overlay lg:border',
        // Hereda del lugar donde se monta. La leyenda de la gráfica, por ejemplo, deja pasar los clics.
        'pointer-events-auto text-sm font-normal whitespace-normal lg:text-13',
        look.box,
        className,
      )}
    >
      <header
        className={cx(
          'flex min-h-13 flex-none items-center gap-3 border-b border-line py-0.5 pr-2 pl-3',
          look.header,
        )}
      >
        <h2 id={titleId} className="flex-1 text-sm font-semibold">
          {title}
        </h2>
        <IconButton icon="close" label={t('dialog.close')} onClick={onClose} />
      </header>
      {children}
    </dialog>
  );
}
