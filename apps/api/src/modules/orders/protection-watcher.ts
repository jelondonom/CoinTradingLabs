import { SYMBOLS, staleAfterMs, symbolSchema, type InstrumentSymbol } from '@coin/shared';
import {
  checkMarket,
  dec,
  findCrossedLine,
  type CrossedLine,
  type Decimal,
  type DecimalInput,
  type EngineTick,
} from '../../engine/index.js';
import { closeByProtection, type OrderDeps, type OrderEventsLogger } from './place-order.js';
import { parseTick, symbolOfChannel, tickChannel } from './tick-source.js';

/** Cada cuánto se repasan los últimos precios, por si se perdió un aviso de Redis. */
export const PROTECTION_SWEEP_MS = 1_000;

/**
 * Cada cuánto se vuelven a leer las líneas de la base. En memoria ya están al día: es el respaldo si
 * un cambio se guardó y su respuesta se perdió, o si lo guardó otro proceso.
 */
export const PROTECTION_RELOAD_MS = 30_000;

/** Un error que se repite sale en el log como máximo una vez en este tiempo. */
const ERROR_LOG_EVERY_MS = 10_000;

/** Texto exacto del error del vigilante, para buscarlo en las alertas. */
export const PROTECTION_FAILED_MESSAGE = 'stop loss y take profit: falló el vigilante';

/** Las líneas de una posición abierta, recién guardadas. */
export type SavedLines = {
  positionId: string;
  accountId: string;
  competitionId: string;
  symbol: InstrumentSymbol;
  stopLoss: string | null;
  takeProfit: string | null;
  /** Hora del tick con el que se revisaron; `null` si solo se quitaron. */
  checkedAt: number | null;
};

/** A quién le avisa `setProtection` cuando guarda líneas. */
export interface ProtectionListener {
  update(saved: SavedLines): void;
}

/** Un precio anterior a `since` no dispara la línea: todavía no estaba puesta. */
type Line = { price: Decimal; since: number };

type Watched = {
  positionId: string;
  accountId: string;
  competitionId: string;
  symbol: InstrumentSymbol;
  stopLoss: Line | null;
  takeProfit: Line | null;
};

type Fire = { watched: Watched; tick: EngineTick; line: CrossedLine };

type WatcherDeps = OrderDeps & { log: OrderEventsLogger };

type WatcherOptions = { sweepMs: number; reloadMs: number; concurrency: number };

/**
 * Vigilante de stop loss y take profit (D-42): mira cada precio y cierra las posiciones cuya línea
 * cruzó (`docs/engine-rules.md` §13).
 *
 * - Los precios llegan por el canal `ticks:{símbolo}` (`onTick`); cada `sweepMs` se repasa además
 *   `last:{símbolo}`, por si se perdió un aviso o la API estaba caída.
 * - Las líneas están en memoria para no leer la base con cada precio, pero la base es la que manda:
 *   `closeByProtection` las vuelve a revisar con la cuenta bloqueada. Una línea de más en memoria
 *   nunca vende.
 * - Cuenta el primer precio que cruza: los siguientes no cambian una venta que ya está en la cola.
 * - Si vender falla (por ejemplo, sin base), se reintenta con el mismo precio en cada repaso, hasta
 *   que ese precio deje de estar vigente.
 */
export class ProtectionWatcher implements ProtectionListener {
  private readonly options: WatcherOptions;
  private readonly lines = new Map<InstrumentSymbol, Map<string, Watched>>();
  /** Ventanas de las competencias y símbolos deshabilitados: sin ellos se vendería en vano. */
  private windows = new Map<string, { startsAt: number; endsAt: number }>();
  private readonly disabled = new Set<InstrumentSymbol>();
  /** Posiciones con una venta en la cola, en curso o por reintentar. */
  private readonly firing = new Set<string>();
  private readonly queue: Fire[] = [];
  private retries: Fire[] = [];
  private readonly running = new Set<Promise<void>>();
  /** Posiciones que cambiaron mientras se leía la base: vale lo de memoria. */
  private changedWhileLoading: Set<string> | null = null;
  private loadedAt = Number.NEGATIVE_INFINITY;
  private sweeping: Promise<void> | null = null;
  private interval: NodeJS.Timeout | undefined;
  private stopped = false;
  private lastErrorAt = Number.NEGATIVE_INFINITY;
  private silencedErrors = 0;

  constructor(
    private readonly deps: WatcherDeps,
    options: Partial<WatcherOptions> = {},
  ) {
    this.options = {
      sweepMs: PROTECTION_SWEEP_MS,
      reloadMs: PROTECTION_RELOAD_MS,
      // La mitad de la fila: 450 cierres juntos no dejan sin lugar a las órdenes de las personas.
      concurrency: Math.max(1, Math.floor((deps.orderSlots?.max ?? 2) / 2)),
      ...options,
    };
  }

