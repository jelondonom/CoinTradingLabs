import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aBoard } from '../features/leaderboard/test-data.js';
import { t } from '../i18n/index.js';
import type * as ApiModule from '../lib/api/index.js';
import { MINUTE_MS, SPREAD_MS } from '../lib/refresh-each-minute.js';
import { useLeaderboardStore } from '../stores/leaderboard-store.js';
import { useMarketStore } from '../stores/market-store.js';
import { useSessionStore } from '../stores/session-store.js';
import { mount } from '../testing/fake-dom.js';
import { TopBar } from './top-bar.js';

const getLeaderboard = vi.hoisted(() => vi.fn());
vi.mock('../lib/api/index.js', async (importActual) => ({
  ...(await importActual<typeof ApiModule>()),
  api: { getLeaderboard },
}));

let page: Awaited<ReturnType<typeof mount>>;
const rank = () => page.byTestId('account-rank')!;

beforeEach(() => {
  vi.useFakeTimers();
  getLeaderboard.mockReset();
  getLeaderboard.mockResolvedValue({ ok: true, status: 200, data: aBoard([1, 2, 3], 128) });
  useLeaderboardStore.setState(useLeaderboardStore.getInitialState(), true);
  useMarketStore.setState(useMarketStore.getInitialState(), true);
  useSessionStore.setState({ status: 'authenticated' });
});

afterEach(async () => {
  await page.unmount();
  useSessionStore.setState(useSessionStore.getInitialState(), true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('TopBar', () => {
  it('en escritorio, con sesión: las cifras, el puesto, el tema y Salir', async () => {
    page = await mount(<TopBar isDesktop />);
    expect(page.testIds()).toEqual([
      'connection-status',
      'account-balance',
      'account-equity',
      'account-realized-pnl',
      'account-rank',
      'theme-toggle',
      'logout',
    ]);
  });

  it('en celular, con sesión: solo el patrimonio y el tema; no pide el ranking', async () => {
    page = await mount(<TopBar isDesktop={false} />);
    expect(page.testIds()).toEqual(['connection-status', 'account-equity', 'theme-toggle']);
    expect(getLeaderboard).not.toHaveBeenCalled();
  });

  it('sin sesión: el saldo inicial, sin puesto ni Salir', async () => {
    useSessionStore.setState({ status: 'anonymous' });
    page = await mount(<TopBar isDesktop />);
    expect(page.testIds()).toEqual(['connection-status', 'theme-toggle']);
    expect(page.text()).toContain(t('account.initialBalance'));
    expect(getLeaderboard).not.toHaveBeenCalled();
  });

  it('el puesto es el que manda el servidor, sin "#", y se pide una vez por minuto', async () => {
    page = await mount(<TopBar isDesktop />);
    expect(getLeaderboard).toHaveBeenCalledTimes(1);
    expect(getLeaderboard).toHaveBeenCalledWith('live');
    expect(rank().textContent).toBe('128');
    expect(rank().attributes.get('data-value')).toBe('128');

    getLeaderboard.mockResolvedValue({ ok: true, status: 200, data: aBoard([1, 2, 3], 2) });
    await act(async () => vi.advanceTimersByTimeAsync(MINUTE_MS + SPREAD_MS));
    expect(getLeaderboard).toHaveBeenCalledTimes(2);
    expect(rank().textContent).toBe('2');
  });

  it('sin puesto, una raya; si el siguiente pedido falla, queda el último', async () => {
    getLeaderboard.mockResolvedValue({ ok: true, status: 200, data: aBoard([1], null) });
    page = await mount(<TopBar isDesktop />);
    expect(rank().textContent).toBe('—');
    expect(rank().attributes.has('data-value')).toBe(false);

    getLeaderboard.mockResolvedValue({ ok: true, status: 200, data: aBoard([1], 40) });
    await act(async () => vi.advanceTimersByTimeAsync(MINUTE_MS + SPREAD_MS));
    getLeaderboard.mockResolvedValue({
      ok: false,
      failure: { kind: 'network', reason: 'offline' },
    });
    await act(async () => vi.advanceTimersByTimeAsync(MINUTE_MS + SPREAD_MS));
    expect(getLeaderboard).toHaveBeenCalledTimes(3);
    expect(rank().textContent).toBe('40');
  });

  it('la conexión se dice con texto en los tres estados', async () => {
    page = await mount(<TopBar isDesktop />);
    for (const connection of ['connecting', 'live', 'reconnecting'] as const) {
      await act(async () => useMarketStore.getState().setConnection(connection));
      const status = page.byTestId('connection-status')!;
      expect(status.attributes.get('data-state')).toBe(connection);
      expect(status.textContent).toBe(t(`connection.${connection}`));
    }
  });
});
