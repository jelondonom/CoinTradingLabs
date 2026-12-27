import { t } from '../i18n/index.js';
import { Button } from './ui/button.js';
import { Notice } from './ui/notice.js';

type RetryLineProps = {
  message: string;
  onRetry: () => void;
  /** Ya se está pidiendo otra vez: lo dice el botón. */
  retrying?: boolean;
};

/** Aviso de que algo no cargó, con "Reintentar": la gráfica, el historial y el ranking. */
export function RetryLine({ message, onRetry, retrying = false }: RetryLineProps) {
  return (
    <Notice
      variant="error"
      action={
        <Button loading={retrying} loadingText={t('errors.retrying')} onClick={onRetry}>
          {t('ticket.retry')}
        </Button>
      }
    >
      {message}
    </Notice>
  );
}
