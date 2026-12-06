import { WS_ACCOUNT_PATH } from '@coin/shared';
import { useAccountStore } from '../../stores/account-store.js';
import { useSessionStore } from '../../stores/session-store.js';
import { createAccountSocket } from './account-socket.js';

/**
 * Abre el WS de cuenta y lo mantiene mientras haya sesión. Devuelve la función que lo cierra. Un
 * 4401 cierra la sesión del cliente: `App` lleva a `/ingreso` con el aviso y vacía el store.
 */
export function startAccountFeed(): () => void {
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  const socket = createAccountSocket({
    url: `${protocol}://${window.location.host}${WS_ACCOUNT_PATH}`,
    onMessage: (message) => useAccountStore.getState().applyMessage(message),
    onState: (state) => useAccountStore.getState().setConnection(state),
    onUnauthorized: () => useSessionStore.getState().expire(),
  });
  return () => {
    socket.close();
    useAccountStore.getState().setConnection('idle');
  };
}
