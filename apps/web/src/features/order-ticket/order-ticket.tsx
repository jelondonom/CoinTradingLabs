import { getInstrument, type OrderSide } from '@coin/shared';
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ButtonPair } from '../../components/button-pair.js';
import { TICKET_SECTION_ID } from '../../components/go-to-ticket.js';
import { Button } from '../../components/ui/button.js';
import { Field } from '../../components/ui/field.js';
import { WarningText } from '../../components/warning-text.js';
import { t } from '../../i18n/index.js';
import { api } from '../../lib/api/index.js';
import { cx } from '../../lib/cx.js';
import { dataValue } from '../../lib/data-value.js';
import { focusById, focusFirst } from '../../lib/focus.js';
import { CURRENCY, formatMoney, formatPrice, formatQuantity } from '../../lib/format.js';
import { LOGIN_ROUTE, navigate } from '../../lib/router.js';
import { checkAccountFeed } from '../../lib/ws/account-feed.js';
import { useAccountStore } from '../../stores/account-store.js';
import { useMarketStore } from '../../stores/market-store.js';
import { useSessionStore } from '../../stores/session-store.js';
import { useUiStore } from '../../stores/ui-store.js';
import { symbolStateIn } from '../symbols/symbol-state.js';
import { estimateOrder, parseAmount, sanitizeAmount } from './order-math.js';
import { createOrderSender, type OrderIntent } from './order-sender.js';
import { resultView, type ResultView } from './result-view.js';
import { saleHint } from './sale-hint.js';
import { TicketConfirm } from './ticket-confirm.js';
import { TicketResult } from './ticket-result.js';
import {
  ticketAnnouncement,
  ticketStatus,
  ticketStatusMessage,
  type TicketStatus,
} from './ticket-status.js';

const QUICK_AMOUNTS = [100, 1000, 5000] as const;
/** Un resultado exitoso se borra solo a los 6 s. Los errores quedan. */
const SUCCESS_VISIBLE_MS = 6_000;
/** Sin un precio al día, una cantidad estimada engaña: solo sale el motivo. */
const WITHOUT_ESTIMATE: readonly TicketStatus[] = ['offline', 'stale', 'unavailable'];

/** Una sola instancia: el `clientOrderId` pendiente sobrevive si el ticket se oculta (pestañas). */
const sender = createOrderSender({
  placeOrder: (order) => api.placeOrder(order),
  newId: () => crypto.randomUUID(),
});

/**
 * Ticket por monto (boceto aprobado `terminal-v2.html`). El usuario escribe un monto en USD; Comprar o
 * Vender abren la confirmación y Confirmar envía `POST /api/orders` con `amountUsd` (D-09). La cantidad,
 * el precio y el resultado los fija el servidor: aquí solo se estiman para informar.
 */
