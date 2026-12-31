import { useEffect, useMemo, useRef } from 'react';
import { panelTabId } from '../../components/panel-tabs.js';
import { RetryLine } from '../../components/retry-line.js';
import { Button } from '../../components/ui/button.js';
import { Icon } from '../../components/ui/icon.js';
import { Notice } from '../../components/ui/notice.js';
import { WarningText } from '../../components/warning-text.js';
import { t } from '../../i18n/index.js';
import { errorMessage } from '../../lib/api/error-message.js';
import { api } from '../../lib/api/index.js';
import { focusById } from '../../lib/focus.js';
import { useAccountStore } from '../../stores/account-store.js';
import { useHistoryStore, type FetchOrdersPage } from '../../stores/history-store.js';
import { useSessionStore } from '../../stores/session-store.js';
import { historyRowView, mergeOrders, type HistoryRowView } from './history.js';
import { PanelTable, WIDE_ONLY } from './panel-table.js';

const fetchPage: FetchOrdersPage = (cursor) => api.listOrders({ cursor });

function rowAttributes(id: string, view: HistoryRowView) {
  return {
    'data-testid': 'history-row',
    'data-order-id': id,
    'data-state': view.state,
    'data-error-code': view.code,
  };
}

/** "▲ Compra" o "▼ Venta". */
function Side({ view }: { view: HistoryRowView }) {
  return (
    <span className={view.buy ? 'text-up' : 'text-down'}>
      <span aria-hidden="true">{view.buy ? '▲ ' : '▼ '}</span>
      {view.side}
    </span>
  );
}

/** La marca de una venta que cerró una posición. */
function CloseMark() {
  return (
    <span className="rounded-control border border-control px-1.25 text-xs font-normal text-muted">
      {t('history.close')}
    </span>
  );
}

function Status({ view }: { view: HistoryRowView }) {
  if (view.state !== 'rejected') return view.status;
  return (
    <span className="inline-flex items-center gap-1 text-warn-text">
      <Icon name="warning" size={14} />
      {view.status}
    </span>
  );
}

/** Una orden en escritorio. */
function TableRow({ id, view }: { id: string; view: HistoryRowView }) {
  return (
    <tr {...rowAttributes(id, view)}>
      <td className="text-left text-muted">{view.time}</td>
      <td className="text-left font-semibold">{view.symbol}</td>
      <td className="text-left">
        <Side view={view} /> {view.close && <CloseMark />}
      </td>
      <td className={WIDE_ONLY}>{view.requested}</td>
      <td>{view.quantity}</td>
      <td>{view.price}</td>
      <td className="text-left">
        <Status view={view} />
        {view.reason && (
          <span className="block pb-1 text-xs whitespace-normal text-muted">{view.reason}</span>
        )}
      </td>
    </tr>
  );
}

/** Una orden en celular: dos líneas, y una más si se rechazó. */
function ListRow({ id, view }: { id: string; view: HistoryRowView }) {
  return (
    <li
      {...rowAttributes(id, view)}
      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 border-b border-line px-3 py-1.75 text-xs text-muted tabular-nums"
    >
      <span className="flex flex-wrap items-center gap-x-1.5 text-sm font-semibold text-text">
        <Side view={view} /> {view.symbol} {view.close && <CloseMark />}
      </span>
      <span className="justify-self-end text-sm text-text">
        <Status view={view} />
      </span>
      <span>{view.summary}</span>
      <span className="justify-self-end">{view.time}</span>
      {view.reason && <span className="col-span-2">{view.reason}</span>}
    </li>
  );
}

/**
 * Historial de órdenes (P5, boceto `terminal-v2`): `GET /api/orders` al abrirlo, de la más nueva a la más
 * antigua, con "Ver más" (`nextCursor`, D-26). Las órdenes nuevas llegan por el WS de cuenta.
 * `history-row` lleva `data-order-id` (`Order.id`), `data-state` y, si se rechazó, el motivo crudo
 * en `data-error-code`.
 */
export function HistoryView({ isDesktop, visible }: { isDesktop: boolean; visible: boolean }) {
  const authenticated = useSessionStore((state) => state.status === 'authenticated');
  const liveOrders = useAccountStore((state) => state.orders);
  const stored = useHistoryStore((state) => state.orders);
  const status = useHistoryStore((state) => state.status);
  const moreStatus = useHistoryStore((state) => state.moreStatus);
  const nextCursor = useHistoryStore((state) => state.nextCursor);
  const failure = useHistoryStore((state) => state.failure);
  const loadFirst = useHistoryStore((state) => state.loadFirst);
  const loadMore = useHistoryStore((state) => state.loadMore);

  // La primera página se pide al abrir la pestaña, no antes: cada pedido cuenta para el servidor.
  useEffect(() => {
    if (visible && authenticated) void loadFirst(fetchPage);
  }, [visible, authenticated, loadFirst]);

  // Si esta vez carga, "Reintentar" se quita: el foco pasa a la pestaña.
  const retry = () => {
    focusById(panelTabId('history'));
    void loadFirst(fetchPage);
  };

  // Con la última página se quita "Ver más": si el foco seguía ahí, pasa a la pestaña.
  const moreRef = useRef<HTMLButtonElement>(null);
  const showMore = async () => {
    await loadMore(fetchPage);
    const active = document.activeElement;
    const onButton = active === null || active === document.body || active === moreRef.current;
    if (onButton && useHistoryStore.getState().nextCursor === null) {
      focusById(panelTabId('history'));
    }
  };

  const orders = useMemo(() => mergeOrders(stored, liveOrders), [stored, liveOrders]);
  const now = Date.now();
  const failureText =
    failure && `${t('history.error')} ${errorMessage(failure) ?? t('errors.unknown')}`;

  // Con una falla, `loading` es el reintento: lo dice el mismo botón.
  const firstPageFailure = failureText && status !== 'ready' && (
    <RetryLine message={failureText} onRetry={retry} retrying={status === 'loading'} />
  );

  if (orders.length === 0) {
    if (firstPageFailure) return firstPageFailure;
    return status === 'loading' ? (
      <Notice variant="loading">{t('history.loading')}</Notice>
    ) : (
      <Notice variant="empty">{t('history.empty')}</Notice>
    );
  }

  const Row = isDesktop ? TableRow : ListRow;
  const rows = orders.map((order) => (
    <Row key={order.id} id={order.id} view={historyRowView(order, now)} />
  ));

  return (
    <>
      {firstPageFailure}
      {isDesktop ? (
        <PanelTable
          columns={[
            { title: 'history.colTime', className: 'text-left' },
            { title: 'history.colSymbol', className: 'text-left' },
            { title: 'history.colSide', className: 'text-left' },
            { title: 'history.colRequested', className: WIDE_ONLY },
            { title: 'history.colQuantity' },
            { title: 'history.colPrice' },
            { title: 'history.colStatus', className: 'text-left' },
          ]}
        >
          {rows}
        </PanelTable>
      ) : (
        <ul>{rows}</ul>
      )}
      {nextCursor !== null && (
        <div className="grid justify-items-center gap-2 p-3 text-sm lg:text-13">
          {moreStatus === 'error' && <WarningText>{failureText}</WarningText>}
          <Button
            ref={moreRef}
            loading={moreStatus === 'loading'}
            loadingText={t('history.loadingMore')}
            onClick={() => void showMore()}
          >
            {t('history.more')}
          </Button>
        </div>
      )}
    </>
  );
}
