import { getInstrument, type Position } from '@coin/shared';
import { useId, useLayoutEffect, useRef, type RefObject } from 'react';
import { ignoreRepeatedPress } from '../../components/confirm-dialog.js';
import { Button } from '../../components/ui/button.js';
import { WarningText } from '../../components/warning-text.js';
import { t } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { focusFirst } from '../../lib/focus.js';
import { formatMoney, formatQuantity } from '../../lib/format.js';
import { ignoreSecondClick } from '../../lib/second-click.js';
import { centsDown } from '../order-ticket/order-math.js';

export type CloseConfirmProps = {
  position: Position;
  /** `bid` vivo: el precio al que se vendería. */
  bid: number | undefined;
  /** Por qué no se puede cerrar ahora (conexión, precio…); `null` si se puede. */
  blockedReason: string | null;
  /** El cierre va en camino: "Cerrar posición" muestra la carga y no acepta otro toque. */
  sending: boolean;
  /** "Cancelar", que es el botón de la fila. */
  cancelRef: RefObject<HTMLButtonElement | null>;
  onConfirm: () => void;
  className?: string;
};

/** Lo que se recibiría al vender todo al `bid`, con el centavo como el motor (D-01). */
export function closeProceeds(position: Position, bid: number | undefined): number | null {
  return bid === undefined || bid <= 0 ? null : centsDown(position.quantity * bid);
}

/**
 * Confirmación del cierre, debajo de su fila (boceto `terminal-v2`). Vende toda la cantidad al `bid` y nunca
 * la bloquea el mínimo (D-31); sí la bloquean la conexión, la sesión o el precio, con el motivo.
 *
 * El foco entra a "Cerrar posición" si se puede (Enter confirma) o queda en "Cancelar". Tampoco se pierde al
 * tocar el texto ni si el botón se desactiva: sin él, Esc no llegaría a la fila.
 */
export function CloseConfirm(props: CloseConfirmProps) {
  const { position, bid, blockedReason, sending, cancelRef, onConfirm, className } = props;
  const { symbol } = position;
  const titleId = useId();
  const reasonId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const reason = sending ? null : blockedReason;
  const blocked = reason !== null;
  const proceeds = closeProceeds(position, bid);

  // Al abrirse y al quitarse, las filas de abajo se mueven, y "Cancelar" queda donde estaba "Cerrar".
  useLayoutEffect(() => {
    ignoreSecondClick();
    return ignoreSecondClick;
  }, []);

  useLayoutEffect(() => {
    focusFirst(confirmRef.current, cancelRef.current);
    boxRef.current?.scrollIntoView({ block: 'nearest' });
  }, [cancelRef]);

  // Se cayó la conexión o el precio dejó de estar al día. Antes de pintar: después, el navegador ya le
  // quitó el foco al botón desactivado.
  useLayoutEffect(() => {
    if (blocked && document.activeElement === confirmRef.current) cancelRef.current?.focus();
  }, [blocked, cancelRef]);

  return (
    <div
      ref={boxRef}
      role="dialog"
      tabIndex={-1}
      aria-labelledby={titleId}
      className={cx(
        'flex flex-wrap items-center justify-end gap-x-3 gap-y-2 text-13 whitespace-normal',
        className,
      )}
    >
      {/* Con la letra grande, el botón baja a otra línea en vez de dejarle una columna angosta a la pregunta. */}
      <div className="grid grow basis-40 gap-0.5 lg:grow-0 lg:basis-auto">
        <p>
          <span id={titleId}>{t('positions.confirmTitle', { symbol })}</span>{' '}
          {t('positions.confirmLine', {
            quantity: formatQuantity(position.quantity, getInstrument(symbol).quantityPrecision),
          })}{' '}
          <strong className="font-semibold whitespace-nowrap">
            {proceeds === null ? '—' : formatMoney(proceeds)}
          </strong>
        </p>
        {reason && (
          <p id={reasonId} className="text-xs">
            <WarningText>{reason}</WarningText>
          </p>
        )}
      </div>
      <Button
        ref={confirmRef}
        variant="sell"
        data-testid="position-confirm"
        loading={sending}
        loadingText={t('positions.closing')}
        disabled={blocked}
        aria-describedby={blocked ? reasonId : undefined}
        onKeyDown={ignoreRepeatedPress}
        onClick={onConfirm}
        // En escritorio, el alto del boceto: `sell` mide 48 px en los dos tamaños.
        className="flex-none lg:min-h-8!"
      >
        {t('positions.confirm')}
      </Button>
    </div>
  );
}
