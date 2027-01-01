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
const checkAccountFeed = vi.hoisted(() => vi.fn());
vi.mock('../../lib/ws/account-feed.js', () => ({ checkAccountFeed }));

let page: Awaited<ReturnType<typeof mount>>;

beforeEach(async () => {
  useSessionStore.setState({ status: 'authenticated' });
  useAccountStore.setState({ positions: [aPosition()] });
  useMarketStore.setState({ connection: 'live' });
  useMarketStore
    .getState()
    .applyTicks([{ symbol: 'BTCUSD', bid: 47_000, ask: 47_001, last: 47_000, ts: Date.now() }]);
  page = await mount(<PositionsView isDesktop visible />);
});

afterEach(async () => {
  await page.unmount();
  useSessionStore.setState(useSessionStore.getInitialState(), true);
  useAccountStore.setState(useAccountStore.getInitialState(), true);
  useMarketStore.setState(useMarketStore.getInitialState(), true);
  useUiStore.setState(useUiStore.getInitialState(), true);
  vi.unstubAllGlobals();
});

/** Confirma el cierre y devuelve con qué responde el servidor. */
async function confirmClose() {
  let answer: (result: ApiResult<Order>) => void = () => undefined;
  closePosition.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  await page.pressTestId('position-close-BTCUSD');
  await page.pressTestId('position-confirm');
  return (result: ApiResult<Order>) => act(async () => answer(result));
}
const TIMEOUT = { ok: false, failure: { kind: 'network', reason: 'timeout' } } as const;

it('"Cerrar" pasa a ser "Cancelar" en el mismo botón, y cancelar devuelve el foco', async () => {
  const button = page.byTestId('position-close-BTCUSD');
  await page.pressTestId('position-close-BTCUSD');
  expect(page.focusedTestId()).toBe('position-confirm');
  expect(page.byTestId('position-cancel')).toBe(button);
  await page.pressTestId('position-cancel');
  expect(page.byTestId('position-confirm')).toBeUndefined();
  expect(page.focusedTestId()).toBe('position-close-BTCUSD');
});

it('mientras envía, la confirmación sigue y no se puede cancelar', async () => {
  const answer = await confirmClose();
  await page.render(<PositionsView isDesktop visible={false} />);
  expect(page.byTestId('position-confirm')?.textContent).toContain('Cerrando');
  expect(page.byTestId('position-cancel')?.disabled).toBe(true);
  await answer(TIMEOUT);
  expect(page.byTestId('position-confirm')).toBeUndefined();
});

it('con la respuesta, revisa la conexión que quita la fila (DEF-015)', async () => {
  checkAccountFeed.mockReset();
  const answer = await confirmClose();
  expect(checkAccountFeed).not.toHaveBeenCalled();
  await answer(TIMEOUT);
  expect(checkAccountFeed).toHaveBeenCalledTimes(1);
});

it('si la vista se oculta sin confirmar, deja de pedirlo', async () => {
  await page.pressTestId('position-close-BTCUSD');
  await page.render(<PositionsView isDesktop visible={false} />);
  expect(page.byTestId('position-confirm')).toBeUndefined();
});

it('si el cierre falla con la gráfica ampliada o el panel plegado, el aviso vuelve a la vista', async () => {
  const answer = await confirmClose();
  await act(async () =>
    useUiStore.setState({ chartExpanded: true, panelOpen: false, panelTab: 'history' }),
  );
  await answer(TIMEOUT);
  expect(page.byTestId('position-result')?.attributes.get('data-state')).toBe('error');
  expect(useUiStore.getState()).toMatchObject({
    chartExpanded: false,
    panelOpen: true,
    panelTab: 'positions',
  });
});
