import { flushSync } from 'react-dom';
import { t } from '../i18n/index.js';
import { focusById } from '../lib/focus.js';
import { ignoreSecondClick } from '../lib/second-click.js';
import { useUiStore } from '../stores/ui-store.js';
import { Button } from './ui/button.js';

/** `id` de la sección del ticket, a donde llevan "Saltar al ticket" y "Operar". */
export const TICKET_SECTION_ID = 'ticket-section';

/** Trae el ticket a la vista y le da el foco. Oculto no lo recibiría: primero se dibuja. */
function goToTicket(): void {
  flushSync(() => useUiStore.getState().showTicket());
  focusById(TICKET_SECTION_ID);
}

/**
 * "Saltar al ticket" (A1, WCAG 2.4.1): la primera parada de Tab en escritorio. Solo se ve con el
 * foco. Sin ella, el monto queda detrás de la gráfica, las posiciones y los 31 símbolos. Da el foco
 * sin tocar la dirección: un `#` en ella quedaría en el historial del navegador.
 */
export function SkipLink() {
  return (
    <a
      href={`#${TICKET_SECTION_ID}`}
      onClick={(event) => {
        event.preventDefault();
        goToTicket();
      }}
      className="sr-only rounded-md bg-text px-4 py-2 text-sm font-semibold text-surface focus:not-sr-only focus:absolute focus:top-1.5 focus:left-3 focus:z-50 focus:px-4 focus:py-2"
    >
      {t('ticket.skip')}
    </a>
  );
}

/** "Operar": sale cuando el ticket no está a la vista, y lo trae. */
export function OpenTicketButton() {
  return (
    <Button
      variant="brand"
      data-testid="ticket-open"
      onClick={() => {
        // En ese punto queda otro botón: en escritorio, un ícono del carril.
        ignoreSecondClick();
        goToTicket();
      }}
    >
      {t('tabs.trade')}
    </Button>
  );
}
