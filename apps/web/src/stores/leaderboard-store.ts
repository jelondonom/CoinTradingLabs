import {
  LEADERBOARD_CUTOFFS,
  type LeaderboardCutoff,
  type LeaderboardResponse,
} from '@coin/shared';
import { create } from 'zustand';
import type { ApiFailure, ApiResult } from '../lib/api/api-client.js';

/** Pide un corte de `GET /leaderboard`. */
export type FetchLeaderboard = (
  cutoff: LeaderboardCutoff,
) => Promise<ApiResult<LeaderboardResponse>>;

/** Lo último que se sabe de un corte. */
export type CutoffEntry = {
  /** La última respuesta buena. Se conserva mientras llega la siguiente o si esta falla. */
  data: LeaderboardResponse | null;
  /** La última respuesta fue 404: la foto de ese corte todavía no se ha tomado. */
  notTaken: boolean;
  /** La última falla, salvo el 404. `null` si la última respuesta fue buena. */
  failure: ApiFailure | null;
  loading: boolean;
  /** Cuándo empezó el último pedido (ms); `null` si nunca se pidió. */
  requestedAt: number | null;
};

type LeaderboardState = {
  /** Corte elegido en el selector. */
  selected: LeaderboardCutoff;
  entries: Record<LeaderboardCutoff, CutoffEntry>;
  select: (cutoff: LeaderboardCutoff) => void;
  /** Pide el corte. Si ya hay un pedido de ese corte en camino, no hace nada. */
  load: (cutoff: LeaderboardCutoff, fetchCutoff: FetchLeaderboard, now?: number) => Promise<void>;
  /** Al salir o al vencer la sesión. */
  reset: () => void;
};

const EMPTY_ENTRY: CutoffEntry = {
  data: null,
  notTaken: false,
  failure: null,
  loading: false,
  requestedAt: null,
};

const emptyEntries = () =>
  Object.fromEntries(LEADERBOARD_CUTOFFS.map((cutoff) => [cutoff, EMPTY_ENTRY])) as Record<
    LeaderboardCutoff,
    CutoffEntry
  >;

/** Sube con cada `reset`: la respuesta de una sesión anterior se descarta. */
let generation = 0;

const isNotFound = (failure: ApiFailure) => failure.kind === 'api' && failure.code === 'not_found';

/** Ranking (P8). Guarda cada corte por separado: al cambiar de corte se ve lo último que se tenía. */
export const useLeaderboardStore = create<LeaderboardState>((set, get) => {
  const patch = (cutoff: LeaderboardCutoff, change: Partial<CutoffEntry>) =>
    set((state) => ({
      entries: { ...state.entries, [cutoff]: { ...state.entries[cutoff], ...change } },
    }));

  return {
    selected: 'live',
    entries: emptyEntries(),
    select: (selected) => set({ selected }),
    load: async (cutoff, fetchCutoff, now = Date.now()) => {
      if (get().entries[cutoff].loading) return;
      const mine = generation;
      patch(cutoff, { loading: true, requestedAt: now });
      const result = await fetchCutoff(cutoff);
      if (mine !== generation) return;
      if (result.ok) {
        patch(cutoff, { loading: false, data: result.data, notTaken: false, failure: null });
      } else if (isNotFound(result.failure)) {
        patch(cutoff, { loading: false, data: null, notTaken: true, failure: null });
      } else if (result.failure.kind === 'aborted') {
        patch(cutoff, { loading: false });
      } else {
        patch(cutoff, { loading: false, failure: result.failure });
      }
    },
    reset: () => {
      generation += 1;
      set({ selected: 'live', entries: emptyEntries() });
    },
  };
});