export function OrderTicket({ isDesktop }: { isDesktop: boolean }) {
  const symbol = useUiStore((state) => state.symbol);
  /** En escritorio, el ticket está oculto: con su columna o detrás de la gráfica ampliada. */
  const putAway = useUiStore((state) => isDesktop && (!state.sideOpen || state.chartExpanded));
  const tick = useMarketStore((state) => state.ticks[symbol]);
  const connected = useMarketStore((state) => state.connection === 'live');
  const symbolNow = useMarketStore((state) => symbolStateIn(state, symbol));
  const session = useSessionStore((state) => state.status);
  const balance = useAccountStore((state) => state.account?.balance);
  const position = useAccountStore((state) => state.positions.find((p) => p.symbol === symbol));

  const [amountText, setAmountText] = useState('1000');
  const [confirmSide, setConfirmSide] = useState<OrderSide | null>(null);
  const [sendingSide, setSendingSide] = useState<OrderSide | null>(null);
  const [result, setResult] = useState<{ view: ResultView; intent: OrderIntent } | null>(null);
  const reasonId = useId();
  const buyRef = useRef<HTMLButtonElement>(null);
  const sellRef = useRef<HTMLButtonElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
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
  const belowMinimum = status === 'below-minimum';

  // Otro símbolo: se cierra la confirmación y se borra el resultado de la orden anterior.
  useEffect(() => {
    setConfirmSide(null);
    setResult(null);
  }, [symbol]);

  // Quien oculta el ticket no quiso confirmar. Si la confirmación siguiera abierta, al volver ya no
  // tendría el foco, y Enter y Esc no le llegarían.
  useEffect(() => {
    if (putAway) setConfirmSide(null);
  }, [putAway]);

  useEffect(() => {
    if (result?.view.state !== 'success') return;
    const timer = setTimeout(() => {
      // Si el foco está en la X, pasa al ticket: con el mensaje se perdería (A10).
      if (resultRef.current?.contains(document.activeElement)) focusById(TICKET_SECTION_ID);
      setResult(null);
    }, SUCCESS_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [result]);

  // Al cerrar la confirmación, o al reintentar, el foco va al botón de la orden. Lo conserva mientras
  // envía: en ese rato no acepta otro toque, pero no queda desactivado.
  useEffect(() => {
    if (confirmSide !== null || returnFocus.current === null) return;
    focusFirst((returnFocus.current === 'buy' ? buyRef : sellRef).current, amountRef.current);
    returnFocus.current = null;
  }, [confirmSide, sendingSide]);

  // Si al terminar ese botón queda desactivado (se vendió todo), el foco pasa al monto. Antes de pintar:
  // después, el navegador ya se lo quitó.
  useLayoutEffect(() => {
    if (sendingSide !== null) return;
    const focused = [buyRef.current, sellRef.current].find((el) => el === document.activeElement);
    if (focused?.disabled) amountRef.current?.focus();
  }, [sendingSide]);

  function changeAmount(text: string) {
    // "Reintentar" repite la orden enviada: el monto a la vista tiene que seguir siendo el suyo.
    if (sendingSide !== null) return;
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
    if (!outcome) return;
    checkAccountFeed();
    const view = resultView(outcome);
    setResult({ view, intent });
    // Si el ticket se ocultó mientras se enviaba (la columna o la gráfica ampliada), vuelve: nadie puede
    // creer que compró si no fue así.
    if (view.state === 'error') useUiStore.setState({ sideOpen: true, chartExpanded: false });
  }

  const blockedReason = (side: OrderSide): string | null => {
    if (status !== 'ready') return ticketStatusMessage(status, symbol);
    if (side === 'sell' && !position) return t('ticket.noPosition', { symbol });
    return null;
  };

  const overBalance =
    balance !== undefined && estimate.cost !== null && estimate.cost > balance
      ? t('ticket.overBalance', { amount: formatMoney(balance) })
      : null;
  const purchaseHint = overBalance === null ? null : { text: overBalance, warning: true };

  const confirm =
    confirmSide !== null && amount !== null ? (
      <TicketConfirm
        side={confirmSide}
        symbol={symbol}
        amountUsd={amount}
        price={confirmSide === 'buy' ? tick?.ask : tick?.bid}
        hint={confirmSide === 'buy' ? purchaseHint : saleHint(position, amount, tick?.bid)}
        blockedReason={blockedReason(confirmSide)}
        layout={isDesktop ? 'inline' : 'sheet'}
        onCancel={() => setConfirmSide(null)}
        onConfirm={() => void send({ symbol, side: confirmSide, amountUsd: amount })}
      />
    ) : null;

  // En escritorio la confirmación ocupa el lugar del ticket, sin tapar la gráfica (P1).
  const replaced = confirm !== null && isDesktop;

  // Siempre en la página, también con la confirmación abierta: una región viva que aparece ya con
  // texto no se anuncia. El mínimo lo anuncia el campo del monto, si está.
  const announcer = (
    <p role="status" className="sr-only">
      {belowMinimum && !replaced ? '' : ticketAnnouncement(statusInput, symbol)}
    </p>
  );

  if (replaced) {
    return (
      <>
        {announcer}
        {confirm}
      </>
    );
  }

  /** Lo disponible o, si no se puede operar, por qué. */
  function statusLine(): ReactNode {
    if (status === 'ready' || status === 'sending') {
      if (overBalance !== null) return <WarningText>{overBalance}</WarningText>;
      return balance === undefined
        ? t('ticket.ready')
        : t('ticket.available', { amount: formatMoney(balance) });
    }
    const message = ticketStatusMessage(status, symbol);
    // El campo le pone su ícono al mínimo, y a quien no ha ingresado no le falló nada.
    if (belowMinimum || status === 'no-session') return message;
    return <WarningText>{message}</WarningText>;
  }

  const statusNode = (
    <span id={reasonId} data-testid="ticket-status" data-state={status}>
      {statusLine()}
    </span>
  );
  const quantity = WITHOUT_ESTIMATE.includes(status) ? null : estimate.quantity;
  const guest = status === 'no-session';
  const nothingToSell = balance !== undefined && !position;

  return (
    <>
      {announcer}
      <div className="grid gap-1.5 bg-surface px-3 pt-2 pb-2.5 lg:pt-2.5 lg:pb-3">
        {result && (
          <div ref={resultRef}>
            <TicketResult
              view={result.view}
              retryDisabled={sendingSide !== null}
              onRetry={() => void send(result.intent)}
              onClose={() => {
                focusById(TICKET_SECTION_ID);
                setResult(null);
              }}
            />
          </div>
        )}
        <Field
          ref={amountRef}
          label={t('ticket.amountLabel', { symbol })}
          unit={CURRENCY}
          data-testid="ticket-amount"
          inputMode="decimal"
          value={amountText}
          readOnly={sendingSide !== null}
          error={belowMinimum && statusNode}
          onChange={(event) => changeAmount(event.target.value)}
        >
          <div
            role="group"
            aria-label={t('ticket.quickAmounts')}
            className="flex flex-wrap gap-1.5"
          >
            {QUICK_AMOUNTS.map((option) => (
              <Button
                key={option}
                variant="option"
                data-testid={`ticket-quick-${option}`}
                aria-pressed={amount === option}
                onClick={() => changeAmount(String(option))}
              >
                {formatQuantity(option, 0)}
              </Button>
            ))}
          </div>
        </Field>

        <div className="flex flex-wrap items-center justify-between gap-x-2 text-xs text-muted tabular-nums">
          <span
            data-testid="ticket-estimate"
            data-value={dataValue(quantity ?? undefined)}
            className={cx('empty:hidden', guest && 'w-full')}
          >
            {quantity !== null
              ? t('ticket.estimate', {
                  quantity: formatQuantity(quantity, instrument.quantityPrecision),
                  symbol,
                })
              : belowMinimum && t('ticket.noEstimate')}
          </span>
          {!belowMinimum && statusNode}
          {guest && (
            <Button
              variant="brand"
              data-testid="ticket-login"
              onClick={() => navigate(LOGIN_ROUTE)}
            >
              {t('ticket.login')}
            </Button>
          )}
        </div>

        <ButtonPair>
          <Button
            ref={sellRef}
            variant="sell"
            data-testid="ticket-sell"
            detail={
              nothingToSell
                ? t('ticket.nothingToSell', { symbol })
                : formatPrice(tick?.bid, instrument.pricePrecision)
            }
            loading={sendingSide === 'sell'}
            loadingText={t('ticket.sendingButton')}
            disabled={sendingSide !== 'sell' && blockedReason('sell') !== null}
            aria-describedby={status === 'ready' ? undefined : reasonId}
            onClick={() => openConfirm('sell')}
          >
            {t('ticket.sell')}
          </Button>
          <Button
            ref={buyRef}
            variant="buy"
            data-testid="ticket-buy"
            detail={formatPrice(tick?.ask, instrument.pricePrecision)}
            loading={sendingSide === 'buy'}
            loadingText={t('ticket.sendingButton')}
            disabled={sendingSide !== 'buy' && blockedReason('buy') !== null}
            aria-describedby={reasonId}
            onClick={() => openConfirm('buy')}
          >
            {t('ticket.buy')}
          </Button>
        </ButtonPair>
      </div>
      {confirm}
    </>
  );
}
