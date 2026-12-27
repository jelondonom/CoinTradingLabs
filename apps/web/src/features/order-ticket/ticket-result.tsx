import { Button, IconButton } from '../../components/ui/button.js';
import { Icon } from '../../components/ui/icon.js';
import { t } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import type { ResultView } from './result-view.js';

/**
 * `ticket-result`, encima del monto (boceto `terminal-v2`), y `position-result` tras un cierre:
 * `data-state` y `data-error-code` con el código crudo (D-22). Si no se sabe si la orden llegó,
 * "Reintentar" la reenvía con el mismo `clientOrderId`.
 */
export function TicketResult({
  view,
  onRetry,
  retryDisabled,
  onClose,
  testId = 'ticket-result',
}: {
  view: ResultView;
  onRetry: () => void;
  retryDisabled: boolean;
  /** Con él, el mensaje lleva una X para quitarlo. */
  onClose?: () => void;
  /** `ticket-result` en el ticket y `position-result` tras un cierre. */
  testId?: string;
}) {
  const failed = view.state === 'error';
  return (
    <div
      role="status"
      data-testid={testId}
      data-state={view.state}
      data-error-code={view.code}
      className="flex items-start gap-2 rounded-control bg-raised pl-2.5 text-xs"
    >
      <div className="grid flex-1 justify-items-start gap-0.5 py-1.5">
        <p className={cx('flex gap-1.5 font-semibold', failed && 'text-warn-text')}>
          <Icon name={failed ? 'warning' : 'check'} size={16} />
          {view.title}
        </p>
        <p className="tabular-nums">{view.detail}</p>
        {view.retry && (
          <Button onClick={onRetry} disabled={retryDisabled} className="mt-1">
            {t('ticket.retry')}
          </Button>
        )}
      </div>
      {onClose && <IconButton icon="close" label={t('ticket.closeResult')} onClick={onClose} />}
    </div>
  );
}
