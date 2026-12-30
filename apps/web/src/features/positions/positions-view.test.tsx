import type { Order } from '@coin/shared';
import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ApiResult } from '../../lib/api/api-client.js';
import { useAccountStore } from '../../stores/account-store.js';
import { useMarketStore } from '../../stores/market-store.js';
import { useSessionStore } from '../../stores/session-store.js';
import { useUiStore } from '../../stores/ui-store.js';
import { aPosition } from '../../testing/a-position.js';
import { mount } from '../../testing/fake-dom.js';
import { PositionsView } from './positions-view.js';

const closePosition = vi.hoisted(() => vi.fn<() => Promise<ApiResult<Order>>>());
vi.mock('../../lib/api/index.js', () => ({ api: { closePosition } }));

let page: Awaited<ReturnType<typeof mount>>;

beforeEach(async () => {
  useSessionStore.setState({ status: 'authenticated' });
  useAccountStore.setState({ positions: [aPosition()] });
  useMarketStore.setState({ connection: 'live' });
  useMarketStore
    .getState()
    .applyTicks([{ symbol: 'BTCUSD', bid: 47_000, ask: 47_001, last: 47_000, ts: Date.now() }]);
  page = await mount(<PositionsView isDesktop />);
});

afterEach(async () => {
  await page.unmount();
  useSessionStore.setState(useSessionStore.getInitialState(), true);
  useAccountStore.setState(useAccountStore.getInitialState(), true);
  useMarketStore.setState(useMarketStore.getInitialState(), true);
  useUiStore.setState(useUiStore.getInitialState(), true);
  vi.unstubAllGlobals();
});

it('si el cierre falla con la gráfica ampliada, la gráfica se reduce y se ve el aviso', async () => {
  let answer: (result: ApiResult<Order>) => void = () => undefined;
  closePosition.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  await page.pressTestId('position-close-BTCUSD');
  await page.pressTestId('position-confirm');
  await act(async () => useUiStore.setState({ chartExpanded: true }));
  await act(async () => answer({ ok: false, failure: { kind: 'network', reason: 'timeout' } }));
  expect(page.byTestId('position-result')?.attributes.get('data-state')).toBe('error');
  expect(useUiStore.getState().chartExpanded).toBe(false);
});
