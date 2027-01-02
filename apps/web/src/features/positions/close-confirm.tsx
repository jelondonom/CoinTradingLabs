import { getInstrument, type InstrumentSymbol } from '@coin/shared';
import { useId, useLayoutEffect, useRef, type RefObject } from 'react';
import { ignoreRepeatedPress } from '../../components/confirm-dialog.js';
import { Button } from '../../components/ui/button.js';
import { WarningText } from '../../components/warning-text.js';
import { t } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { focusFirst } from '../../lib/focus.js';
import { formatMoney, formatQuantity } from '../../lib/format.js';
import { ignoreSecondClick } from '../../lib/second-click.js';
import { CLOSE_PARTS, type ClosePart, type PartSale } from './close-part.js';

export type CloseConfirmProps = {
  symbol: InstrumentSymbol;
  part: ClosePart;
  /** Lo que se vendería ahora, al `bid` vivo. */
  sale: PartSale;
  /** Por qué no se puede vender ahora (conexión, precio, mínimo…); `null` si se puede. */
  blockedReason: string | null;
  /** La venta va en camino: el botón muestra la carga y no acepta otro toque. */
  sending: boolean;
  /** "Cancelar", que es el botón de la fila. */
  cancelRef: RefObject<HTMLButtonElement | null>;
  onPart: (part: ClosePart) => void;
  onConfirm: () => void;
  className?: string;
};

const partName = (part: ClosePart) =>
  part === 100 ? t('positions.partAll') : t('positions.part', { part });

/**
 * Confirmación del cierre, debajo de su fila (boceto `terminal-v2`), con cuánto vender (G18). "Todo" nunca lo
 * bloquea el mínimo (D-31); una parte, sí. A las dos las bloquean la conexión, la sesión o el precio, con el
 * motivo.
 *
 * El foco entra al botón de vender si se puede (Enter confirma) o queda en "Cancelar". Tampoco se pierde al
 * tocar el texto ni si el botón se desactiva: sin él, Esc no llegaría a la fila.
 */
export function CloseConfirm(props: CloseConfirmProps) {
  const { symbol, part, sale, blockedReason, sending, cancelRef, onPart, onConfirm, className } =
    props;
  const titleId = useId();
  const reasonId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const reason = sending ? null : blockedReason;
  const blocked = reason !== null;
  const whole = part === 100;

  // Al abrirse y al quitarse, las filas de abajo se mueven, y "Cancelar" queda donde estaba "Cerrar".
  useLayoutEffect(() => {
    ignoreSecondClick();
    return ignoreSecondClick;
  }, []);

  useLayoutEffect(() => {
    focusFirst(confirmRef.current, cancelRef.current);
  }, [cancelRef]);

  // También al elegir una parte: el texto crece y, en la última fila, lo de abajo quedaría tapado.
  useLayoutEffect(() => {
    boxRef.current?.scrollIntoView({ block: 'nearest' });
  }, [part]);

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
      {/* Si no cabe en una línea, usa dos. Con la letra grande, el botón baja a otra en vez de dejarle una
          columna angosta a la pregunta. */}
      <div className="grid grow basis-40 gap-0.5 lg:basis-60 lg:justify-items-end lg:text-right">
        <p>
          <span id={titleId}>
            {whole
              ? t('positions.confirmTitle', { symbol })
              : t('positions.sellTitle', { part: partName(part), symbol })}
          </span>{' '}
          {t('positions.confirmLine', {
            quantity: formatQuantity(sale.quantity, getInstrument(symbol).quantityPrecision),
          })}{' '}
          <strong className="font-semibold whitespace-nowrap">
            {sale.proceeds === null ? '—' : formatMoney(sale.proceeds)}
          </strong>
        </p>
        {reason && (
          <p id={reasonId} className="text-xs">
            <WarningText>{reason}</WarningText>
          </p>
        )}
      </div>
      {/* En celular va en su propia línea, encima de la pregunta. En escritorio, junto al botón: así no se
          mueve cuando cambia el texto. */}
      <div
        role="group"
        aria-label={t('positions.parts')}
        className="order-first flex w-full gap-1.5 lg:order-none lg:w-auto"
      >
        {CLOSE_PARTS.map((option) => (
          <Button
            key={option}
            variant="option"
            data-testid={`position-part-${option}`}
            aria-pressed={option === part}
            onClick={() => onPart(option)}
            className="flex-1 lg:min-h-8! lg:flex-none"
          >
            {partName(option)}
          </Button>
        ))}
      </div>
      <Button
        ref={confirmRef}
        variant="sell"
        data-testid="position-confirm"
        loading={sending}
        loadingText={t(whole ? 'positions.closing' : 'ticket.sendingButton')}
        disabled={blocked}
        aria-describedby={blocked ? reasonId : undefined}
        onKeyDown={ignoreRepeatedPress}
        onClick={onConfirm}
        // En escritorio, el alto del boceto: `sell` mide 48 px en los dos tamaños. El ancho mínimo es el de
        // "Cerrar posición": al elegir una parte, nada se mueve.
        className="min-w-34 flex-none lg:min-h-8!"
      >
        {whole ? t('positions.confirm') : t('positions.sell', { part: partName(part) })}
      </Button>
    </div>
  );
}