  start(): void {
    void this.sweep();
    this.interval = setInterval(() => void this.sweep(), this.options.sweepMs);
    this.interval.unref();
  }

  /** Deja de vender y espera las ventas en curso. Lo que quede lo encuentra el próximo arranque. */
  async stop(): Promise<void> {
    this.stopped = true;
    clearInterval(this.interval);
    this.queue.length = 0;
    await this.sweeping;
    await Promise.allSettled([...this.running]);
  }

  /** Espera el repaso y las ventas en curso; para los tests. */
  async whenIdle(): Promise<void> {
    while (this.sweeping || this.running.size > 0) {
      await this.sweeping;
      await Promise.allSettled([...this.running]);
    }
  }

  /** `true` si alguna posición de este símbolo tiene una línea. */
  watches(symbol: InstrumentSymbol): boolean {
    return this.lines.has(symbol);
  }

  update(saved: SavedLines): void {
    this.changedWhileLoading?.add(saved.positionId);
    this.keep(saved, saved.checkedAt ?? Number.NEGATIVE_INFINITY);
    // Un precio pudo cruzarla mientras se guardaba.
    if (this.watches(saved.symbol)) void this.checkLastTick(saved.symbol);
  }

  onTick(symbol: InstrumentSymbol, tick: EngineTick): void {
    const watched = this.lines.get(symbol);
    if (!watched || this.stopped || this.disabled.has(symbol)) return;
    const bid = dec(tick.bid);
    /** Por competencia: si con este precio se puede vender. */
    const open = new Map<string, boolean>();
    for (const item of watched.values()) {
      if (this.firing.has(item.positionId)) continue;
      const line = findCrossedLine(linesAt(item, tick.ts), bid);
      if (!line) continue;
      let canSell = open.get(item.competitionId);
      if (canSell === undefined) {
        canSell = this.canSell(item, tick);
        open.set(item.competitionId, canSell);
      }
      if (!canSell) continue;
      this.firing.add(item.positionId);
      this.queue.push({ watched: item, tick, line });
    }
    this.pump();
  }

  /** Repasa los últimos precios, y vuelve a leer las líneas si ya toca. */
  sweep(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    this.sweeping ??= this.runSweep().finally(() => {
      this.sweeping = null;
    });
    return this.sweeping;
  }

  private async runSweep(): Promise<void> {
    this.queue.push(...this.retries.splice(0));
    this.pump();
    try {
      if (this.deps.now() - this.loadedAt >= this.options.reloadMs) await this.loadLines();
      await this.loadMarket();
    } catch (error) {
      // Con lo que ya está en memoria se sigue vigilando.
      this.reportError(error, {});
    }
    await Promise.all([...this.lines.keys()].map((symbol) => this.checkLastTick(symbol)));
  }

  private async checkLastTick(symbol: InstrumentSymbol): Promise<void> {
    const tick = await this.deps.ticks.getLastTick(symbol);
    if (tick) this.onTick(symbol, tick);
  }

  private canSell({ competitionId, symbol }: Watched, tick: EngineTick): boolean {
    const window = this.windows.get(competitionId);
    // Competencia que aún no se ha leído: la trae el próximo repaso.
    if (!window) return false;
    const market = checkMarket({
      now: this.deps.now(),
      window,
      instrument: { tradable: true },
      tick,
      staleAfterMs: staleAfterMs(symbol),
    });
    return !('status' in market);
  }

  private async loadMarket(): Promise<void> {
    const competitions = await this.deps.db.competition.findMany({
      select: { id: true, startsAt: true, endsAt: true },
    });
    this.windows = new Map(
      competitions.map(({ id, startsAt, endsAt }) => [
        id,
        { startsAt: startsAt.getTime(), endsAt: endsAt.getTime() },
      ]),
    );
    for (const symbol of this.lines.keys()) {
      const instrument = await this.deps.instruments?.get(symbol);
      if (instrument && !instrument.tradable) this.disabled.add(symbol);
      else this.disabled.delete(symbol);
    }
  }

  private async loadLines(): Promise<void> {
    const startedAt = this.deps.now();
    const changed = new Set<string>();
    this.changedWhileLoading = changed;
    try {
      const rows = await this.deps.db.position.findMany({
        where: {
          closedAt: null,
          OR: [{ stopLoss: { not: null } }, { takeProfit: { not: null } }],
        },
        select: {
          id: true,
          accountId: true,
          symbol: true,
          stopLoss: true,
          takeProfit: true,
          account: { select: { competitionId: true } },
        },
      });
      const saved = new Set(rows.map(({ id }) => id));
      for (const watched of this.lines.values()) {
        for (const item of watched.values()) {
          if (!saved.has(item.positionId) && !changed.has(item.positionId)) this.forget(item);
        }
      }
      for (const row of rows) {
        if (changed.has(row.id)) continue;
        this.keep(
          {
            positionId: row.id,
            accountId: row.accountId,
            competitionId: row.account.competitionId,
            symbol: symbolSchema.parse(row.symbol),
            stopLoss: row.stopLoss?.toFixed() ?? null,
            takeProfit: row.takeProfit?.toFixed() ?? null,
          },
          Number.NEGATIVE_INFINITY,
        );
      }
      this.loadedAt = startedAt;
    } finally {
      this.changedWhileLoading = null;
    }
  }

