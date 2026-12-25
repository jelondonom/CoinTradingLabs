import { getInstrument, type OrderSide } from '@coin/shared';
import { useEffect, useId, useRef, useState } from 'react';
import { t } from '../../i18n/index.js';
import { api } from '../../lib/api/index.js';
import { cx } from '../../lib/cx.js';
import { dataValue } from '../../lib/data-value.js';
import { focusFirst } from '../../lib/focus.js';
import { formatMoney, formatPrice, formatQuantity } from '../../lib/format.js';
import { LOGIN_ROUTE, navigate } from '../../lib/router.js';
import { useAccountStore } from '../../stores/account-store.js';
import { useMarketStore } from '../../stores/market-store.js';
import { useSessionStore } from '../../stores/session-store.js';
import { useUiStore } from '../../stores/ui-store.js';
import { symbolState } from '../symbols/symbol-state.js';
import { estimateOrder, parseAmount, sanitizeAmount } from './order-math.js';
import { createOrderSender, type OrderIntent } from './order-sender.js';
import { priceSourceNote } from './price-source.js';
import { resultView, type ResultView } from './result-view.js';
import { TicketConfirm } from './ticket-confirm.js';
import { TicketResult } from './ticket-result.js';
import { ticketAnnouncement, ticketStatus, ticketStatusMessage } from './ticket-status.js';

const QUICK_AMOUNTS = [100, 1000, 5000] as const;
/** Un resultado exitoso se borra solo a los 6 s (boceto, pantalla D). Los errores quedan. */
const SUCCESS_VISIBLE_MS = 6_000;

/** Una sola instancia: el `clientOrderId` pendiente sobrevive si el ticket se oculta (pestañas). */
const sender = createOrderSender({
  placeOrder: (order) => api.placeOrder(order),
  newId: () => crypto.randomUUID(),
});

/**
 * Ticket por monto (F6, boceto aprobado `ticket-posiciones-v1.html`). El usuario escribe un monto
 * en USD; Comprar o Vender abren la confirmación y Confirmar envía `POST /api/orders` con
 * `amountUsd` (D-09). La cantidad, el precio y el resultado los fija el servidor: aquí solo se
 * estiman para informar.
 */
