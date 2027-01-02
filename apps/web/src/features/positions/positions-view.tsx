import { getInstrument, type Position } from '@coin/shared';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { ignoreRepeatedPress } from '../../components/confirm-dialog.js';
import { panelTabId } from '../../components/panel-tabs.js';
import { DISABLED } from '../../components/ui/button.js';
import { Notice } from '../../components/ui/notice.js';
import { t } from '../../i18n/index.js';
import { api } from '../../lib/api/index.js';
import { cx } from '../../lib/cx.js';
import { dataValue } from '../../lib/data-value.js';
import { focusById } from '../../lib/focus.js';
import {
  formatMoney,
  formatPercent,
  formatPnl,
  formatPrice,
  formatQuantity,
  formatTime,
} from '../../lib/format.js';
import { checkAccountFeed } from '../../lib/ws/account-feed.js';
import { useAccountStore } from '../../stores/account-store.js';
import { useMarketStore } from '../../stores/market-store.js';
import { useSessionStore } from '../../stores/session-store.js';
import { useUiStore } from '../../stores/ui-store.js';
import type { ResultView } from '../order-ticket/result-view.js';
import { TicketResult } from '../order-ticket/ticket-result.js';
import { ticketStatus, ticketStatusMessage } from '../order-ticket/ticket-status.js';
import { SymbolNotice } from '../symbols/symbol-notice.js';
import { STATE_NOTICE, symbolStateIn } from '../symbols/symbol-state.js';
import { CloseConfirm } from './close-confirm.js';
import { partSale, type ClosePart } from './close-part.js';
import { closeResultView } from './close-result.js';
import { createCloseSender, type CloseIntent } from './close-sender.js';
import { OpenTotal } from './open-total.js';
import { PanelTable, WIDE_ONLY } from './panel-table.js';
import { valuePosition } from './valuation.js';

/** Un cierre exitoso se borra a los 6 s, como en el ticket. Los errores quedan. */
const SUCCESS_VISIBLE_MS = 6_000;

/** Una sola instancia: el `clientOrderId` pendiente sobrevive si el panel se oculta. */
const sender = createCloseSender({
  closePosition: (positionId, body) => api.closePosition(positionId, body),
  placeOrder: (order) => api.placeOrder(order),
  newId: () => crypto.randomUUID(),
});

/** Las más nuevas primero, como en el boceto. */
const byOpenedDesc = (a: Position, b: Position) => b.openedAt - a.openedAt;

/** La posición que se vende, toda o una parte: primero pide confirmar y luego se envía. Una a la vez. */
type CloseState = { positionId: string | null; part: ClosePart; sending: CloseIntent | null };

/** Al abrir está marcado "Todo": cerrar son dos toques (G18). */
const NOT_CLOSING: CloseState = { positionId: null, part: 100, sending: null };

type RowProps = {
  position: Position;
  isDesktop: boolean;
  close: CloseState;
  onOpen: (positionId: string) => void;
  onPart: (part: ClosePart) => void;
  onCancel: () => void;
  onConfirm: (intent: CloseIntent) => void;
};

