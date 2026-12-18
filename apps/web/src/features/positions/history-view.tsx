import { useEffect, useMemo, useRef } from 'react';
import { panelTabId } from '../../components/panel-tabs.js';
import { RetryLine } from '../../components/retry-line.js';
import { t } from '../../i18n/index.js';
import { errorMessage } from '../../lib/api/error-message.js';
import { api } from '../../lib/api/index.js';
import { cx } from '../../lib/cx.js';
import { focusById } from '../../lib/focus.js';
import { useAccountStore } from '../../stores/account-store.js';
import { useHistoryStore, type FetchOrdersPage } from '../../stores/history-store.js';
import { useSessionStore } from '../../stores/session-store.js';
import { historyRowView, mergeOrders, type HistoryRowView } from './history.js';

const fetchPage: FetchOrdersPage = (cursor) => api.listOrders({ cursor });

function rowAttributes(id: string, view: HistoryRowView) {
  return {
    'data-testid': 'history-row',
    'data-order-id': id,
    'data-state': view.state,
    'data-error-code': view.code,
  };
}

function StatusCell({ view }: { view: HistoryRowView }) {
  return (
    <>
      <span className={cx('font-semibold', view.state === 'rejected' && 'text-down')}>
        {view.status}
      </span>
      {view.reason && <span className="block text-xs text-muted">{view.reason}</span>}
    </>
  );
}

/**
 * Historial de órdenes (P5, boceto G): `GET /api/orders` al abrirlo, de la más nueva a la más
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

  // "Reintentar" se quita al pulsarlo: el foco pasa a la pestaña.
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
  const failureText = failure ? (errorMessage(failure) ?? t('errors.unknown')) : '';

  if (orders.length === 0) {
    if (authenticated && status === 'loading') {
      return <p className="p-4 text-sm text-muted">{t('history.loading')}</p>;
    }
    if (authenticated && status === 'error') {
      return <RetryLine message={`${t('history.error')} ${failureText}`} onRetry={retry} />;
    }
    return <p className="p-4 text-sm text-muted">{t('history.empty')}</p>;
  }

  const rows = orders.map((order) => ({ id: order.id, view: historyRowView(order, now) }));

  return (
    <>
      {status === 'error' && (
        <RetryLine message={`${t('history.error')} ${failureText}`} onRetry={retry} />
      )}
      {isDesktop ? (
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-surface text-xs text-muted">
            <tr className="border-b border-line">
              <th className="px-3 py-1.5 text-left font-normal">{t('history.colTime')}</th>
              <th className="px-3 py-1.5 text-left font-normal">{t('history.colSymbol')}</th>
              <th className="px-3 py-1.5 text-left font-normal">{t('history.colSide')}</th>
              <th className="px-3 py-1.5 text-right font-normal">{t('history.colRequested')}</th>
              <th className="px-3 py-1.5 text-right font-normal">{t('history.colQuantity')}</th>
              <th className="px-3 py-1.5 text-right font-normal">{t('history.colPrice')}</th>
              <th className="px-3 py-1.5 text-left font-normal">{t('history.colStatus')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ id, view }) => (
              <tr key={id} {...rowAttributes(id, view)} className="border-b border-line">
                <td className="px-3 py-1.5 text-muted tabular-nums">{view.time}</td>
                <td className="px-3 py-1.5 font-semibold">{view.symbol}</td>
                <td className={cx('px-3 py-1.5', view.buy ? 'text-up' : 'text-down')}>
                  <span aria-hidden="true">{view.buy ? '▲ ' : '▼ '}</span>
                  {view.side}
                </td>
                <td className="px-3 py-1.5 text-right tabular-nums">{view.requested}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{view.quantity}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{view.price}</td>
                <td className="px-3 py-1.5">
                  <StatusCell view={view} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <ul>
          {rows.map(({ id, view }) => (
            <li
              key={id}
              {...rowAttributes(id, view)}
              className="flex items-start justify-between gap-3 border-b border-line px-3 py-2 text-sm"
            >
              <span>
                <span className={cx('font-semibold', view.buy ? 'text-up' : 'text-down')}>
                  <span aria-hidden="true">{view.buy ? '▲ ' : '▼ '}</span>
                  {view.side}
                </span>{' '}
                <span className="font-semibold">{view.symbol}</span>
                <span className="block text-xs text-muted tabular-nums">{view.summary}</span>
              </span>
              <span className="text-right">
                <StatusCell view={view} />
              </span>
            </li>
          ))}
        </ul>
      )}
      {nextCursor !== null && (
        <div className="p-3 text-center">
          {moreStatus === 'error' && (
            <p className="mb-2 text-sm text-down">{`${t('history.error')} ${failureText}`}</p>
          )}
          <button
            ref={moreRef}
            type="button"
            // `aria-disabled` y no `disabled`: un botón desactivado pierde el foco. `loadMore` ya
            // ignora un segundo pedido mientras hay uno en camino.
            aria-disabled={moreStatus === 'loading'}
            onClick={() => void showMore()}
            className="min-h-11 rounded-md border border-control px-4 text-sm font-semibold aria-disabled:cursor-not-allowed aria-disabled:opacity-60 lg:min-h-8"
          >
            {t(moreStatus === 'loading' ? 'history.loadingMore' : 'history.more')}
          </button>
        </div>
      )}
    </>
  );
}
