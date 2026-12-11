import type { InstrumentSymbol, OrderSide } from '@coin/shared';
import { getInstrument } from '@coin/shared';
import { useEffect, useId, useRef, type KeyboardEvent } from 'react';
import { t } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { formatMoney, formatPrice, formatQuantity } from '../../lib/format.js';
import { estimateQuantity } from './estimate-quantity.js';
import { centsDown, centsUp } from './order-math.js';

/**
 * Enter sostenido en "Comprar" abre la confirmación y su repetición caería en "Confirmar": una
 * orden sin confirmar. En "Confirmar" solo cuenta una pulsación nueva.
 */
export function ignoreRepeatedPress(
  event: Pick<KeyboardEvent, 'key' | 'repeat' | 'preventDefault'>,
): void {
  if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
}

export type ConfirmProps = {
  side: OrderSide;
  symbol: InstrumentSymbol;
  amountUsd: number;
  /** Precio vivo del lado de la orden: `ask` en compras y `bid` en ventas. */
  price: number | undefined;
  /** Por qué no se puede confirmar ahora (conexión, precio…); `null` si se puede. */
  blockedReason: string | null;
  /** `sheet`: hoja inferior en celular. `inline`: la misma columna del ticket en escritorio. */
  layout: 'sheet' | 'inline';
  onConfirm: () => void;
  onCancel: () => void;
};

/**
 * Confirmación de una orden por monto (boceto aprobado, pantallas C y escritorio). El precio y la
 * estimación siguen vivos mientras está abierta; si el ticket deja de estar listo, "Confirmar" se
 * desactiva con el motivo. Esc o "Cancelar" (y tocar fuera de la hoja) cierran sin enviar.
 */
export function TicketConfirm(props: ConfirmProps) {
  const { side, symbol, amountUsd, price, blockedReason, layout, onConfirm, onCancel } = props;
  const titleId = useId();
  const reasonId = useId();
  const confirmRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const instrument = getInstrument(symbol);
  const buy = side === 'buy';
  const quantity = estimateQuantity(amountUsd, price, instrument.quantityPrecision);
  const notional =
    quantity === null || price === undefined
      ? null
      : buy
        ? centsUp(quantity * price)
        : centsDown(quantity * price);

  // El foco entra a la confirmación: a "Confirmar" si se puede (Enter confirma), si no a "Cancelar".
  useEffect(() => {
    (confirmRef.current?.disabled ? cancelRef.current : confirmRef.current)?.focus();
  }, []);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onCancel();
      return;
    }
    // En la hoja (modal) el foco no sale: Tab va y vuelve entre "Cancelar" y "Confirmar".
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

  const rows: [string, string][] = [
    [t('ticket.confirmSymbol'), `${symbol} · ${instrument.name}`],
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

  const panel = (
    <div
      role="dialog"
      aria-modal={layout === 'sheet' ? true : undefined}
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      className={cx(
        'flex flex-col gap-3 bg-surface p-4',
        layout === 'sheet' && 'w-full rounded-t-2xl border-t border-line pb-6',
      )}
    >
      <h2 id={titleId} className="text-base font-bold">
        {t(buy ? 'ticket.confirmBuyTitle' : 'ticket.confirmSellTitle')}
      </h2>
      <dl className="text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3 border-b border-line py-2">
            <dt className="text-muted">{label}</dt>
            <dd className="text-right font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted">{t('ticket.confirmNote')}</p>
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
          data-testid="ticket-cancel"
          onClick={onCancel}
          className="min-h-12 rounded-xl border border-line font-semibold lg:min-h-11"
        >
          {t('ticket.cancel')}
        </button>
        <button
          ref={confirmRef}
          type="button"
          data-testid="ticket-confirm"
          disabled={blockedReason !== null}
          aria-describedby={blockedReason ? reasonId : undefined}
          onKeyDown={ignoreRepeatedPress}
          onClick={onConfirm}
          className={cx(
            'min-h-12 rounded-xl border-2 font-bold disabled:opacity-60 lg:min-h-11',
            buy ? 'border-up bg-up text-surface' : 'border-down bg-down text-surface',
          )}
        >
          <span aria-hidden="true">{buy ? '▲ ' : '▼ '}</span>
          {t(buy ? 'ticket.confirmBuy' : 'ticket.confirmSell')}
        </button>
      </div>
      {layout === 'inline' && (
        <p className="text-center text-xs text-muted">{t('ticket.confirmKeys')}</p>
      )}
    </div>
  );

  if (layout === 'inline') return panel;
  return (
    <div className="fixed inset-0 z-40 flex items-end bg-black/60" onClick={onCancel}>
      <div className="w-full" onClick={(event) => event.stopPropagation()}>
        {panel}
      </div>
    </div>
  );
}