export function OrderTicket({ isDesktop }: { isDesktop: boolean }) {
  const symbol = useUiStore((state) => state.symbol);
  const tick = useMarketStore((state) => state.ticks[symbol]);
  const connected = useMarketStore((state) => state.connection === 'live');
  const symbolNow = useMarketStore((market) =>
    symbolState({
      symbol,
      hasTick: market.ticks[symbol] !== undefined,
      stale: market.stale[symbol] === true,
      marketOpen: market.marketOpen[symbol] !== false,
      connected: market.connection === 'live',
      msSinceTick: market.clock - (market.receivedAt[symbol] ?? market.clock),
    }),
  );
  const session = useSessionStore((state) => state.status);
  const balance = useAccountStore((state) => state.account?.balance);
  const position = useAccountStore((state) => state.positions.find((p) => p.symbol === symbol));

  const [amountText, setAmountText] = useState('1000');
  const [confirmSide, setConfirmSide] = useState<OrderSide | null>(null);
  const [sendingSide, setSendingSide] = useState<OrderSide | null>(null);
  const [result, setResult] = useState<{ view: ResultView; intent: OrderIntent } | null>(null);
  const inputId = useId();
  const reasonId = useId();
  const sellReasonId = useId();
  const buyRef = useRef<HTMLButtonElement>(null);
  const sellRef = useRef<HTMLButtonElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const returnFocus = useRef<OrderSide | null>(null);

  const instrument = getInstrument(symbol);
  const amount = parseAmount(amountText);
  const estimate = estimateOrder(amount, tick?.ask, instrument.quantityPrecision);
  const statusInput = {
    connected,
    session,
    symbol: symbolNow,
    belowMinimum: estimate.belowMinimum,
  };
  const status = ticketStatus({ ...statusInput, sending: sendingSide !== null });
  const ready = status === 'ready';
  const positionValue = position && tick ? position.quantity * tick.bid : undefined;

  // Otro símbolo: se cierra la confirmación y se borra el resultado de la orden anterior.
  useEffect(() => {
    setConfirmSide(null);
    setResult(null);
  }, [symbol]);

  useEffect(() => {
    if (result?.view.state !== 'success') return;
    const timer = setTimeout(() => setResult(null), SUCCESS_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [result]);

  // Al cerrar la confirmación, el foco vuelve al botón que la abrió. Si se confirmó, espera a que
  // termine el envío: mientras tanto el botón está desactivado y no puede recibir el foco. Si sigue
  // desactivado (se vendió todo), el foco va al monto.
  useEffect(() => {
    if (confirmSide !== null || sendingSide !== null || returnFocus.current === null) return;
    focusFirst((returnFocus.current === 'buy' ? buyRef : sellRef).current, amountRef.current);
    returnFocus.current = null;
  }, [confirmSide, sendingSide]);

  function changeAmount(text: string) {
    setAmountText(sanitizeAmount(text));
    setResult(null);
  }

  function openConfirm(side: OrderSide) {
    returnFocus.current = side;
    setResult(null);
    setConfirmSide(side);
  }

  async function send(intent: OrderIntent) {
    // También al reintentar: "Reintentar" se quita mientras se envía.
    returnFocus.current = intent.side;
    setConfirmSide(null);
    setResult(null);
    setSendingSide(intent.side);
    const outcome = await sender.send(intent);
    setSendingSide(null);
    if (outcome) setResult({ view: resultView(outcome), intent });
  }

  const blockedReason = (side: OrderSide): string | null => {
    if (status !== 'ready') return statusText();
    if (side === 'sell' && !position) return t('ticket.noPosition', { symbol });
    return null;
  };

  function statusText(): string {
    if (status !== 'ready') return ticketStatusMessage(status, symbol);
    if (position && positionValue !== undefined) {
      return t('ticket.holding', {
        quantity: formatQuantity(position.quantity, instrument.quantityPrecision),
        symbol,
        value: formatMoney(positionValue),
      });
    }
    return balance === undefined
      ? t('ticket.ready')
      : t('ticket.available', { amount: formatMoney(balance) });
  }

  const warnings: string[] = [];
  if (ready && balance !== undefined && estimate.cost !== null && estimate.cost > balance) {
    warnings.push(t('ticket.overBalance', { amount: formatMoney(balance) }));
  }
  if (ready && amount !== null && positionValue !== undefined && amount > positionValue) {
    warnings.push(t('ticket.overPosition', { symbol, value: formatMoney(positionValue) }));
  }

  const confirm =
    confirmSide !== null && amount !== null ? (
      <TicketConfirm
        side={confirmSide}
        symbol={symbol}
        amountUsd={amount}
        price={confirmSide === 'buy' ? tick?.ask : tick?.bid}
        blockedReason={blockedReason(confirmSide)}
        layout={isDesktop ? 'inline' : 'sheet'}
        onCancel={() => setConfirmSide(null)}
        onConfirm={() => void send({ symbol, side: confirmSide, amountUsd: amount })}
      />
    ) : null;

  // Siempre en la página, también con la confirmación abierta: una región viva que aparece ya con
  // texto no se anuncia.
  const announcer = (
    <p role="status" className="sr-only">
      {ticketAnnouncement(statusInput, symbol)}
    </p>
  );

  // En escritorio la confirmación ocupa la columna del ticket, sin tapar la gráfica (P1).
  if (confirm && isDesktop) {
    return (
      <>
        {announcer}
        {confirm}
      </>
    );
  }

  const sending = sendingSide !== null;
  const sellBlocked = blockedReason('sell');
  const buyBlocked = blockedReason('buy');

  return (
    <>
      {announcer}
      <div className="flex flex-col gap-3 bg-surface p-3">
        <div>
          <label htmlFor={inputId} className="mb-1 block text-sm text-muted">
            {t('ticket.amountLabel')}
          </label>
          <div className="flex min-h-12 items-center gap-2 rounded-lg border border-text px-3">
            <span className="text-sm text-muted">{t('ticket.currency')}</span>
            <input
              ref={amountRef}
              id={inputId}
              data-testid="ticket-amount"
              inputMode="decimal"
              value={amountText}
              disabled={sending}
              onChange={(event) => changeAmount(event.target.value)}
              className="min-w-0 flex-1 bg-transparent py-2 text-lg font-bold tabular-nums outline-none"
            />
          </div>
          <p
            data-testid="ticket-estimate"
            data-value={dataValue(estimate.quantity ?? undefined)}
            className="mt-1 text-xs text-muted"
          >
            {estimate.quantity === null || estimate.cost === null
              ? t('ticket.noEstimate')
              : t('ticket.estimate', {
                  quantity: formatQuantity(estimate.quantity, instrument.quantityPrecision),
                  symbol,
                  cost: formatMoney(estimate.cost),
                })}
          </p>
        </div>

        <div role="group" aria-label={t('ticket.quickAmounts')} className="flex gap-1.5">
          {QUICK_AMOUNTS.map((option) => (
            <button
              key={option}
              type="button"
              data-testid={`ticket-quick-${option}`}
              aria-pressed={amount === option}
              disabled={sending}
              onClick={() => changeAmount(String(option))}
              className={cx(
                'min-h-11 flex-1 rounded-md border text-sm tabular-nums lg:min-h-9',
                amount === option
                  ? 'border-text bg-text font-semibold text-surface'
                  : 'border-control text-muted',
              )}
            >
              {formatMoney(option, 0)}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            ref={sellRef}
            type="button"
            data-testid="ticket-sell"
            disabled={sellBlocked !== null}
            aria-describedby={status === 'ready' && sellBlocked ? sellReasonId : reasonId}
            onClick={() => openConfirm('sell')}
            className="flex min-h-14 flex-col items-center justify-center rounded-xl border-2 border-down font-bold text-down disabled:opacity-60"
          >
            <span>
              <span aria-hidden="true">{sendingSide === 'sell' ? '◌ ' : '▼ '}</span>
              {sendingSide === 'sell' ? t('ticket.sendingButton') : t('ticket.sell')}
            </span>
            <span className="text-xs font-normal tabular-nums">
              {formatPrice(tick?.bid, instrument.pricePrecision)}
            </span>
          </button>
          <button
            ref={buyRef}
            type="button"
            data-testid="ticket-buy"
            disabled={buyBlocked !== null}
            aria-describedby={reasonId}
            onClick={() => openConfirm('buy')}
            className="flex min-h-14 flex-col items-center justify-center rounded-xl border-2 border-up bg-up font-bold text-surface disabled:opacity-60"
          >
            <span>
              <span aria-hidden="true">{sendingSide === 'buy' ? '◌ ' : '▲ '}</span>
              {sendingSide === 'buy' ? t('ticket.sendingButton') : t('ticket.buy')}
            </span>
            <span className="text-xs font-normal tabular-nums">
              {formatPrice(tick?.ask, instrument.pricePrecision)}
            </span>
          </button>
        </div>

        {result && (
          <TicketResult
            view={result.view}
            retryDisabled={sending}
            onRetry={() => void send(result.intent)}
          />
        )}

        <p
          id={reasonId}
          data-testid="ticket-status"
          data-state={status}
          className="rounded-md bg-raised px-2.5 py-2 text-xs"
        >
          <span aria-hidden="true">ⓘ </span>
          {statusText()}
          {status === 'no-session' && (
            <>
              {' '}
              <button
                type="button"
                data-testid="ticket-login"
                onClick={() => navigate(LOGIN_ROUTE)}
                className="min-h-11 min-w-11 px-1 font-semibold underline underline-offset-2 lg:min-h-0"
              >
                {t('ticket.login')}
              </button>
            </>
          )}
        </p>
        {ready && !position && (
          <p id={sellReasonId} className="text-xs text-muted">
            {t('ticket.noPosition', { symbol })}
          </p>
        )}
        {warnings.map((warning) => (
          <p key={warning} className="text-xs text-down">
            <span aria-hidden="true">⚠ </span>
            {warning}
          </p>
        ))}
        <p className="text-xs text-muted">{priceSourceNote(symbol)}</p>
        <p className="text-xs text-muted">{t('app.chartNotice')}</p>
        {confirm}
      </div>
    </>
  );
}
