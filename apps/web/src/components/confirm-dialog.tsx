import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { cx } from '../lib/cx.js';

/**
 * Enter sostenido en el botón que abre la confirmación caería en "Confirmar": una orden sin
 * confirmar. En "Confirmar" solo cuenta una pulsación nueva.
 */
export function ignoreRepeatedPress(
  event: Pick<KeyboardEvent, 'key' | 'repeat' | 'preventDefault'>,
): void {
  if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
}

type DialogButton = { testId: string; label: string };

export type ConfirmDialogProps = {
  /** `sheet`: hoja inferior modal en celular. `inline`: dentro de la página, en escritorio. */
  layout: 'sheet' | 'inline';
  title: string;
  /** Los datos de la orden. */
  children: ReactNode;
  note?: string;
  /** Por qué no se puede confirmar ahora (conexión, precio…); `null` si se puede. */
  blockedReason: string | null;
  cancel: DialogButton;
  confirm: DialogButton & { icon: string; className: string };
  /** Debajo de los botones, en escritorio: "Enter confirma · Esc cancela". */
  keysHint?: string;
  /** Más chica, para ir junto a un botón (cierre en escritorio). */
  compact?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/**
 * Ventana de confirmación de una orden (boceto aprobado): la del ticket (F6) y la del cierre de una
 * posición (F7). El foco entra a "Confirmar" si se puede (Enter confirma) o a "Cancelar". Esc o
 * "Cancelar" cierran sin enviar; en la hoja también tocar fuera, y Tab no sale de ella.
 */
export function ConfirmDialog(props: ConfirmDialogProps) {
  const { layout, title, children, note, blockedReason, cancel, confirm, keysHint, compact } =
    props;
  const titleId = useId();
  const reasonId = useId();
  const confirmRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    (confirmRef.current?.disabled ? cancelRef.current : confirmRef.current)?.focus();
  }, []);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      props.onCancel();
      return;
    }
    if (event.key === 'Tab' && layout === 'sheet') {
      const buttons = [cancelRef.current, confirmRef.current].filter(
        (button): button is HTMLButtonElement => button !== null && !button.disabled,
      );
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  const panel = (
    <div
      role="dialog"
      aria-modal={layout === 'sheet' ? true : undefined}
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      className={cx(
        'flex flex-col bg-surface',
        compact ? 'gap-2 rounded-lg border border-line p-3' : 'gap-3 p-4',
        layout === 'sheet' && 'w-full rounded-t-2xl border-t border-line pb-6',
      )}
    >
      <h2 id={titleId} className={cx('font-bold', compact ? 'text-sm' : 'text-base')}>
        {title}
      </h2>
      {children}
      {note && <p className="text-xs text-muted">{note}</p>}
      {blockedReason && (
        <p id={reasonId} className="rounded-md bg-raised px-2.5 py-2 text-xs">
          <span aria-hidden="true">ⓘ </span>
          {blockedReason}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          ref={cancelRef}
          type="button"
          data-testid={cancel.testId}
          onClick={props.onCancel}
          className={cx(
            'rounded-xl border border-control font-semibold',
            compact ? 'min-h-10 text-sm' : 'min-h-12 lg:min-h-11',
          )}
        >
          {cancel.label}
        </button>
        <button
          ref={confirmRef}
          type="button"
          data-testid={confirm.testId}
          disabled={blockedReason !== null}
          aria-describedby={blockedReason ? reasonId : undefined}
          onKeyDown={ignoreRepeatedPress}
          onClick={props.onConfirm}
          className={cx(
            'rounded-xl border-2 font-bold disabled:opacity-60',
            compact ? 'min-h-10 text-sm' : 'min-h-12 lg:min-h-11',
            confirm.className,
          )}
        >
          <span aria-hidden="true">{confirm.icon} </span>
          {confirm.label}
        </button>
      </div>
      {keysHint && <p className="text-center text-xs text-muted">{keysHint}</p>}
    </div>
  );

  if (layout === 'inline') return panel;
  return (
    <div className="fixed inset-0 z-40 flex items-end bg-black/60" onClick={props.onCancel}>
      <div className="w-full" onClick={(event) => event.stopPropagation()}>
        {panel}
      </div>
    </div>
  );
}

/** Filas etiqueta–valor de una confirmación. */
export function ConfirmRows({ rows }: { rows: readonly (readonly [string, string])[] }) {
  return (
    <dl className="text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-3 border-b border-line py-2">
          <dt className="text-muted">{label}</dt>
          <dd className="text-right font-semibold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
