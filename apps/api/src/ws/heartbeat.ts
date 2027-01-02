/** Cada cuánto se le pregunta a un cliente si sigue ahí (Gerente, 2027-01-01). */
export const WS_PING_EVERY_MS = 30_000;

/** Lo que se usa de un WebSocket de `ws`. */
export type PingableSocket = {
  on(event: 'pong', listener: () => void): unknown;
  ping(): void;
  /** Corta la conexión en el acto y suelta lo que tenía por enviar. */
  terminate(): void;
};

/**
 * Corta la conexión de quien perdió la red. Sin esto, el servidor solo se entera cuando el sistema se
 * cansa de reintentar, y mientras tanto guarda en memoria todo lo que no pudo enviar.
 *
 * Cada `everyMs` manda un `ping` del protocolo, que todo navegador contesta solo, sin que la web haga
 * nada. Si al `ping` siguiente no llegó la respuesta, corta: tarda entre una y dos veces `everyMs`.
 *
 * Devuelve cómo detenerlo.
 */
export function cutIfSilent(
  socket: PingableSocket,
  everyMs: number = WS_PING_EVERY_MS,
): () => void {
  let answered = true;
  socket.on('pong', () => {
    answered = true;
  });
  const timer = setInterval(() => {
    if (!answered) {
      clearInterval(timer);
      socket.terminate();
      return;
    }
    answered = false;
    socket.ping();
  }, everyMs);
  timer.unref();
  return () => clearInterval(timer);
}
