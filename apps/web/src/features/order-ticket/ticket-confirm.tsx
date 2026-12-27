import type { InstrumentSymbol, OrderSide } from '@coin/shared';
import { getInstrument } from '@coin/shared';
import { ConfirmDialog, ConfirmRows } from '../../components/confirm-dialog.js';
import { WarningText } from '../../components/warning-text.js';
import { t } from '../../i18n/index.js';
import { formatMoney, formatPrice, formatQuantity } from '../../lib/format.js';
import { estimateQuantity } from './estimate-quantity.js';
import { centsDown, centsUp } from './order-math.js';
import type { ConfirmHint } from './sale-hint.js';

export type ConfirmProps = {
  side: OrderSide;
  symbol: InstrumentSymbol;
  amountUsd: number;
  /** Precio vivo del lado de la orden: `ask` en compras y `bid` en ventas. */
  price: number | undefined;
  /** En una venta, cuánto se tiene; en una compra, si no alcanza. */
  hint: ConfirmHint | null;
  /** Por qué no se puede confirmar ahora (conexión, precio…); `null` si se puede. */
  blockedReason: string | null;
  /** `sheet`: hoja inferior en celular. `inline`: la misma columna del ticket en escritorio. */
  layout: 'sheet' | 'inline';
  onConfirm: () => void;
  onCancel: () => void;
};

/**
 * Confirmación de una orden por monto (boceto `terminal-v2`). El precio y la estimación siguen vivos
 * mientras está abierta; si el ticket deja de estar listo, "Confirmar" se desactiva con el motivo.
 */
export function TicketConfirm(props: ConfirmProps) {
  const { side, symbol, amountUsd, price, hint, blockedReason, layout, onConfirm, onCancel } =
    props;
  const instrument = getInstrument(symbol);
  const buy = side === 'buy';
  const quantity = estimateQuantity(amountUsd, price, instrument.quantityPrecision);
  const notional =
    quantity === null || price === undefined
      ? null
      : buy
        ? centsUp(quantity * price)
        : centsDown(quantity * price);

  const rows: [string, string][] = [
    [t('ticket.confirmAmount'), formatMoney(amountUsd)],
    [
      t(buy ? 'ticket.confirmReceive' : 'ticket.confirmGive'),
      quantity === null
        ? '—'
        : `${formatQuantity(quantity, instrument.quantityPrecision)} ${symbol}`,
    ],
    [
      t(buy ? 'ticket.confirmBuyPrice' : 'ticket.confirmSellPrice'),
      formatPrice(price, instrument.pricePrecision),
    ],
    [
      t(buy ? 'ticket.confirmCost' : 'ticket.confirmProceeds'),
      notional === null ? '—' : formatMoney(notional),
    ],
  ];

  return (
    <ConfirmDialog
      layout={layout}
      title={t(buy ? 'ticket.confirmBuyTitle' : 'ticket.confirmSellTitle', { symbol })}
      note={t('ticket.confirmNote')}
      blockedReason={blockedReason}
      cancel={{ testId: 'ticket-cancel', label: t('ticket.cancel') }}
      confirm={{
        testId: 'ticket-confirm',
        label: t(buy ? 'ticket.confirmBuy' : 'ticket.confirmSell'),
        variant: side,
      }}
      keysHint={layout === 'inline' ? t('ticket.confirmKeys') : undefined}
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      <ConfirmRows rows={rows} />
      {hint && (
        <p className="text-xs tabular-nums">
          {hint.warning ? <WarningText>{hint.text}</WarningText> : hint.text}
        </p>
      )}
    </ConfirmDialog>
  );
}
