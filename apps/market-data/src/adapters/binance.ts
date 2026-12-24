import { CANDLE_INTERVAL_MS, SYMBOLS, type InstrumentSymbol } from '@coin/shared';
import { normalizeBookTicker, normalizeKline, type RejectReason } from '../normalizer/binance.js';
import {
  BINANCE_MARKETS,
  bookTickerStream,
  klineStream,
  symbolsOf,
  type BinanceMarket,
} from '../normalizer/symbol-map.js';
import type { FeedAdapter, FeedHandlers } from './feed-adapter.js';

/** Lo mínimo que el adaptador necesita de un WebSocket. Lo cumple el `WebSocket` nativo de Node. */
export type SocketLike = {
  addEventListener(type: 'open' | 'close' | 'error', listener: () => void): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  close(): void;
};

export type FeedLogger = {
  info(details: object, message: string): void;
  warn(details: object, message: string): void;
};

export type BinanceFeedOptions = {
  /** URL base del WebSocket de spot, sin ruta. */
  spotUrl: string;
  /** URL base del WebSocket de futuros, sin ruta. */
  futuresUrl: string;
  symbols?: readonly InstrumentSymbol[];
  logger?: FeedLogger;
  /** Además de los precios, las velas de 1m: volumen y cierre de cada minuto. */
  klines?: boolean;
  /** Si un mercado pasa este tiempo sin mensajes, se da por caído y se reconecta. */
  silenceTimeoutMs?: number;
  /**
   * Lo mismo para la conexión que solo trae velas. Más largo: en un mercado quieto puede no
   * llegar más que el cierre de cada minuto.
   */
  klineSilenceTimeoutMs?: number;
  /**
   * Si una conexión no abre en este tiempo, se cierra y se reintenta. Sin este límite, un servidor
   * que acepta la conexión y no contesta la deja colgada unos 5 minutos (DEF-008).
   */
  connectTimeoutMs?: number;
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  /** Inyectables para tests. */
  createSocket?: (url: string) => SocketLike;
  now?: () => number;
  random?: () => number;
};

type Connection = {
  market: BinanceMarket;
  url: string;
  /** Trae precios (`bookTicker`): cuenta para el estado del feed. */
  prices: boolean;
  silenceTimeoutMs: number;
  socket: SocketLike | undefined;
  open: boolean;
  attempt: number;
  lastMessageAt: number;
  /** `openTime` del último kline recibido; sirve para reponer lo perdido en un corte. */
  lastKline: number | undefined;
  rejected: number;
  reconnectTimer: NodeJS.Timeout | undefined;
  connectTimer: NodeJS.Timeout | undefined;
};

const WATCHDOG_INTERVAL_MS = 5_000;
/** Se registra el primer mensaje rechazado y luego uno de cada tantos, para no inundar el log. */
const REJECT_LOG_EVERY = 1_000;

const silentLogger: FeedLogger = { info: () => undefined, warn: () => undefined };

/** Cómo se nombra una conexión en el log. */
const channelOf = ({ market, prices }: Pick<Connection, 'market' | 'prices'>) =>
  prices ? { market } : { market, channel: 'velas' };

/**
 * Feed real: streams públicos `bookTicker` de Binance, una conexión por mercado (spot y futuros),
 * y con `klines` además `kline_1m`: los de spot en la misma conexión y los de futuros en una
 * tercera, porque Binance solo los entrega por `/market`. No usa llave de API. Si una conexión
 * cae, sus símbolos dejan de emitir hasta reconectar: nunca se inventan ni se repiten precios.
 */
export class BinanceFeedAdapter implements FeedAdapter {
  readonly name = 'binance';
  readonly simulated = false;

  private readonly connections: Connection[];
  private readonly logger: FeedLogger;
  private readonly createSocket: (url: string) => SocketLike;
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly connectTimeoutMs: number;
  private readonly backoffBaseMs: number;
  private readonly backoffMaxMs: number;
  private handlers: FeedHandlers | undefined;
  private watchdog: NodeJS.Timeout | undefined;
  private connected = false;

  constructor(options: BinanceFeedOptions) {
    const symbols = options.symbols ?? SYMBOLS;
    const baseUrls: Record<BinanceMarket, string> = {
      spot: options.spotUrl,
      futures: options.futuresUrl,
    };
    const priceSilence = options.silenceTimeoutMs ?? 30_000;
    const klineSilence = options.klineSilenceTimeoutMs ?? 90_000;
    const connection = (
      market: BinanceMarket,
      path: string,
      streams: readonly string[],
      prices: boolean,
    ): Connection => ({
      market,
      url: `${baseUrls[market].replace(/\/+$/, '')}${path}?streams=${streams.join('/')}`,
      prices,
      silenceTimeoutMs: prices ? priceSilence : klineSilence,
      socket: undefined,
      open: false,
      attempt: 0,
      lastMessageAt: 0,
      lastKline: undefined,
      rejected: 0,
      reconnectTimer: undefined,
      connectTimer: undefined,
    });
    this.connections = BINANCE_MARKETS.flatMap((market) => {
      const ids = symbolsOf(market, symbols);
      if (ids.length === 0) return [];
      const prices = ids.map(bookTickerStream);
      const klines = options.klines ? ids.map(klineStream) : [];
      if (market === 'spot') return [connection(market, '/stream', [...prices, ...klines], true)];
      return [
        connection(market, '/stream', prices, true),
        // Los klines de futuros solo salen por `/market`: por la otra ruta abre y no manda nada.
        ...(klines.length > 0 ? [connection(market, '/market/stream', klines, false)] : []),
      ];
    });
    this.logger = options.logger ?? silentLogger;
    this.createSocket = options.createSocket ?? ((url) => new WebSocket(url));
    this.now = options.now ?? Date.now;
    this.random = options.random ?? Math.random;
    // El mismo tope que cada pedido del historial (`history/binance-klines.ts`).
    this.connectTimeoutMs = options.connectTimeoutMs ?? 10_000;
    this.backoffBaseMs = options.backoffBaseMs ?? 1_000;
    this.backoffMaxMs = options.backoffMaxMs ?? 30_000;
  }

