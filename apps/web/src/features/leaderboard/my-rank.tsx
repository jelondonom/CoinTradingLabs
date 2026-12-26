import { useEffect } from 'react';
import { t } from '../../i18n/index.js';
import { refreshEachMinute } from '../../lib/refresh-each-minute.js';
import { usePageVisible } from '../../lib/use-page-visible.js';
import { useLeaderboardStore } from '../../stores/leaderboard-store.js';
import { Figure, type FigureLayout } from '../account/figure.js';
import { fetchLeaderboard } from './use-ranking-refresh.js';

/**
 * El puesto propio en el ranking en vivo, tal cual lo manda el servidor. Mientras se vea, lo pide una
 * vez por minuto. Usa el mismo dato que el ranking: los dos muestran siempre el mismo puesto.
 */
export function MyRank({ layout }: { layout: FigureLayout }) {
  const rank = useLeaderboardStore((state) => state.entries.live.data?.me?.rank);
  const visible = usePageVisible();
  useEffect(() => {
    if (!visible) return;
    return refreshEachMinute({
      load: () => void useLeaderboardStore.getState().load('live', fetchLeaderboard),
      requestedAt: () => useLeaderboardStore.getState().entries.live.requestedAt,
    }).stop;
  }, [visible]);
  return (
    <Figure layout={layout} label={t('ranking.colRank')} testId="account-rank" value={rank}>
      {rank ?? '—'}
    </Figure>
  );
}
