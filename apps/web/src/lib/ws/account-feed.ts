import { WS_ACCOUNT_PATH } from '@coin/shared';
import { useAccountStore } from '../../stores/account-store.js';
import { useSessionStore } from '../../stores/session-store.js';
import { createAccountSocket, type AccountSocket } from './account-socket.js';

let current: AccountSocket | undefined;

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
  current = socket;
  return () => {
    socket.close();
    if (current === socket) current = undefined;
    useAccountStore.getState().setConnection('idle');
  };
}

/**
 * Cierra el WS de cuenta antes de pedir el logout: si no, el 4401 que el servidor manda al revocar
 * el token llegaría antes del 204 y se leería como "tu sesión terminó".
 */
export function stopAccountFeed(): void {
  current?.close();
  current = undefined;
}
