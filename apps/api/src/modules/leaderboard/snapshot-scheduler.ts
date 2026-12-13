import { symbolSchema, type LeaderboardCutoff } from '@coin/shared';
import type { Db } from '../../db/prisma.js';
import { rankStandings, type DecimalInput, type EngineTick } from '../../engine/index.js';
import type { TickSource } from '../orders/tick-source.js';
import { TX_MAX_WAIT_MS, TX_TIMEOUT_MS } from '../orders/place-order.js';
import { loadStandingsAt } from './standings.js';

type SnapshotCutoff = Exclude<LeaderboardCutoff, 'live'>;

/**
 * Espera entre la hora del corte y la lectura de la base. Una orden que el motor ejecutó antes del
 * corte puede tardar en guardarse hasta `maxWait + timeout` de su transacción (DEF-006): la foto
 * no la deja fuera. Lo ejecutado después del corte queda fuera por su hora (`loadStandingsAt`).
 */
export const SNAPSHOT_SETTLE_MS = TX_MAX_WAIT_MS + TX_TIMEOUT_MS + 5_000;

/** Revisión periódica: respaldo para reinicios y para armar el temporizador de un corte cercano. */
export const SNAPSHOT_CHECK_EVERY_MS = 30_000;

/** Un corte a menos de esto se programa con un temporizador al instante exacto. */
export const SNAPSHOT_ARM_WITHIN_MS = 2 * SNAPSHOT_CHECK_EVERY_MS;

/**
 * El respaldo toma la foto solo hasta 15 min después del corte (P1, Gerente, 2026-12-12). Más tarde
 * los precios ya no son los del corte y la foto no se puede borrar: no se toma, queda
 * `SNAPSHOT_EXPIRED_MESSAGE` en el log y decide el Gerente.
 */
export const SNAPSHOT_BACKUP_LIMIT_MS = 15 * 60_000;

/** Texto exacto del error de una foto vencida: las alertas del Arquitecto lo buscan tal cual. */
export const SNAPSHOT_EXPIRED_MESSAGE =
  'ranking: foto de corte vencida, no se toma sin orden del Gerente';

export type SnapshotLogger = {
  info(details: object, message: string): void;
  warn(details: object, message: string): void;
  error(details: object, message: string): void;
};

type SchedulerDeps = { db: Db; ticks: TickSource; now: () => number; log: SnapshotLogger };

type SchedulerOptions = {
  settleMs: number;
  checkEveryMs: number;
  armWithinMs: number;
  backupLimitMs: number;
};

type Due = { key: string; competitionId: string; cutoff: SnapshotCutoff; at: number };

/** Precios leídos para la foto, y cuándo. */
type TickReading = { readAt: number; ticks: { symbol: string; tick: EngineTick | null }[] };

/**
 * Fotos de los cortes `two_day` y `thirty_day` (D-25, R2 del Gerente, 2026-12-12):
 * - A menos de `SNAPSHOT_ARM_WITHIN_MS` de un corte, un temporizador dispara al instante exacto y
 *   lee en ese momento el último tick de cada símbolo: el desfase queda bajo 1 s.
 * - La base se lee `SNAPSHOT_SETTLE_MS` después, con el saldo y las posiciones reconstruidos a la
 *   hora del corte.
 * - La revisión cada `SNAPSHOT_CHECK_EVERY_MS` (y al arrancar) es el respaldo: si la API estaba
 *   caída a la hora del corte, toma la foto con los ticks de ese momento y el desfase queda en la
 *   auditoría. Solo hasta `SNAPSHOT_BACKUP_LIMIT_MS` después del corte; más tarde, error y decide
 *   el Gerente.
 * - Una sola foto por corte: un candado de Postgres y la llave única de `leaderboard_snapshots`.
 */
export class SnapshotScheduler {
  private readonly options: SchedulerOptions;
  /** Temporizadores armados, con la hora del corte para la que se armaron. */
  private readonly armed = new Map<string, { timer: NodeJS.Timeout; at: number }>();
  private readonly running = new Map<string, Promise<void>>();
  /** Cortes ya resueltos en este proceso (también los de una competencia sin cuentas). */
  private readonly done = new Set<string>();
  /** Cortes vencidos ya avisados en este proceso: el error sale una vez por arranque. */
  private readonly expired = new Set<string>();
  private symbols: string[] = [];
  private interval: NodeJS.Timeout | undefined;
  private readonly stopping = new AbortController();

