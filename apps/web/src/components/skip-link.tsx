import { t } from '../i18n/index.js';
import { focusById } from '../lib/focus.js';

/** `id` de la sección del ticket, a donde lleva "Saltar al ticket". */
export const TICKET_SECTION_ID = 'ticket-section';

/**
 * "Saltar al ticket" (A1, WCAG 2.4.1): la primera parada de Tab en escritorio. Solo se ve con el
 * foco. Sin ella, el monto queda detrás de los 31 símbolos y los controles de la gráfica. Da el foco
 * sin tocar la dirección: un `#` en ella quedaría en el historial del navegador.
 */
export function SkipLink() {
  return (
    <a
      href={`#${TICKET_SECTION_ID}`}
      onClick={(event) => {
        event.preventDefault();
        focusById(TICKET_SECTION_ID);
      }}
      className="sr-only rounded-md bg-text px-4 py-2 text-sm font-semibold text-surface focus:not-sr-only focus:absolute focus:top-1.5 focus:left-3 focus:z-50 focus:px-4 focus:py-2"
    >
      {t('ticket.skip')}
    </a>
  );
}
