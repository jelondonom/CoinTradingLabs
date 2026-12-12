import { getInstrument, MIN_ORDER_USD, type Position } from '@coin/shared';
import { ConfirmDialog, ConfirmRows } from '../../components/confirm-dialog.js';
import { t } from '../../i18n/index.js';
import { formatMoney, formatPnlText, formatPrice, formatQuantity } from '../../lib/format.js';
import { centsDown, centsNearest } from '../order-ticket/order-math.js';
import { costBasis } from './valuation.js';

export type CloseConfirmProps = {
  position: Position;
  /** `bid` vivo: el precio al que se vendería. */
  bid: number | undefined;
  /** Por qué no se puede cerrar ahora (conexión, precio…); `null` si se puede. */
  blockedReason: string | null;
  /** `sheet`: hoja inferior en celular. `inline`: pequeña junto a "Cerrar", en escritorio (P3). */
  layout: 'sheet' | 'inline';
  onConfirm: () => void;
  onCancel: () => void;
};

/** Lo que se recibiría y el resultado de vender todo al `bid`, como el motor (D-01). */
export function closeEstimate(position: Position, bid: number | undefined) {
  if (bid === undefined || bid <= 0) return null;
  const proceeds = centsDown(position.quantity * bid);
  return { proceeds, pnl: centsNearest(proceeds - costBasis(position)) };
}

/**
 * Confirmación del cierre (boceto F y escritorio). Vende toda la cantidad al `bid` y nunca la
 * bloquea el mínimo (D-31); sí la bloquean la conexión, la sesión o el precio, con el motivo.
 */
export function CloseConfirm(props: CloseConfirmProps) {
  const { position, bid, blockedReason, layout } = props;
  const { symbol } = position;
  const instrument = getInstrument(symbol);
  const quantity = formatQuantity(position.quantity, instrument.quantityPrecision);
  const estimate = closeEstimate(position, bid);
  const proceeds = estimate ? formatMoney(estimate.proceeds) : '—';
  const pnl = estimate ? formatPnlText(estimate.pnl) : '—';
  const compact = layout === 'inline';

  return (
    <ConfirmDialog
      layout={layout}
      compact={compact}
      title={t(compact ? 'positions.confirmTitleShort' : 'positions.confirmTitle', { symbol })}
      note={compact ? undefined : t('positions.confirmNote', { min: formatMoney(MIN_ORDER_USD) })}
      blockedReason={blockedReason}
      cancel={{ testId: 'position-cancel', label: t('ticket.cancel') }}
      confirm={{
        testId: 'position-confirm',
        label: t('positions.confirm'),
        icon: '▼',
        className: 'border-down bg-down text-surface',
      }}
      onConfirm={props.onConfirm}
      onCancel={props.onCancel}
    >
      {compact ? (
        <p className="text-xs tabular-nums">
          {t('positions.confirmLine', { quantity, symbol, proceeds, pnl })}
        </p>
      ) : (
        <ConfirmRows
          rows={[
            [t('positions.confirmGive'), t('positions.confirmAll', { quantity, symbol })],
            [t('ticket.confirmSellPrice'), formatPrice(bid, instrument.pricePrecision)],
            [t('ticket.confirmProceeds'), proceeds],
            [t('positions.confirmPnl'), pnl],
          ]}
        />
      )}
    </ConfirmDialog>
  );
}