  constructor(
    private readonly deps: SchedulerDeps,
    options: Partial<SchedulerOptions> = {},
  ) {
    this.options = {
      settleMs: SNAPSHOT_SETTLE_MS,
      checkEveryMs: SNAPSHOT_CHECK_EVERY_MS,
      armWithinMs: SNAPSHOT_ARM_WITHIN_MS,
      backupLimitMs: SNAPSHOT_BACKUP_LIMIT_MS,
      ...options,
    };
  }

  start(): void {
    void this.check();
    this.interval = setInterval(() => void this.check(), this.options.checkEveryMs);
    this.interval.unref();
  }

  /** Detiene todo. Una foto a medio esperar se abandona: la toma el respaldo al volver a arrancar. */
  async stop(): Promise<void> {
    clearInterval(this.interval);
    for (const { timer } of this.armed.values()) clearTimeout(timer);
    this.armed.clear();
    this.stopping.abort();
    await Promise.allSettled([...this.running.values()]);
  }

  /** Espera las fotos en curso; para los tests. */
  async whenIdle(): Promise<void> {
    while (this.running.size > 0) await Promise.allSettled([...this.running.values()]);
  }

  /** Programados y sin disparar; para los tests. */
  get armedCount(): number {
    return this.armed.size;
  }

  /** Busca cortes pasados sin foto (los toma) y cortes cercanos (los programa). */
  async check(): Promise<void> {
    if (this.stopping.signal.aborted) return;
    try {
      const [competitions, instruments, taken] = await Promise.all([
        this.deps.db.competition.findMany({
          select: { id: true, endsAt: true, twoDayCutoffAt: true },
        }),
        this.deps.db.instrument.findMany({ select: { symbol: true } }),
        this.deps.db.leaderboardSnapshot.groupBy({ by: ['competitionId', 'cutoff'] }),
      ]);
      this.symbols = instruments.map((row) => row.symbol);
      for (const row of taken) this.done.add(keyOf(row.competitionId, row.cutoff));

      const now = this.deps.now();
      for (const competition of competitions) {
        const cutoffs: [SnapshotCutoff, Date | null][] = [
          ['two_day', competition.twoDayCutoffAt],
          ['thirty_day', competition.endsAt],
        ];
        for (const [cutoff, date] of cutoffs) {
          if (!date) continue;
          const due: Due = {
            key: keyOf(competition.id, cutoff),
            competitionId: competition.id,
            cutoff,
            at: date.getTime(),
          };
          if (this.done.has(due.key) || this.running.has(due.key)) continue;
          // Si la fecha del corte cambió (competition:create --update), se vuelve a programar.
          const armed = this.armed.get(due.key);
          if (armed && armed.at !== due.at) {
            clearTimeout(armed.timer);
            this.armed.delete(due.key);
          }
          // Un corte con temporizador armado lo toma el temporizador, aunque llegue tarde.
          if (this.armed.has(due.key)) continue;
          if (due.at <= now) {
            if (now - due.at <= this.options.backupLimitMs) this.run(due, 'backup');
            else this.reportExpired(due, now);
          } else if (due.at - now <= this.options.armWithinMs) this.arm(due);
        }
      }
    } catch (error) {
      this.deps.log.error({ err: error }, 'ranking: no se pudieron revisar los cortes');
    }
  }

  private reportExpired(due: Due, now: number): void {
    if (this.expired.has(due.key)) return;
    this.expired.add(due.key);
    this.deps.log.error(
      {
        alert: 'leaderboard_snapshot_expired',
        competitionId: due.competitionId,
        cutoff: due.cutoff,
        cutoffAt: new Date(due.at).toISOString(),
        lateMinutes: Math.floor((now - due.at) / 60_000),
      },
      SNAPSHOT_EXPIRED_MESSAGE,
    );
  }

  private arm(due: Due): void {
    if (this.armed.has(due.key) || this.stopping.signal.aborted) return;
    const timer = setTimeout(() => {
      this.armed.delete(due.key);
      // Un temporizador puede disparar un instante antes: se vuelve a programar.
      if (this.deps.now() < due.at) this.arm(due);
      else this.run(due, 'timer');
    }, due.at - this.deps.now());
    this.armed.set(due.key, { timer, at: due.at });
  }

  private run(due: Due, source: 'timer' | 'backup'): void {
    if (this.done.has(due.key) || this.running.has(due.key) || this.stopping.signal.aborted) {
      return;
    }
    const task = this.take(due, source)
      .catch((error: unknown) => {
        if (this.stopping.signal.aborted) return;
        this.deps.log.error(
          { err: error, competitionId: due.competitionId, cutoff: due.cutoff },
          'ranking: no se pudo tomar la foto del corte',
        );
      })
      .finally(() => this.running.delete(due.key));
    this.running.set(due.key, task);
  }

