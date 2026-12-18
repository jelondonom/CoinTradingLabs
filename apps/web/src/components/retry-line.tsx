import { t } from '../i18n/index.js';

/** Aviso de que algo no cargó, con "Reintentar". Lo usan el historial y el ranking. */
export function RetryLine({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <p role="status" className="flex items-center gap-3 px-3 py-2 text-sm text-down">
      <span>{message}</span>
      <button
        type="button"
        onClick={onRetry}
        className="min-h-11 rounded-md border border-control px-3 font-semibold text-text lg:min-h-8"
      >
        {t('ticket.retry')}
      </button>
    </p>
  );
}
