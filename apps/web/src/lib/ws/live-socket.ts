export type SocketState = 'connecting' | 'open' | 'reconnecting';

/** Lo mínimo que se usa de un WebSocket; permite sustituirlo en los tests. */
export type SocketLike = {
  readyState: number;
  send: (data: string) => void;
  close: () => void;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code?: number }) => void) | null;
};

export type LiveSocketOptions = {
  url: string;
  onState: (state: SocketState) => void;
  onOpen?: () => void;
  onMessage: (text: string) => void;
  /** El servidor o la red cerraron la conexión. Si aquí no se llama a `close`, se abre otra. */
  onClose?: (code: number | undefined) => void;
  createSocket?: (url: string) => SocketLike;
  random?: () => number;
};

export type LiveSocket = {
  /** Envía el mensaje si la conexión está abierta. */
  send: (message: unknown) => void;
  /** Pregunta ya si la conexión sigue viva, sin esperar a que pase el silencio. */
  check: () => void;
  close: () => void;
};

const OPEN = 1;
const BASE_RETRY_MS = 500;
const MAX_RETRY_MS = 8000;
/** Una conexión que no abre en este tiempo se cambia por otra: el navegador puede esperar minutos. */
const OPEN_LIMIT_MS = 10_000;
/** Cada cuánto se mira si siguen llegando mensajes. */
const LOOK_MS = 5_000;
/** Con este silencio se manda un `ping`: el servidor siempre contesta. */
const QUIET_MS = 10_000;
/** Con este silencio, ni siquiera un `pong`, la conexión está muerta. */
const DEAD_MS = 20_000;
/** Cuánto se espera la respuesta a `check`. */
const ANSWER_MS = 5_000;

/** Espera antes del intento `attempt` (desde 1): exponencial, con tope y variación aleatoria. */
export function retryDelay(attempt: number, random: () => number): number {
  const ceiling = Math.min(BASE_RETRY_MS * 2 ** (attempt - 1), MAX_RETRY_MS);
  // La variación evita que cientos de clientes reconecten en el mismo instante.
  return Math.round(ceiling * (0.5 + random() * 0.5));
}

const pageHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

/** Avisa cuando la conexión pudo morir en silencio: al volver a la página y al recuperar la red. */
function onWakeUp(run: () => void): () => void {
  if (typeof document === 'undefined') return () => undefined;
  const onVisible = () => {
    if (!pageHidden()) run();
  };
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', run);
  return () => {
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('online', run);
  };
}

/**
 * Un WebSocket que se mantiene solo. Cuando la red muere sin avisar (de Wi-Fi a datos, la pantalla
 * bloqueada), el navegador tarda minutos en notarlo, o no lo nota (DEF-015). Aquí, la conexión que calla
 * se suelta sin esperar su aviso de cierre y se abre otra.
 */
export function createLiveSocket(options: LiveSocketOptions): LiveSocket {
  const createSocket =
    options.createSocket ?? ((url: string) => new WebSocket(url) as unknown as SocketLike);
  const random = options.random ?? Math.random;

  let socket: SocketLike | undefined;
  let attempt = 0;
  let closed = false;
  let lastMessageAt = 0;
  /** El límite para abrir o, sin conexión, la espera antes de la próxima. */
  let nextTimer: ReturnType<typeof setTimeout> | undefined;
  let lookTimer: ReturnType<typeof setInterval> | undefined;
  let answerTimer: ReturnType<typeof setTimeout> | undefined;

  function letGo(): void {
    clearTimeout(nextTimer);
    clearInterval(lookTimer);
    clearTimeout(answerTimer);
    answerTimer = undefined;
    const old = socket;
    // Desde aquí, lo que todavía traiga la anterior no cuenta.
    socket = undefined;
    old?.close();
  }

  function reconnect(): void {
    letGo();
    attempt += 1;
    options.onState('reconnecting');
    nextTimer = setTimeout(connect, retryDelay(attempt, random));
  }

  function send(message: unknown): void {
    if (socket?.readyState === OPEN) socket.send(JSON.stringify(message));
  }

  /** Sin signo: si el reloj del equipo se atrasa, no hay que esperar a que alcance la hora de antes. */
  const silence = () => Math.abs(Date.now() - lastMessageAt);

  function look(): void {
    // Con la página oculta, el navegador puede mirar una vez por minuto: ahí el silencio no dice nada.
    if (silence() >= DEAD_MS && !pageHidden()) reconnect();
    else if (silence() >= QUIET_MS) send({ type: 'ping' });
  }

  function check(): void {
    if (closed) return;
    if (!socket) {
      // Esperaba para reintentar: ya no hace falta.
      clearTimeout(nextTimer);
      connect();
      return;
    }
    // Mientras abre, ya tiene su límite.
    if (socket.readyState !== OPEN) return;
    if (silence() >= DEAD_MS) {
      reconnect();
      return;
    }
    answerTimer ??= setTimeout(reconnect, ANSWER_MS);
    send({ type: 'ping' });
  }

  function connect(): void {
    const current = createSocket(options.url);
    socket = current;
    nextTimer = setTimeout(reconnect, OPEN_LIMIT_MS);

    current.onopen = () => {
      if (socket !== current) return;
      clearTimeout(nextTimer);
      attempt = 0;
      lastMessageAt = Date.now();
      options.onState('open');
      options.onOpen?.();
      lookTimer = setInterval(look, LOOK_MS);
    };

    current.onmessage = (event) => {
      if (socket !== current) return;
      lastMessageAt = Date.now();
      clearTimeout(answerTimer);
      answerTimer = undefined;
      options.onMessage(String(event.data));
    };

    current.onclose = (event) => {
      if (socket !== current) return;
      options.onClose?.(event.code);
      if (!closed) reconnect();
    };
  }

  function close(): void {
    closed = true;
    stopWatching();
    letGo();
  }

  const stopWatching = onWakeUp(check);
  options.onState('connecting');
  connect();

  return { send, check, close };
}
