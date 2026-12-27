import type { ComponentProps, MouseEvent } from 'react';
import type { IconName } from '../../assets/icons.js';
import { cx } from '../../lib/cx.js';
import { Icon } from './icon.js';
import { Spinner } from './spinner.js';
import { Tooltip, type TooltipSide } from './tooltip.js';

/**
 * Cada comentario empieza con el alto en px, en celular / en escritorio. El `!` del foco y del cursor
 * hace falta: `index.css` los define fuera de las capas de Tailwind, y eso le gana a una clase.
 */
const VARIANTS = {
  /** 44 / 36. La acción principal que no compra ni vende: “Entrar”. */
  brand:
    'min-h-11 border border-transparent bg-brand px-3 font-semibold text-on-brand hover:bg-brand-hover lg:min-h-9',
  /** 44 / 36. Las demás acciones: “Cancelar”. */
  normal: 'min-h-11 border border-control px-3 font-semibold text-text hover:bg-raised lg:min-h-9',
  /**
   * 44 / 36. Uno de varios valores, como los montos rápidos. El elegido lleva `aria-pressed`: la
   * línea naranja es un borde, y no una sombra, porque el alto contraste de Windows borra las sombras.
   */
  option:
    'min-h-11 border border-control px-2 text-text tabular-nums hover:bg-raised aria-pressed:border-b-3 aria-pressed:border-b-brand aria-pressed:pt-0.5 lg:min-h-9',
  /** 44 / 32. Sin borde, para barras de herramientas y enlaces: “Indicadores”. */
  plain:
    'min-h-11 border border-transparent px-2 text-muted hover:bg-raised hover:text-text focus-visible:-outline-offset-2! aria-expanded:bg-raised aria-expanded:text-text lg:min-h-8',
  /** 48 / 48, con el precio en `detail`. */
  buy: 'min-h-12 border border-transparent bg-up px-3 font-semibold text-surface hover:bg-up-hover',
  sell: 'min-h-12 border-2 border-down px-3 font-semibold text-down hover:bg-down/14',
} as const;

/** Lo comparten `Button` y `Tab`. */
export const DISABLED =
  'disabled:border disabled:border-dashed disabled:border-control disabled:bg-raised disabled:text-muted';

/**
 * Apaga un botón sin quitarle el foco, como haría `disabled`. Con `preventDefault`, uno de
 * `type="submit"` tampoco envía el formulario.
 */
export function clickUnless(
  off: boolean | undefined,
  onClick: ComponentProps<'button'>['onClick'],
) {
  return {
    'aria-disabled': off || undefined,
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      if (off) event.preventDefault();
      else onClick?.(event);
    },
  };
}

/** El contenido y el aviso de carga van uno encima del otro. */
const CELL = 'col-start-1 row-start-1';

/** Aparta desde el principio el ancho del anillo y del verbo: al cargar, el botón no se mueve. */
const LOADING_ROOM =
  'after:invisible after:col-start-1 after:row-start-1 after:pl-5 after:content-[attr(data-loading-text)]';

type ButtonProps = Omit<ComponentProps<'button'>, 'aria-disabled'> & {
  variant?: keyof typeof VARIANTS;
  /** Segunda línea, más pequeña: el precio en Comprar y Vender. */
  detail?: string;
} & (
    | { loading?: undefined; loadingText?: undefined }
    /** Mientras `loading`, muestra `loadingText` (“Enviando”) y no acepta otro toque. */
    | { loading: boolean; loadingText: string }
  );

export function Button({
  variant = 'normal',
  detail,
  loading = false,
  loadingText,
  className,
  children,
  onClick,
  ...props
}: ButtonProps) {
  return (
    <button
      type="button"
      {...props}
      {...clickUnless(loading, onClick)}
      data-loading-text={loadingText}
      className={cx(
        'inline-grid min-w-11 place-items-center rounded-control text-sm whitespace-nowrap lg:text-13',
        'aria-disabled:cursor-progress!',
        VARIANTS[variant],
        DISABLED,
        loadingText && LOADING_ROOM,
        className,
      )}
    >
      <span className={cx(CELL, loading && 'invisible')}>
        <span className="flex items-center justify-center gap-1.5">{children}</span>
        {detail && <span className="block text-xs font-normal tabular-nums">{detail}</span>}
      </span>
      {loading && (
        <span className={cx(CELL, 'flex items-center gap-1.5')}>
          <Spinner />
          {loadingText}
        </span>
      )}
    </button>
  );
}

const ICON_SIZES = {
  /** 44 / 32, en una barra. */
  bar: { icon: 20, iconClass: 'lg:size-4.5', button: 'size-11 hover:bg-raised lg:size-8' },
  /** 44 / 24, en una fila o en la leyenda. */
  row: { icon: 20, iconClass: 'lg:size-4', button: 'size-11 hover:bg-raised lg:size-6' },
  /** 52 de ancho y 48 de alto, en el carril de la derecha. La pone `Toolbar`. */
  rail: { icon: 22, iconClass: undefined, button: 'h-12 w-13' },
} as const;

type IconButtonProps = Omit<
  ComponentProps<'button'>,
  'children' | 'aria-label' | 'aria-disabled'
> & {
  icon: IconName;
  /** Qué hace: “Ajustes de SMA 20”. Es el nombre para el lector de pantalla y el del tooltip. */
  label: string;
  size?: keyof typeof ICON_SIZES;
  tooltipSide?: TooltipSide;
};

export function IconButton({
  icon,
  label,
  size = 'bar',
  tooltipSide,
  disabled,
  onClick,
  className,
  ...props
}: IconButtonProps) {
  const look = ICON_SIZES[size];
  return (
    <Tooltip text={label} side={tooltipSide}>
      <button
        type="button"
        {...props}
        aria-label={label}
        // El que borra un dibujo se apaga justo al usarlo: conserva el foco.
        {...clickUnless(disabled, onClick)}
        className={cx(
          'inline-grid flex-none place-items-center rounded-control text-muted',
          'hover:text-text focus-visible:-outline-offset-2! aria-pressed:text-text',
          'aria-disabled:cursor-not-allowed! aria-disabled:border aria-disabled:border-dashed aria-disabled:border-control aria-disabled:bg-raised aria-disabled:text-muted',
          look.button,
          className,
        )}
      >
        <Icon name={icon} size={look.icon} className={look.iconClass} />
      </button>
    </Tooltip>
  );
}
