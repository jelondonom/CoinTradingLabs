import type { LeaderboardCutoff } from '@coin/shared';
import { useEffect } from 'react';
import { api } from '../../lib/api/index.js';
import { useLeaderboardStore, type FetchLeaderboard } from '../../stores/leaderboard-store.js';
import { delayOnOpen, nextLiveDelay } from './refresh-policy.js';

export const fetchLeaderboard: FetchLeaderboard = (cutoff) => api.getLeaderboard(cutoff);

/**
 * Pide el corte mientras `active` (vista abierta, con sesión y pestaña del navegador visible):
 * al abrir según `delayOnOpen`, y `live` otra vez cada 30 s más 0 a 5 s al azar. Al cerrar la vista
 * o cambiar de corte se cancela la siguiente vuelta.
 */
export function useRankingRefresh(active: boolean, cutoff: LeaderboardCutoff): void {
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const schedule = (delay: number) => {
      timer = setTimeout(() => void run(), delay);
    };
    const run = async () => {
      await useLeaderboardStore.getState().load(cutoff, fetchLeaderboard);
      if (!stopped && cutoff === 'live') schedule(nextLiveDelay(Math.random()));
    };

    const entry = useLeaderboardStore.getState().entries[cutoff];
    const delay = delayOnOpen(cutoff, entry, Date.now(), Math.random());
    if (delay !== null) schedule(delay);

    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [active, cutoff]);
}
