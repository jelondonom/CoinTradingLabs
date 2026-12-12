import {
  LEADERBOARD_TOP_N,
  symbolSchema,
  type LeaderboardCutoff,
  type LeaderboardResponse,
  type LeaderboardRow,
} from '@coin/shared';
import { dec, rankStandings, type DecimalInput, type RankedStanding } from '../../engine/index.js';
import { notFound } from '../../errors/app-error.js';
import type { TradingDeps } from '../deps.js';
import { toNumber } from '../dto.js';
import { loadLiveStandings } from './standings.js';

/** Cuánto se guarda el ranking en vivo de una competencia antes de volver a calcularlo. */
export const LIVE_CACHE_MS = 5_000;

type Entry = Pick<RankedStanding, 'accountId' | 'displayName' | 'rank'> & {
  equity: DecimalInput;
  returnFraction: DecimalInput;
};

type LiveRanking = { asOf: number; ranked: RankedStanding[] };

type LeaderboardDeps = Pick<TradingDeps, 'db' | 'ticks' | 'now'>;

/**
 * `GET /leaderboard` (D-25).
 * - `live`: se calcula por competencia y se guarda `LIVE_CACHE_MS`. Nunca se calcula en cada
 *   petición: las que llegan mientras se calcula esperan el mismo cálculo.
 * - `two_day` y `thirty_day`: se leen de la foto (`leaderboard_snapshots`); sin foto, 404.
 */
export class Leaderboard {
  private readonly live = new Map<string, { startedAt: number; ranking: Promise<LiveRanking> }>();
  private readonly competitionOf = new Map<string, string>();

  constructor(
    private readonly deps: LeaderboardDeps,
    private readonly cacheMs: number = LIVE_CACHE_MS,
  ) {}

  async get(accountId: string, cutoff: LeaderboardCutoff): Promise<LeaderboardResponse> {
    const competitionId = await this.competitionFor(accountId);
    if (cutoff === 'live') {
      const { asOf, ranked } = await this.liveRanking(competitionId);
      return toResponse(
        cutoff,
        asOf,
        ranked.slice(0, LEADERBOARD_TOP_N),
        ranked.find((entry) => entry.accountId === accountId) ?? null,
        accountId,
      );
    }
    return this.snapshot(competitionId, cutoff, accountId);
  }

  /** La competencia de una cuenta no cambia nunca: se guarda. */
  private async competitionFor(accountId: string): Promise<string> {
    const known = this.competitionOf.get(accountId);
    if (known) return known;
    const account = await this.deps.db.account.findUnique({
      where: { id: accountId },
      select: { competitionId: true },
    });
    if (!account) throw notFound('La cuenta no existe.');
    this.competitionOf.set(accountId, account.competitionId);
    return account.competitionId;
  }

  private liveRanking(competitionId: string): Promise<LiveRanking> {
    const now = this.deps.now();
    const cached = this.live.get(competitionId);
    if (cached && now - cached.startedAt < this.cacheMs) return cached.ranking;
    const ranking = this.computeLive(competitionId, now);
    this.live.set(competitionId, { startedAt: now, ranking });
    // Un cálculo que falla no se guarda: la siguiente petición lo intenta de nuevo.
    ranking.catch(() => {
      if (this.live.get(competitionId)?.ranking === ranking) this.live.delete(competitionId);
    });
    return ranking;
  }

  private async computeLive(competitionId: string, asOf: number): Promise<LiveRanking> {
    const standings = await loadLiveStandings(this.deps.db, competitionId);
    const symbols = new Set(standings.flatMap((s) => s.positions.map((p) => p.symbol)));
    const bids = new Map<string, DecimalInput>();
    await Promise.all(
      [...symbols].map(async (symbol) => {
        const tick = await this.deps.ticks.getLastTick(symbolSchema.parse(symbol));
        if (tick) bids.set(symbol, tick.bid);
      }),
    );
    return { asOf, ranked: rankStandings(standings, bids) };
  }

  private async snapshot(
    competitionId: string,
    cutoff: Exclude<LeaderboardCutoff, 'live'>,
    accountId: string,
  ): Promise<LeaderboardResponse> {
    const select = {
      accountId: true,
      rank: true,
      equity: true,
      returnPct: true,
      takenAt: true,
      account: { select: { user: { select: { displayName: true } } } },
    } as const;
    const [top, mine] = await Promise.all([
      this.deps.db.leaderboardSnapshot.findMany({
        where: { competitionId, cutoff, rank: { lte: LEADERBOARD_TOP_N } },
        orderBy: { rank: 'asc' },
        select,
      }),
      this.deps.db.leaderboardSnapshot.findUnique({
        where: { competitionId_cutoff_accountId: { competitionId, cutoff, accountId } },
        select,
      }),
    ]);
    const first = top[0];
    if (!first) throw notFound('La foto de ese corte todavía no existe.');
    const toEntry = (row: (typeof top)[number]): Entry => ({
      accountId: row.accountId,
      displayName: row.account.user.displayName,
      rank: row.rank,
      equity: row.equity.toString(),
      returnFraction: row.returnPct.toString(),
    });
    return toResponse(
      cutoff,
      first.takenAt.getTime(),
      top.map(toEntry),
      mine ? toEntry(mine) : null,
      accountId,
    );
  }
}

function toRow(entry: Entry, isMe: boolean): LeaderboardRow {
  return {
    rank: entry.rank,
    displayName: entry.displayName,
    // 6 decimales de fracción son 4 en porcentaje: la multiplicación es exacta.
    returnPct: toNumber(dec(entry.returnFraction).times(100)),
    equity: toNumber(dec(entry.equity).toFixed(2)),
    isMe,
  };
}

function toResponse(
  cutoff: LeaderboardCutoff,
  asOf: number,
  top: readonly Entry[],
  mine: Entry | null,
  accountId: string,
): LeaderboardResponse {
  return {
    cutoff,
    asOf,
    rows: top.map((entry) => toRow(entry, entry.accountId === accountId)),
    me: mine ? { ...toRow(mine, true), isMe: true } : null,
  };
}