  start(handlers: FeedHandlers): Promise<void> {
    if (this.handlers) return Promise.reject(new Error('El feed de Binance ya está iniciado.'));
    this.handlers = handlers;
    for (const connection of this.connections) this.connect(connection);
    this.watchdog = setInterval(() => this.checkSilence(), WATCHDOG_INTERVAL_MS);
    return Promise.resolve();
  }

  stop(): Promise<void> {
    if (!this.handlers) return Promise.resolve();
    const { onStatus } = this.handlers;
    this.handlers = undefined;
    clearInterval(this.watchdog);
    this.watchdog = undefined;
    for (const connection of this.connections) {
      clearTimeout(connection.reconnectTimer);
      connection.reconnectTimer = undefined;
      clearTimeout(connection.connectTimer);
      connection.connectTimer = undefined;
      const { socket } = connection;
      connection.socket = undefined;
      connection.open = false;
      socket?.close();
    }
    if (this.connected) {
      this.connected = false;
      onStatus('disconnected');
    }
    return Promise.resolve();
  }

  private connect(connection: Connection): void {
    connection.reconnectTimer = undefined;
    const socket = this.createSocket(connection.url);
    connection.socket = socket;
    // Un socket viejo puede seguir emitiendo eventos después de ser reemplazado: se ignoran.
    const isCurrent = () => connection.socket === socket;
    connection.connectTimer = setTimeout(
      () => this.handleDrop(connection, socket, 'sin respuesta al conectar'),
      this.connectTimeoutMs,
    );

    socket.addEventListener('open', () => {
      if (!isCurrent()) return;
      clearTimeout(connection.connectTimer);
      connection.connectTimer = undefined;
      connection.open = true;
      connection.attempt = 0;
      connection.lastMessageAt = this.now();
      this.logger.info(channelOf(connection), 'binance: mercado conectado');
      // Si ya había recibido velas, hubo un corte: se piden desde la última, antes de anunciar el
      // estado. Un minuto más atrás: su cierre pudo no llegar.
      if (connection.lastKline !== undefined) {
        this.handlers?.onKlineGap?.(connection.lastKline - CANDLE_INTERVAL_MS['1m']);
      }
      this.updateStatus();
    });
    socket.addEventListener('message', (event) => {
      if (!isCurrent()) return;
      this.handleMessage(connection, event.data);
    });
    socket.addEventListener('close', () => this.handleDrop(connection, socket, 'conexión cerrada'));
    socket.addEventListener('error', () => this.handleDrop(connection, socket, 'error de red'));
  }

  private handleMessage(connection: Connection, data: unknown): void {
    const receivedAt = this.now();
    const isKline = typeof data === 'string' && data.includes('@kline_1m');
    // En la conexión de precios solo los precios cuentan: las velas no tapan un silencio.
    if (!isKline || !connection.prices) connection.lastMessageAt = receivedAt;
    if (typeof data !== 'string') {
      this.reject(connection, 'invalid_shape');
    } else if (isKline) {
      const result = normalizeKline(connection.market, data);
      if (!result.ok) return this.reject(connection, result.reason);
      connection.lastKline = Math.max(connection.lastKline ?? 0, result.candle.openTime);
      this.handlers?.onKline?.(result.candle, result.final);
    } else {
      const result = normalizeBookTicker(connection.market, data, receivedAt);
      if (!result.ok) return this.reject(connection, result.reason);
      this.handlers?.onTick(result.tick);
    }
  }

  private reject(connection: Connection, reason: RejectReason): void {
    connection.rejected += 1;
    if (connection.rejected % REJECT_LOG_EVERY === 1) {
      this.logger.warn(
        { ...channelOf(connection), reason, rejected: connection.rejected },
        'binance: mensaje descartado por no cumplir el contrato',
      );
    }
  }

  private handleDrop(connection: Connection, socket: SocketLike, cause: string): void {
    if (connection.socket !== socket) return;
    clearTimeout(connection.connectTimer);
    connection.connectTimer = undefined;
    connection.socket = undefined;
    connection.open = false;
    socket.close();
    this.updateStatus();
    if (!this.handlers) return;

    const ceiling = Math.min(this.backoffMaxMs, this.backoffBaseMs * 2 ** connection.attempt);
    // Espera entre el 50% y el 100% del tope, para no reconectar todo al mismo tiempo.
    const delayMs = Math.round(ceiling * (0.5 + this.random() * 0.5));
    connection.attempt += 1;
    this.logger.warn(
      { ...channelOf(connection), cause, attempt: connection.attempt, delayMs },
      'binance: mercado caído, se reintenta',
    );
    connection.reconnectTimer = setTimeout(() => this.connect(connection), delayMs);
  }

  private checkSilence(): void {
    const now = this.now();
    for (const connection of this.connections) {
      const { socket } = connection;
      if (!socket || !connection.open) continue;
      if (now - connection.lastMessageAt > connection.silenceTimeoutMs) {
        this.handleDrop(connection, socket, 'sin mensajes');
      }
    }
  }

  /** El feed está conectado solo si todos los mercados tienen precios. */
  private updateStatus(): void {
    const connected = this.connections.every((connection) => !connection.prices || connection.open);
    if (connected === this.connected) return;
    this.connected = connected;
    this.handlers?.onStatus(connected ? 'connected' : 'disconnected');
  }
}
