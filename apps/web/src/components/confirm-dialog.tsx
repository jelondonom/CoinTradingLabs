import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { cx } from '../lib/cx.js';
import { ignoreSecondClick } from '../lib/second-click.js';
import { ButtonPair } from './button-pair.js';
import { Button } from './ui/button.js';
import { WarningText } from './warning-text.js';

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
  confirm: DialogButton & { variant: 'buy' | 'sell' };
  /** Debajo de los botones, en escritorio: "Enter confirma y Esc cancela". */
  keysHint?: string;
  /** Con borde, para ir junto a un botón (cierre en escritorio). */
  compact?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/**
 * Ventana de confirmación de una orden (boceto aprobado): la del ticket (F6) y la del cierre de una
 * posición (F7). El foco entra a "Confirmar" si se puede (Enter confirma) o a "Cancelar", y no sale
 * de la ventana al tocar su texto ni si "Confirmar" se desactiva: sin él, Esc no llegaría. Esc o
 * "Cancelar" cierran sin enviar; en la hoja también tocar fuera, y Tab no sale de ella.
 */
export function ConfirmDialog(props: ConfirmDialogProps) {
  const { layout, title, children, note, blockedReason, cancel, confirm, keysHint, compact } =
    props;
  const titleId = useId();
  const reasonId = useId();
  const confirmRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const blocked = blockedReason !== null;

  useEffect(() => {
    (confirmRef.current?.disabled ? cancelRef.current : confirmRef.current)?.focus();
  }, []);

  // Al abrirse y al cerrarse, con el doble clic o el doble toque de quien pulsó "Comprar" o "Confirmar".
  useLayoutEffect(() => {
    ignoreSecondClick();
    return ignoreSecondClick;
  }, []);

  // Se cayó la conexión o el precio dejó de estar al día. Antes de pintar: después, el navegador ya le
  // quitó el foco al botón desactivado.
  useLayoutEffect(() => {
    if (blocked && document.activeElement === confirmRef.current) cancelRef.current?.focus();
  }, [blocked]);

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
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === event.currentTarget)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  const noteLine = note && <p className="text-xs text-muted">{note}</p>;

  const panel = (
    <div
      role="dialog"
      tabIndex={-1}
      aria-modal={layout === 'sheet' ? true : undefined}
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      className={cx(
        'grid gap-2 bg-surface p-3 text-sm lg:text-13',
        compact && 'rounded-overlay border border-line',
        layout === 'sheet' && 'w-full rounded-t-overlay border-t border-control',
      )}
    >
      <h2 id={titleId} className="text-sm font-semibold">
        {title}
      </h2>
      {children}
      {/* En la hoja, los botones van de últimos, donde llega el dedo. Con `scroll-mb-4`, al recibir el foco
          se ve también el borde de la ventana del cierre, que se abre dentro de una lista. */}
      {layout === 'sheet' && noteLine}
      {blockedReason && (
        <p id={reasonId} className="text-xs">
          <WarningText>{blockedReason}</WarningText>
        </p>
      )}
      <ButtonPair>
        <Button
          ref={cancelRef}
          data-testid={cancel.testId}
          className="scroll-mb-4"
          onClick={props.onCancel}
        >
          {cancel.label}
        </Button>
        <Button
          ref={confirmRef}
          variant={confirm.variant}
          data-testid={confirm.testId}
          disabled={blocked}
          aria-describedby={blockedReason ? reasonId : undefined}
          className="scroll-mb-4"
          onKeyDown={ignoreRepeatedPress}
          onClick={props.onConfirm}
        >
          {confirm.label}
        </Button>
      </ButtonPair>
      {layout === 'inline' && noteLine}
      {keysHint && <p className="text-xs text-muted">{keysHint}</p>}
    </div>
  );

  if (layout === 'inline') return panel;
  return (
    <div className="fixed inset-0 z-40 flex items-end bg-bg/72" onClick={props.onCancel}>
      <div
        className="max-h-full w-full overflow-y-auto"
        onClick={(event) => event.stopPropagation()}
      >
        {panel}
      </div>
    </div>
  );
}

/** Filas etiqueta–valor de una confirmación. */
export function ConfirmRows({ rows }: { rows: readonly (readonly [string, string])[] }) {
  return (
    <dl>
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-3 py-0.5">
          <dt className="text-muted">{label}</dt>
          <dd className="text-right font-semibold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
