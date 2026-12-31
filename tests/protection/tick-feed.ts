/**
 * Precios de prueba para la API de `api-process.ts`. Entran por donde entran los de market-data, con su
 * mismo publicador: `SET last:{símbolo}` y `PUBLISH ticks:{símbolo}`.
 */
import { connect } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import type { InstrumentSymbol, Tick } from '@coin/shared';
import {
  RedisTickPublisher,
  lastTickKey,
  tickChannel,
} from '../../apps/market-data/src/gateway/redis-tick-publisher.js';
import { redisDbIndex } from '../load/load-env.js';
import { RedisLite } from '../load/redis-lite.js';

/** Redis de estas pruebas: nunca el número 0, que es el de `pnpm dev`. */
export const TRIGGER_REDIS_URL = process.env.TRIGGER_REDIS_URL ?? 'redis://localhost:6379/9';

/** Lo que no es el `bid`. Sin decirlo, `ask` y último precio son iguales a él y el tick es de ahora. */
type TickOptions = { ask?: number; last?: number; ageMs?: number };

export class TickFeed {
  private readonly publisher: RedisTickPublisher;

  private constructor(private readonly redis: RedisLite) {
    this.publisher = new RedisTickPublisher(
      {
        set: (key, value) => redis.command('SET', key, value),
        publish: (channel, message) => redis.command('PUBLISH', channel, message),
      },
      {
        onFailure: (error) => {
          throw error;
        },
      },
    );
  }

  /** Con su base de Redis vacía, o `null` si no hay Redis (en el CI siempre hay). */
  static async open(): Promise<TickFeed | null> {
    const index = redisDbIndex(TRIGGER_REDIS_URL);
    const redis = await RedisLite.open(TRIGGER_REDIS_URL, index).catch(() => null);
    if (!redis) return null;
    await redis.command('FLUSHDB');
    return new TickFeed(redis);
  }

  /** Un precio nuevo. Dos llamadas seguidas llegan en ese orden, sin esperar entre una y otra. */
  async send(symbol: InstrumentSymbol, bid: number, options?: TickOptions): Promise<Tick> {
    const tick = tickOf(symbol, bid, options);
    await this.publisher.publish(tick);
    return tick;
  }

  /** Guarda el último precio sin avisar por el canal, como si el aviso se hubiera perdido. */
  async sendWithoutNotice(symbol: InstrumentSymbol, bid: number): Promise<void> {
    await this.redis.command('SET', lastTickKey(symbol), JSON.stringify(tickOf(symbol, bid)));
  }

  /** Un mensaje cualquiera en el lugar de un precio. */
  async sendRaw(symbol: InstrumentSymbol, message: string): Promise<void> {
    await Promise.all([
      this.redis.command('SET', lastTickKey(symbol), message),
      this.redis.command('PUBLISH', tickChannel(symbol), message),
    ]);
  }

  close(): void {
    this.redis.close();
  }
}

function tickOf(
  symbol: InstrumentSymbol,
  bid: number,
  { ask = bid, last = bid, ageMs = 0 }: TickOptions = {},
): Tick {
  return { symbol, bid, ask, last, ts: Date.now() - ageMs };
}

/**
 * Falla si otro programa ya manda precios por este Redis. Los números de base separan las llaves, pero no
 * los canales: con `pnpm dev` o el E2E prendidos, sus precios llegarían a esta API y los de aquí, a la suya.
 */
export async function assertNoOtherFeed(symbols: readonly InstrumentSymbol[]): Promise<void> {
  const { hostname, port } = new URL(TRIGGER_REDIS_URL);
  const socket = connect(Number(port || 6379), hostname);
  let received = '';
  socket.setEncoding('utf8').on('data', (chunk: string) => (received += chunk));
  // Sin esto, un corte tumbaría la prueba con un error que no dice nada; `TickFeed.open` ya conectó.
  socket.on('error', () => {});
  socket.write(`SUBSCRIBE ${symbols.map(tickChannel).join(' ')}\r\n`);
  await sleep(1_500);
  socket.destroy();
  if (/\r\nmessage\r\n/.test(received)) {
    throw new Error(
      `Otro programa manda precios por ${TRIGGER_REDIS_URL}. Apaga \`pnpm dev\` o el E2E, o usa otro Redis con TRIGGER_REDIS_URL.`,
    );
  }
}
