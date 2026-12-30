import { getInstrument, type InstrumentSymbol, type Position } from '@coin/shared';
import { useEffect, useRef, useState } from 'react';
import { panelTabId } from '../../components/panel-tabs.js';
import { t } from '../../i18n/index.js';
import { api } from '../../lib/api/index.js';
import { cx } from '../../lib/cx.js';
import { dataValue } from '../../lib/data-value.js';
import {
  formatMoney,
  formatPercent,
  formatPnl,
  formatPrice,
  formatQuantity,
  formatTime,
} from '../../lib/format.js';
import { focusById, focusFirst } from '../../lib/focus.js';
import { useAccountStore } from '../../stores/account-store.js';
import { useMarketStore } from '../../stores/market-store.js';
import { useSessionStore } from '../../stores/session-store.js';
import { useUiStore } from '../../stores/ui-store.js';
import { useLiveAccount } from '../account/live-account.js';
import type { ResultView } from '../order-ticket/result-view.js';
import { TicketResult } from '../order-ticket/ticket-result.js';
import { ticketStatus, ticketStatusMessage } from '../order-ticket/ticket-status.js';
import { symbolStateIn, type SymbolState } from '../symbols/symbol-state.js';
import { CloseConfirm } from './close-confirm.js';
import { closeResultView } from './close-result.js';
import { createCloseSender, type CloseIntent } from './close-sender.js';
import { valuePosition } from './valuation.js';

/** Un cierre exitoso se borra a los 6 s, como en el ticket. Los errores quedan. */
const SUCCESS_VISIBLE_MS = 6_000;

/** Una sola instancia: el `clientOrderId` pendiente sobrevive si el panel se oculta. */
const sender = createCloseSender({
  closePosition: (positionId, body) => api.closePosition(positionId, body),
  newId: () => crypto.randomUUID(),
});

/** Las más nuevas primero, como en el boceto. */
const byOpenedDesc = (a: Position, b: Position) => b.openedAt - a.openedAt;

/**
 * Las ocho columnas piden hasta 55 rem, y en una ventana de 1024 px el panel (el `@container` de
 * `positions-panel.tsx`) mide 41. Con menos de 56 se quitan dos y las del medio se juntan: si el
 * encabezado pasa a dos líneas, la confirmación del cierre ya no se ve entera.
 */
const WIDE_ONLY = '@max-4xl:hidden';
const CLOSER_CELLS = '@max-4xl:[&_:is(td,th):not(:first-child,:last-child)]:px-1.5';

type CloseState = {
  confirmId: string | null;
  sendingId: string | null;
};

type RowProps = {
  position: Position;
  isDesktop: boolean;
  close: CloseState;
  onOpen: (positionId: string) => void;
  onCancel: () => void;
  onConfirm: (intent: CloseIntent) => void;
  buttonRef: (positionId: string, element: HTMLButtonElement | null) => void;
};

/** Por qué no se puede cerrar ahora; `null` si se puede. El mínimo nunca bloquea (D-31). */
function useBlockedReason(
  symbol: InstrumentSymbol,
  symbolNow: SymbolState,
  sending: boolean,
): string | null {
  const connected = useMarketStore((state) => state.connection === 'live');
  const session = useSessionStore((state) => state.status);
  const status = ticketStatus({
    connected,
    session,
    symbol: symbolNow,
    belowMinimum: false,
    sending,
  });
  if (status === 'ready') return null;
  if (status === 'sending') return t('positions.closingStatus');
  return ticketStatusMessage(status, symbol);
}

function SymbolChip({ state }: { state: SymbolState }) {
  if (state !== 'stale' && state !== 'unavailable') return null;
  return (
    <span className="rounded-full border border-dashed border-muted px-2 py-0.5 text-xs text-muted">
      ⚠ {t(state === 'stale' ? 'symbols.stale' : 'symbols.unavailable')}
    </span>
  );
}