/** Una posición: en escritorio, una fila de la tabla; en celular, tres líneas. */
function PositionRow(props: RowProps) {
  const { position, isDesktop, close, onOpen, onPart, onCancel, onConfirm } = props;
  const { symbol } = position;
  const instrument = getInstrument(symbol);
  const bid = useMarketStore((state) => state.ticks[symbol]?.bid);
  const symbolNow = useMarketStore((state) => symbolStateIn(state, symbol));
  const connected = useMarketStore((state) => state.connection === 'live');
  const session = useSessionStore((state) => state.status);
  const selectSymbol = useUiStore((state) => state.selectSymbol);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const confirming = close.positionId === position.id;

  // Mientras se envía, lo que se confirmó: si ya llegó, la posición es más pequeña.
  const sale = (confirming && close.sending?.sale) || partSale(position, close.part, bid);
  const valuation = valuePosition(position, bid);
  const pnl = formatPnl(valuation.pnl);
  const notice = STATE_NOTICE[symbolNow];
  const quantity = formatQuantity(position.quantity, instrument.quantityPrecision);
  const entry = formatPrice(position.avgEntryPrice, instrument.pricePrecision);
  const price = formatPrice(valuation.price, instrument.pricePrecision);
  const value = formatMoney(valuation.value);

  /** El % del resultado o, si no llegan precios, el aviso: como en la cabecera y en Seguimiento. */
  function pnlDetail(show: (percent: string) => string): ReactNode {
    if (notice) return <SymbolNotice notice={notice} />;
    if (valuation.pnlPct === null) return null;
    return (
      <span className={cx('whitespace-nowrap', pnl.tone)}>
        {show(formatPercent(valuation.pnlPct))}
      </span>
    );
  }

  const status = ticketStatus({
    connected,
    session,
    symbol: symbolNow,
    belowMinimum: sale.belowMinimum,
    sending: false,
  });

  function cancel() {
    if (close.sending) return;
    buttonRef.current?.focus();
    onCancel();
  }

  function confirmSale() {
    const target = { positionId: position.id, symbol };
    const { part } = close;
    if (part === 100) onConfirm({ ...target, part, sale });
    // Sin precio no hay monto, y el botón ya está bloqueado.
    else if (sale.amountUsd !== null) onConfirm({ ...target, part, sale, held: position.quantity });
  }

  // Con el foco en la fila, Esc cancela. `tabIndex`: en Safari, un botón no recibe el foco con el ratón, y sin
  // él se iría de la fila.
  const rowProps = {
    tabIndex: confirming ? -1 : undefined,
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key === 'Escape' && confirming) cancel();
    },
  };

  const pnlAmount = (
    <span
      data-testid={`position-pnl-${symbol}`}
      data-value={dataValue(valuation.pnl)}
      className={cx('font-semibold whitespace-nowrap', pnl.tone)}
    >
      {pnl.arrow && <span aria-hidden="true">{pnl.arrow} </span>}
      {pnl.text}
    </span>
  );

  // Al confirmar es "Cancelar", el mismo botón: así no pierde el foco. Mide como un ícono de fila (24 px en
  // escritorio y 44 en celular), un tamaño que `Button` no tiene. El ancho mínimo es el de "Cancelar": las
  // columnas no se mueven.
  const rowButton = (
    <button
      ref={buttonRef}
      type="button"
      data-testid={confirming ? 'position-cancel' : `position-close-${symbol}`}
      disabled={close.sending !== null}
      onKeyDown={ignoreRepeatedPress}
      onClick={() => (confirming ? cancel() : onOpen(position.id))}
      className={cx(
        'min-h-11 rounded-control border border-control px-2 text-xs font-semibold hover:bg-raised lg:min-h-6 lg:min-w-17',
        DISABLED,
        !isDesktop && 'col-start-3 row-span-3 row-start-1',
      )}
    >
      {t(confirming ? 'ticket.cancel' : 'positions.close')}
    </button>
  );

  const confirm = confirming && (
    <CloseConfirm
      symbol={symbol}
      part={close.part}
      sale={sale}
      blockedReason={status === 'ready' ? null : ticketStatusMessage(status, symbol)}
      sending={close.sending !== null}
      cancelRef={buttonRef}
      onPart={onPart}
      onConfirm={confirmSale}
      className={isDesktop ? 'min-h-11 py-1' : 'col-span-3 pt-2'}
    />
  );

  if (isDesktop) {
    return (
      <>
        <tr data-testid={`position-row-${symbol}`} {...rowProps}>
          <td className="text-left">
            <button
              type="button"
              onClick={() => selectSymbol(symbol)}
              aria-label={t('positions.showChart', { symbol })}
              className="min-h-7 font-semibold underline-offset-4 hover:underline"
            >
              {symbol}
            </button>
          </td>
          <td>{quantity}</td>
          <td>{entry}</td>
          <td>{price}</td>
          <td className={WIDE_ONLY}>{value}</td>
          {/* Si la tabla no cabe, esta celda pasa a dos líneas. */}
          <td className="whitespace-normal">
            {pnlAmount} {pnlDetail((percent) => `(${percent})`)}
          </td>
          <td className={cx('text-muted', WIDE_ONLY)}>{formatTime(position.openedAt)}</td>
          <td>{rowButton}</td>
        </tr>
        {confirm && (
          <tr {...rowProps} className="bg-raised">
            <td colSpan={8}>{confirm}</td>
          </tr>
        )}
      </>
    );
  }

  return (
    <li
      data-testid={`position-row-${symbol}`}
      {...rowProps}
      className="grid grid-cols-[minmax(0,1fr)_auto_4.75rem] items-center gap-x-2 border-b border-line px-3 py-1.75 text-xs tabular-nums"
    >
      {/* Encima de las tres líneas y sin nada adentro: así se toca toda la fila y el lector de pantalla lee
          también las cifras. */}
      <button
        type="button"
        onClick={() => selectSymbol(symbol)}
        aria-label={t('positions.showChart', { symbol })}
        className="relative col-span-2 col-start-1 row-span-3 row-start-1 -my-1.75 -ml-3 self-stretch focus-visible:-outline-offset-2!"
      />
      <span className="col-start-1 row-start-1 flex flex-wrap gap-x-1 text-sm">
        <span className="font-semibold">{symbol}</span>
        <span className="text-muted">{quantity}</span>
      </span>
      <span className="col-start-2 row-start-1 justify-self-end text-sm">{pnlAmount}</span>
      <span className="col-start-1 row-start-2 text-muted">{t('positions.value', { value })}</span>
      <span className="col-start-2 row-start-2 justify-self-end">
        {pnlDetail((percent) => percent)}
      </span>
      <span className="col-span-2 col-start-1 row-start-3 text-muted">
        {t('positions.fromTo', { entry, price })}
      </span>
      {rowButton}
      {confirm}
    </li>
  );
}