  private async take(due: Due, source: 'timer' | 'backup'): Promise<void> {
    // Primero los precios, en el instante del disparo.
    const reading = await this.readTicks();
    await this.sleepUntil(due.at + this.options.settleMs);

    const accounts = await storeSnapshot(this.deps, due, reading, source);
    const driftMs = reading.readAt - due.at;

    this.done.add(due.key);
    if (accounts === null) return;
    if (accounts === 0) {
      this.deps.log.warn(
        { competitionId: due.competitionId, cutoff: due.cutoff },
        'ranking: corte sin cuentas, no hay foto',
      );
      return;
    }
    this.deps.log.info(
      { competitionId: due.competitionId, cutoff: due.cutoff, source, driftMs, accounts },
      'ranking: foto del corte tomada',
    );
  }

  private readTicks(): Promise<TickReading> {
    return readTicks(this.deps, this.symbols);
  }

  private sleepUntil(time: number): Promise<void> {
    const wait = time - this.deps.now();
    const signal = this.stopping.signal;
    if (signal.aborted) return Promise.reject(new Error('detenido'));
    if (wait <= 0) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const onAbort = (): void => {
        clearTimeout(timer);
        reject(new Error('detenido'));
      };
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      }, wait);
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }
}

export type SnapshotSource = 'timer' | 'backup' | 'manual';

/** Lee el último tick de cada símbolo, con la hora de la lectura. */
export async function readTicks(
  deps: { ticks: TickSource; now: () => number },
  symbols: readonly string[],
): Promise<TickReading> {
  const readAt = deps.now();
  const ticks = await Promise.all(
    symbols.map(async (symbol) => ({
      symbol,
      tick: await deps.ticks.getLastTick(symbolSchema.parse(symbol)),
    })),
  );
  return { readAt, ticks };
}

/**
 * Guarda la foto de un corte con los precios de `reading`: saldo y posiciones reconstruidos a la
 * hora del corte, el ranking de D-25 y su fila en `audit_log` (D-19). Devuelve cuántas cuentas
 * entraron; `null` si la foto ya existía y `0` si el corte no tiene cuentas (no guarda nada).
 */
export async function storeSnapshot(
  deps: { db: Db; now: () => number },
  due: Due,
  reading: TickReading,
  source: SnapshotSource,
  extra: Record<string, string> = {},
): Promise<number | null> {
  const bids = new Map<string, DecimalInput>();
  for (const { symbol, tick } of reading.ticks) if (tick) bids.set(symbol, tick.bid);
  const at = new Date(due.at);
  const driftMs = reading.readAt - due.at;

  return deps.db.$transaction(
    async (tx) => {
      // Un solo proceso a la vez por corte; si la foto ya existe, no se toca.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${due.key}))`;
      const existing = await tx.leaderboardSnapshot.findFirst({
        where: { competitionId: due.competitionId, cutoff: due.cutoff },
        select: { id: true },
      });
      if (existing) return null;

      const ranked = rankStandings(await loadStandingsAt(tx, due.competitionId, at), bids);
      if (ranked.length === 0) return 0;
      await tx.leaderboardSnapshot.createMany({
        data: ranked.map((entry) => ({
          competitionId: due.competitionId,
          cutoff: due.cutoff,
          takenAt: at,
          accountId: entry.accountId,
          rank: entry.rank,
          equity: entry.equity.toFixed(2),
          returnPct: entry.returnFraction.toFixed(6),
        })),
      });
      // D-19: lo necesario para que QA rehaga la foto desde el libro contable.
      await tx.auditLog.create({
        data: {
          actor: 'system',
          action: 'leaderboard.snapshot',
          entityType: 'leaderboard',
          entityId: due.key,
          payload: {
            competitionId: due.competitionId,
            cutoff: due.cutoff,
            cutoffAt: due.at,
            source,
            ...extra,
            ticksReadAt: reading.readAt,
            driftMs,
            accounts: ranked.length,
            ticks: reading.ticks.map(({ symbol, tick }) => ({
              symbol,
              bid: tick ? String(tick.bid) : null,
              ask: tick ? String(tick.ask) : null,
              ts: tick?.ts ?? null,
            })),
          },
          createdAt: new Date(deps.now()),
        },
      });
      return ranked.length;
    },
    { maxWait: TX_MAX_WAIT_MS, timeout: 60_000 },
  );
}

export function keyOf(competitionId: string, cutoff: SnapshotCutoff): string {
  return `${competitionId}:${cutoff}`;
}
