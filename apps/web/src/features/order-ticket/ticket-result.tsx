import { t } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import type { ResultView } from './result-view.js';

const ICON = { success: '✓', error: '✕', unsure: '?' } as const;

/**
 * `ticket-result`, bajo los botones (boceto, pantalla D), y `position-result` tras un cierre:
 * `data-state` y `data-error-code` con el código crudo (D-22). Si no se sabe si la orden llegó,
 * "Reintentar" la reenvía con el mismo `clientOrderId`.
 */
export function TicketResult({
  view,
  onRetry,
  retryDisabled,
  testId = 'ticket-result',
}: {
  view: ResultView;
  onRetry: () => void;
  retryDisabled: boolean;
  /** `ticket-result` en el ticket y `position-result` tras un cierre. */
  testId?: string;
}) {
  const icon = view.retry ? ICON.unsure : ICON[view.state];
  return (
    <div
      role="status"
      data-testid={testId}
      data-state={view.state}
      data-error-code={view.code}
      className={cx(
        'rounded-md border px-3 py-2 text-sm',
        view.state === 'success' ? 'border-up' : 'border-down',
      )}
    >
      <p className={cx('font-bold', view.state === 'success' ? 'text-up' : 'text-down')}>
        <span aria-hidden="true">{icon} </span>
        {view.title}
      </p>
      <p className="mt-0.5 text-xs tabular-nums">{view.detail}</p>
      {view.retry && (
        <button
          type="button"
          onClick={onRetry}
          disabled={retryDisabled}
          className="mt-2 min-h-11 rounded-md border border-control px-3 text-sm font-semibold disabled:opacity-60 lg:min-h-9"
        >
          {t('ticket.retry')}
        </button>
      )}
    </div>
  );
}
