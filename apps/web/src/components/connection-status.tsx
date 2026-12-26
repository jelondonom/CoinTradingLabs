import { t } from '../i18n/index.js';
import { cx } from '../lib/cx.js';
import { useMarketStore, type ConnectionStatus } from '../stores/market-store.js';
import { WarningStrip } from './warning-strip.js';

const LABEL: Record<ConnectionStatus, string> = {
  connecting: t('connection.connecting'),
  live: t('connection.live'),
  reconnecting: t('connection.reconnecting'),
};

/**
 * Conexión con el mercado, en la barra superior: un punto y su texto. El punto está lleno solo con
 * conexión, para no decirlo solo con el color. En celular no cabe "Reconectando…": queda para el
 * lector de pantalla, y a la vista lo dice `ConnectionBanner`.
 */
export function ConnectionIndicator() {
  const connection = useMarketStore((state) => state.connection);
  const live = connection === 'live';
  return (
    <span
      role="status"
      data-testid="connection-status"
      data-state={connection}
      className={cx(
        'inline-flex items-center gap-1.5 text-xs whitespace-nowrap',
        live ? 'text-muted' : 'text-warn-text',
      )}
    >
      <span
        aria-hidden="true"
        className={cx('size-1.75 rounded-full', live ? 'bg-text' : 'border border-current')}
      />
      <span className={connection === 'reconnecting' ? 'max-lg:sr-only' : undefined}>
        {LABEL[connection]}
      </span>
    </span>
  );
}

/** Franja visible mientras se recupera la conexión. */
export function ConnectionBanner() {
  const reconnecting = useMarketStore((state) => state.connection === 'reconnecting');
  if (!reconnecting) return null;
  return (
    <WarningStrip role="alert" data-testid="connection-banner">
      {t('connection.banner')}
    </WarningStrip>
  );
}