function PositionRow(props: RowProps) {
  const { position, isDesktop, close } = props;
  const { symbol } = position;
  const instrument = getInstrument(symbol);
  const bid = useMarketStore((state) => state.ticks[symbol]?.bid);
  const symbolNow = useMarketStore((state) => symbolStateIn(state, symbol));
  const selectSymbol = useUiStore((state) => state.selectSymbol);
  const sending = close.sendingId === position.id;
  const blockedReason = useBlockedReason(symbol, symbolNow, close.sendingId !== null);

  const valuation = valuePosition(position, bid);
  const pnl = formatPnl(valuation.pnl);
  const quantity = formatQuantity(position.quantity, instrument.quantityPrecision);
  const entry = formatPrice(position.avgEntryPrice, instrument.pricePrecision);
  const price = formatPrice(valuation.price, instrument.pricePrecision);
  const confirming = close.confirmId === position.id;

  const pnlCell = (
    <span
      data-testid={`position-pnl-${symbol}`}
      data-value={dataValue(valuation.pnl)}
      className={cx('font-bold tabular-nums whitespace-nowrap', pnl.tone)}
    >
      {pnl.arrow && <span aria-hidden="true">{pnl.arrow} </span>}
      {pnl.text}
      {valuation.pnlPct !== null && (
        <span className="font-normal"> ({formatPercent(valuation.pnlPct)})</span>
      )}
    </span>
  );

  const symbolButton = (
    <button
      type="button"
      onClick={() => selectSymbol(symbol)}
      aria-label={t('positions.showChart', { symbol })}
      className="min-h-11 min-w-11 text-left font-bold underline-offset-4 hover:underline lg:min-h-8 lg:min-w-0"
    >
      {symbol}
    </button>
  );

  const closeButton = (
    <button
      ref={(element) => props.buttonRef(position.id, element)}
      type="button"
      data-testid={`position-close-${symbol}`}
      disabled={close.sendingId !== null}
      onClick={() => props.onOpen(position.id)}
      className={cx(
        'rounded-lg border border-down font-semibold text-down disabled:opacity-60',
        isDesktop ? 'min-h-8 px-3 text-sm' : 'min-h-11 w-full',
      )}
    >
      {sending ? (
        <>
          <span aria-hidden="true">◌ </span>
          {t('positions.closing')}
        </>
      ) : (
        t(isDesktop ? 'positions.closeShort' : 'positions.close')
      )}
    </button>
  );

  const confirm = confirming ? (
    <CloseConfirm
      position={position}
      bid={bid}
      blockedReason={blockedReason}
      layout={isDesktop ? 'inline' : 'sheet'}
      onCancel={props.onCancel}
      onConfirm={() => props.onConfirm({ positionId: position.id, symbol })}
    />
  ) : null;

  if (isDesktop) {
    return (
      <>
        <tr data-testid={`position-row-${symbol}`} className="border-b border-line">
          <td className="px-3 py-1">
            <span className="flex items-center gap-2">
              {symbolButton}
              <SymbolChip state={symbolNow} />
            </span>
          </td>
          <td className="px-3 py-1 text-right tabular-nums">{quantity}</td>
          <td className="px-3 py-1 text-right tabular-nums">{entry}</td>
          <td className="px-3 py-1 text-right tabular-nums">{price}</td>
          <td className={cx('px-3 py-1 text-right tabular-nums', WIDE_ONLY)}>
            {formatMoney(valuation.value)}
          </td>
          <td className="px-3 py-1 text-right">{pnlCell}</td>
          <td className={cx('px-3 py-1 text-right text-muted tabular-nums', WIDE_ONLY)}>
            {formatTime(position.openedAt)}
          </td>
          <td className="px-3 py-1 text-right">{closeButton}</td>
        </tr>
        {confirm && (
          <tr>
            <td colSpan={8} className="px-3 py-2">
              <div className="ml-auto max-w-md">{confirm}</div>
            </td>
          </tr>
        )}
      </>
    );
  }

  return (
    <li data-testid={`position-row-${symbol}`} className="border-b border-line px-3 py-2">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2">
          {symbolButton}
          <SymbolChip state={symbolNow} />
        </span>
        {pnlCell}
      </div>
      <p className="text-xs text-muted tabular-nums">
        {t('positions.cardLine', { quantity, symbol, entry, price })}
      </p>
      <p className="mb-2 text-xs tabular-nums">
        {t('positions.value', { value: formatMoney(valuation.value) })}
      </p>
      {closeButton}
      {confirm}
    </li>
  );
}

/** "Resultado abierto", con el mismo cálculo que las filas: su suma exacta (P1). */
function OpenTotal() {
  const unrealized = useLiveAccount()?.unrealizedPnl;
  if (unrealized === undefined) return null;
  const pnl = formatPnl(unrealized);
  return (
    <p className="flex justify-between gap-3 px-3 py-2 text-sm">
      <span className="text-muted">{t('positions.totalOpen')}</span>
      <span className={cx('font-bold tabular-nums', pnl.tone)}>
        {pnl.arrow && <span aria-hidden="true">{pnl.arrow} </span>}
        {pnl.text}
      </span>
    </p>
  );
}

/**
 * Posiciones abiertas con P&L vivo y "Cerrar" (P5, boceto aprobado `ticket-posiciones-v1.html`).
 * Los datos son los del servidor (`GET /account` y el WS de cuenta); entre eventos el P&L se
 * recalcula con el `bid` solo para mostrar. El cierre va a `POST /api/positions/:id/close` y la
 * fila se va cuando llega `position.closed`.
 */
