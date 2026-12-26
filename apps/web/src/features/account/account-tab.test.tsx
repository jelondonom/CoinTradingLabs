import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../i18n/index.js';
import type * as ApiModule from '../../lib/api/index.js';
import { useAccountStore } from '../../stores/account-store.js';
import { useLeaderboardStore } from '../../stores/leaderboard-store.js';
import { anAccount } from '../../testing/an-account.js';
import { mount } from '../../testing/fake-dom.js';
import { aBoard } from '../leaderboard/test-data.js';
import { AccountTab } from './account-tab.js';

const getLeaderboard = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api/index.js', async (importActual) => ({
  ...(await importActual<typeof ApiModule>()),
  api: { getLeaderboard },
}));

let page: Awaited<ReturnType<typeof mount>>;

beforeEach(() => {
  getLeaderboard.mockResolvedValue({ ok: true, status: 200, data: aBoard([1, 2, 3], 128) });
  useLeaderboardStore.setState(useLeaderboardStore.getInitialState(), true);
  useAccountStore.setState({ ...useAccountStore.getInitialState(), account: anAccount() }, true);
});

afterEach(async () => {
  await page.unmount();
  useAccountStore.setState(useAccountStore.getInitialState(), true);
  vi.unstubAllGlobals();
});

describe('AccountTab', () => {
  it('con sesión: las cifras, el puesto y Salir', async () => {
    page = await mount(<AccountTab status="authenticated" />);
    expect(page.testIds()).toEqual([
      'account-balance',
      'account-unrealized-pnl',
      'account-realized-pnl',
      'account-rank',
      'logout',
    ]);
    expect(page.byTestId('account-rank')!.textContent).toBe('128');
    expect(page.byTestId('account-unrealized-pnl')!.attributes.get('data-value')).toBe('0');
  });

  it('lo ganado o perdido desde el saldo inicial, con el % cortado como en el ranking', async () => {
    const since = `${t('account.sinceStart')}: `;
    page = await mount(<AccountTab status="authenticated" />);
    // 0,18901 %: redondeado sería 0,19.
    expect(page.text()).toContain(`${since}▲ +189,01\u00a0USD (+0,18\u00a0%)`);
    await page.unmount();

    useAccountStore.setState({ account: anAccount({ balance: 99_995 }) });
    page = await mount(<AccountTab status="authenticated" />);
    expect(page.text()).toContain(`${since}▼ −5,00\u00a0USD (−0,01\u00a0%)`);
  });

  it('mientras llega la cuenta, rayas y no ceros', async () => {
    useAccountStore.setState({ account: null });
    page = await mount(<AccountTab status="authenticated" />);
    expect(page.byTestId('account-balance')!.textContent).toBe('—');
    expect(page.text()).not.toMatch(/\d,\d\d/);
  });

  it('solo pide ingresar si el servidor dijo que no hay sesión: sin red no se sabe', async () => {
    for (const status of ['anonymous', 'unknown', 'checking'] as const) {
      page = await mount(<AccountTab status={status} />);
      expect(page.testIds(), status).toEqual([]);
      expect(page.text().includes(t('account.noSession')), status).toBe(status === 'anonymous');
      await page.unmount();
    }
    expect(getLeaderboard).not.toHaveBeenCalled();
  });
});