/**
 * Posiciones abiertas con P&L vivo y "Cerrar" (P5, boceto aprobado `terminal-v2.html`). Los datos son los del
 * servidor (`GET /account` y el WS de cuenta); entre eventos el P&L se recalcula con el `bid` solo para
 * mostrar. El cierre se confirma debajo de su fila, va a `POST /api/positions/:id/close` y la fila se va
 * cuando llega `position.closed`. Una parte (G18) es una venta por monto, `POST /api/orders`, y la fila sigue.
 */
export function PositionsView({ isDesktop, visible }: { isDesktop: boolean; visible: boolean }) {
  const positions = useAccountStore((state) => state.positions);
  const [close, setClose] = useState(NOT_CLOSING);
  const [result, setResult] = useState<{ view: ResultView; intent: CloseIntent } | null>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  // Quien cambia de pestaña, pliega el panel o amplía la gráfica no quiso confirmar. Un cierre ya enviado
  // sigue su camino.
  useEffect(() => {
    if (!visible) setClose((now) => (now.sending ? now : NOT_CLOSING));
  }, [visible]);

  useEffect(() => {
    if (result?.view.state !== 'success') return;
    const timer = setTimeout(() => {
      // Si el foco sigue en el resultado, pasa a la pestaña: con el resultado se perdería (A10).
      if (resultRef.current?.contains(document.activeElement)) focusById(panelTabId('positions'));
      setResult(null);
    }, SUCCESS_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [result]);

  async function send(intent: CloseIntent) {
    setResult(null);
    setClose({ positionId: intent.positionId, part: intent.part, sending: intent });
    const outcome = await sender.send(intent);
    checkAccountFeed();
    const view = outcome && closeResultView(outcome, intent.part);
    const active = document.activeElement;
    // Mientras se enviaba, la persona pudo pasar al ticket: ahí el foco no se toca.
    const stayed =
      active === null || active === document.body || viewRef.current?.contains(active) === true;
    // Ya dibujado, el resultado puede recibir el foco: si salió bien, la fila se va con `position.closed`.
    flushSync(() => {
      setClose(NOT_CLOSING);
      setResult(view && { view, intent });
      // Como en el ticket: una falla no puede quedar detrás de la gráfica ampliada ni en el panel plegado.
      if (view?.state === 'error') {
        useUiStore.setState({ chartExpanded: false, panelOpen: true, panelTab: 'positions' });
      }
    });
    if (stayed) resultRef.current?.focus();
  }

  const rows = [...positions].sort(byOpenedDesc).map((position) => (
    <PositionRow
      key={position.id}
      position={position}
      isDesktop={isDesktop}
      close={close}
      onOpen={(positionId) => {
        setResult(null);
        setClose({ ...NOT_CLOSING, positionId });
      }}
      onPart={(part) => setClose((now) => (now.sending ? now : { ...now, part }))}
      onCancel={() => setClose(NOT_CLOSING)}
      onConfirm={(intent) => void send(intent)}
    />
  ));

  function list(): ReactNode {
    if (rows.length === 0) {
      return (
        <Notice variant="empty" data-testid="positions-empty">
          {t('positions.empty')}
        </Notice>
      );
    }
    if (!isDesktop) {
      return (
        <>
          <OpenTotal className="justify-between border-b border-line px-3 py-1.5" />
          <ul>{rows}</ul>
        </>
      );
    }
    return (
      <PanelTable
        columns={[
          { title: 'positions.colSymbol', className: 'text-left' },
          { title: 'positions.colQuantity' },
          { title: 'positions.colEntry' },
          { title: 'positions.colPrice' },
          { title: 'positions.colValue', className: WIDE_ONLY },
          { title: 'positions.colPnl' },
          { title: 'positions.colOpened', className: WIDE_ONLY },
          { title: 'positions.colAction', untitled: true },
        ]}
      >
        {rows}
      </PanelTable>
    );
  }

  return (
    <div ref={viewRef}>
      {result && (
        <div ref={resultRef} tabIndex={-1} className="px-3 py-2 outline-none">
          <TicketResult
            testId="position-result"
            view={result.view}
            retryDisabled={close.sending !== null}
            onRetry={() => void send(result.intent)}
          />
        </div>
      )}
      {list()}
    </div>
  );
}