export function PositionsView({ isDesktop }: { isDesktop: boolean }) {
  const positions = useAccountStore((state) => state.positions);
  const [close, setClose] = useState<CloseState>({ confirmId: null, sendingId: null });
  const [result, setResult] = useState<{ view: ResultView; intent: CloseIntent } | null>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const resultRef = useRef<HTMLDivElement>(null);
  /** A dónde vuelve el foco al cerrar la confirmación: el botón de la fila o el resultado. */
  const returnFocus = useRef<{ kind: 'row'; positionId: string } | { kind: 'result' } | null>(null);

  const sorted = [...positions].sort(byOpenedDesc);
  // Si la posición se cerró por fuera (`position.closed` del WS), su confirmación ya no aplica.
  const confirmOpen =
    close.confirmId !== null && positions.some((position) => position.id === close.confirmId);
  const closeNow: CloseState = confirmOpen ? close : { ...close, confirmId: null };

  useEffect(() => {
    if (result?.view.state !== 'success') return;
    const timer = setTimeout(() => {
      // Si el foco sigue en el resultado, pasa a la pestaña: con el resultado se perdería (A10).
      if (resultRef.current?.contains(document.activeElement)) focusById(panelTabId('positions'));
      setResult(null);
    }, SUCCESS_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [result]);

  useEffect(() => {
    const target = returnFocus.current;
    if (closeNow.confirmId !== null || closeNow.sendingId !== null || target === null) return;
    returnFocus.current = null;
    if (target.kind === 'result') resultRef.current?.focus();
    // La fila puede haberse ido (se cerró por otro lado): entonces, al resultado.
    else focusFirst(buttons.current.get(target.positionId), resultRef.current);
  }, [closeNow.confirmId, closeNow.sendingId]);

  function open(positionId: string) {
    returnFocus.current = { kind: 'row', positionId };
    setResult(null);
    setClose({ confirmId: positionId, sendingId: null });
  }

  async function send(intent: CloseIntent) {
    // También al reintentar: "Reintentar" se quita mientras se envía.
    returnFocus.current = { kind: 'row', positionId: intent.positionId };
    setResult(null);
    setClose({ confirmId: null, sendingId: intent.positionId });
    const outcome = await sender.send(intent);
    if (outcome) {
      // Cerrada, la fila se va con `position.closed`: el foco pasa al resultado.
      if (outcome.kind === 'order' && outcome.order.status === 'filled') {
        returnFocus.current = { kind: 'result' };
      }
      const view = closeResultView(outcome);
      setResult({ view, intent });
      // Como en el ticket: una falla no puede quedar detrás de la gráfica ampliada.
      if (view.state === 'error') useUiStore.setState({ chartExpanded: false });
    }
    setClose({ confirmId: null, sendingId: null });
  }

  const rowProps = {
    isDesktop,
    close: closeNow,
    onOpen: open,
    onCancel: () => setClose({ confirmId: null, sendingId: null }),
    onConfirm: (intent: CloseIntent) => void send(intent),
    buttonRef: (positionId: string, element: HTMLButtonElement | null) => {
      if (element) buttons.current.set(positionId, element);
      else buttons.current.delete(positionId);
    },
  };

  const resultBox = result && (
    <div ref={resultRef} tabIndex={-1} className="px-3 pt-2 outline-none">
      <TicketResult
        testId="position-result"
        view={result.view}
        retryDisabled={close.sendingId !== null}
        onRetry={() => void send(result.intent)}
      />
    </div>
  );

  if (sorted.length === 0) {
    return (
      <>
        {resultBox}
        <p data-testid="positions-empty" className="p-4 text-sm text-muted">
          {t('positions.empty')}
        </p>
      </>
    );
  }

  return (
    <>
      {resultBox}
      {isDesktop ? (
        <table className={cx('w-full text-sm', CLOSER_CELLS)}>
          <thead className="sticky top-0 bg-surface text-xs text-muted">
            <tr className="border-b border-line">
              <th className="px-3 py-1.5 text-left font-normal">{t('positions.colSymbol')}</th>
              <th className="px-3 py-1.5 text-right font-normal">{t('positions.colQuantity')}</th>
              <th className="px-3 py-1.5 text-right font-normal">{t('positions.colEntry')}</th>
              <th className="px-3 py-1.5 text-right font-normal">{t('positions.colPrice')}</th>
              <th className={cx('px-3 py-1.5 text-right font-normal', WIDE_ONLY)}>
                {t('positions.colValue')}
              </th>
              <th className="px-3 py-1.5 text-right font-normal">{t('positions.colPnl')}</th>
              <th className={cx('px-3 py-1.5 text-right font-normal', WIDE_ONLY)}>
                {t('positions.colOpened')}
              </th>
              <th className="px-3 py-1.5">
                <span className="sr-only">{t('positions.colAction')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((position) => (
              <PositionRow key={position.id} position={position} {...rowProps} />
            ))}
          </tbody>
        </table>
      ) : (
        <ul>
          {sorted.map((position) => (
            <PositionRow key={position.id} position={position} {...rowProps} />
          ))}
        </ul>
      )}
      <OpenTotal />
    </>
  );
}