  /** Guarda en memoria las líneas de una posición. Una línea que no cambió conserva su hora. */
  private keep(saved: Omit<SavedLines, 'checkedAt'>, since: number): void {
    const { positionId, accountId, competitionId, symbol } = saved;
    const watched = this.lines.get(symbol) ?? new Map<string, Watched>();
    const before = watched.get(positionId);
    const item: Watched = {
      positionId,
      accountId,
      competitionId,
      symbol,
      stopLoss: lineOf(saved.stopLoss, before?.stopLoss, since),
      takeProfit: lineOf(saved.takeProfit, before?.takeProfit, since),
    };
    if (!item.stopLoss && !item.takeProfit) return this.forget(item);
    watched.set(positionId, item);
    this.lines.set(symbol, watched);
  }

  private forget({ symbol, positionId }: Watched): void {
    const watched = this.lines.get(symbol);
    watched?.delete(positionId);
    if (watched?.size === 0) this.lines.delete(symbol);
  }

  private pump(): void {
    while (!this.stopped && this.running.size < this.options.concurrency) {
      const fire = this.queue.shift();
      if (!fire) return;
      const task: Promise<void> = this.sell(fire).finally(() => {
        this.running.delete(task);
        this.pump();
      });
      this.running.add(task);
    }
  }

  private async sell(fire: Fire): Promise<void> {
    const { watched, tick, line } = fire;
    const { positionId, accountId, symbol } = watched;
    try {
      const result = await closeByProtection(
        this.deps,
        accountId,
        { positionId, symbol, tick, line },
        this.deps.log,
      );
      if ('sold' in result || result.skipped.reason === 'closed') {
        this.forget(watched);
      } else if (result.skipped.reason === 'line_changed') {
        const { stopLoss, takeProfit } = result.skipped;
        this.changedWhileLoading?.add(positionId);
        this.keep({ ...watched, stopLoss, takeProfit }, tick.ts);
      }
      this.firing.delete(positionId);
    } catch (error) {
      // Sigue en `firing`: ningún otro precio la toma, y el próximo repaso reintenta con este.
      this.retries.push(fire);
      this.reportError(error, { accountId, positionId });
    }
  }

  private reportError(error: unknown, details: object): void {
    const now = this.deps.now();
    if (now - this.lastErrorAt < ERROR_LOG_EVERY_MS) {
      this.silencedErrors += 1;
      return;
    }
    this.lastErrorAt = now;
    this.deps.log.error(
      { alert: 'protection_failed', err: error, silenced: this.silencedErrors, ...details },
      PROTECTION_FAILED_MESSAGE,
    );
    this.silencedErrors = 0;
  }
}

/** Las líneas que ya estaban puestas a la hora de un tick. */
function linesAt(
  { stopLoss, takeProfit }: Watched,
  ts: number,
): { stopLoss: DecimalInput | null; takeProfit: DecimalInput | null } {
  return {
    stopLoss: stopLoss && ts >= stopLoss.since ? stopLoss.price : null,
    takeProfit: takeProfit && ts >= takeProfit.since ? takeProfit.price : null,
  };
}

function lineOf(price: string | null, before: Line | null | undefined, since: number): Line | null {
  if (price === null) return null;
  return before?.price.eq(price) ? before : { price: dec(price), since };
}

/** Lo que se usa de una conexión de Redis dedicada a escuchar. */
type RedisSubscriber = {
  subscribe(...channels: string[]): Promise<unknown>;
  on(event: 'message', listener: (channel: string, message: string) => void): unknown;
};

/** Le pasa al vigilante cada precio que publica market-data. */
export async function listenToTicks(
  redis: RedisSubscriber,
  watcher: ProtectionWatcher,
): Promise<void> {
  redis.on('message', (channel, message) => {
    const symbol = symbolOfChannel(channel);
    // Sin líneas en el símbolo no se lee el mensaje: son muchos por segundo.
    if (!symbol || !watcher.watches(symbol)) return;
    const tick = parseTick(message, symbol);
    if (tick) watcher.onTick(symbol, tick);
  });
  await redis.subscribe(...SYMBOLS.map(tickChannel));
}
