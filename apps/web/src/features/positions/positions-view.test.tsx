import { MIN_ORDER_USD, type Order, type PlaceOrderRequest } from '@coin/shared';
import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { t } from '../../i18n/index.js';
import type { ApiResult } from '../../lib/api/api-client.js';
import { formatMoney } from '../../lib/format.js';
import { useAccountStore } from '../../stores/account-store.js';
import { useMarketStore } from '../../stores/market-store.js';
import { useSessionStore } from '../../stores/session-store.js';
import { useUiStore } from '../../stores/ui-store.js';
import { aPosition } from '../../testing/a-position.js';
import { mount } from '../../testing/fake-dom.js';
import { PositionsView } from './positions-view.js';
import { anOrder } from './test-data.js';

const closePosition = vi.hoisted(() => vi.fn<() => Promise<ApiResult<Order>>>());
const placeOrder = vi.hoisted(() =>
  vi.fn<(order: PlaceOrderRequest) => Promise<ApiResult<Order>>>(),
);
vi.mock('../../lib/api/index.js', () => ({ api: { closePosition, placeOrder } }));
const checkAccountFeed = vi.hoisted(() => vi.fn());
vi.mock('../../lib/ws/account-feed.js', () => ({ checkAccountFeed }));

let page: Awaited<ReturnType<typeof mount>>;

const setBid = (bid: number) =>
  useMarketStore
    .getState()
    .applyTicks([{ symbol: 'BTCUSD', bid, ask: bid + 1, last: bid, ts: Date.now() }]);

beforeEach(async () => {
  closePosition.mockReset();
  placeOrder.mockReset();
  useSessionStore.setState({ status: 'authenticated' });
  useAccountStore.setState({ positions: [aPosition()] });
  useMarketStore.setState({ connection: 'live' });
  setBid(47_000);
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

/** Las partes marcadas: siempre tiene que haber una sola. */
const markedParts = () =>
  [25, 50, 75, 100].filter(
    (part) => page.byTestId(`position-part-${part}`)?.attributes.get('aria-pressed') === 'true',
  );

it('al abrir está marcado "Todo", aunque antes se haya elegido una parte (G18)', async () => {
  await page.pressTestId('position-close-BTCUSD');
  expect(markedParts()).toEqual([100]);
  await page.pressTestId('position-part-25');
  expect(markedParts()).toEqual([25]);
  await page.pressTestId('position-cancel');
  await page.pressTestId('position-close-BTCUSD');
  expect(markedParts()).toEqual([100]);
  expect(page.focusedTestId()).toBe('position-confirm');

  // También al pasar de una fila a otra sin cancelar.
  await act(async () =>
    useAccountStore.setState({
      positions: [aPosition(), aPosition({ id: 'p-aapl', symbol: 'AAPL' })],
    }),
  );
  await page.pressTestId('position-part-25');
  await page.pressTestId('position-close-AAPL');
  expect(markedParts()).toEqual([100]);
});

it('vender la mitad es una venta por su monto: la posición no se cierra (DEF-020)', async () => {
  placeOrder.mockImplementation(async (order) => ({
    ok: true,
    status: 201,
    data: anOrder({ ...order, quantity: 0.0106, filledPrice: 47_000 }),
  }));
  await page.pressTestId('position-close-BTCUSD');
  await page.pressTestId('position-part-50');
  await page.pressTestId('position-confirm');
  expect(closePosition).not.toHaveBeenCalled();
  // 0,0106 × 47.000 = 498,20, y el margen de media unidad.
  expect(placeOrder.mock.calls).toMatchObject([
    [{ symbol: 'BTCUSD', side: 'sell', type: 'market', amountUsd: 498.44 }],
  ]);
  expect(page.byTestId('position-result')?.attributes.get('data-state')).toBe('success');
  expect(page.byTestId('position-result')?.textContent).toContain(t('ticket.soldTitle'));
  expect(page.byTestId('position-close-BTCUSD')).toBeDefined();
});

it('"Reintentar" una parte repite la misma orden, aunque el precio ya sea otro', async () => {
  placeOrder.mockResolvedValue(TIMEOUT);
  await page.pressTestId('position-close-BTCUSD');
  await page.pressTestId('position-part-50');
  await page.pressTestId('position-confirm');
  // La venta sí había llegado: la posición ya es la mitad, pero se reintenta lo que se confirmó.
  await act(async () => {
    setBid(48_000);
    useAccountStore.setState({ positions: [aPosition({ quantity: 0.0106 })] });
  });
  let answer: (result: ApiResult<Order>) => void = () => undefined;
  placeOrder.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  await page.press(t('ticket.retry'));
  expect(placeOrder).toHaveBeenCalledTimes(2);
  expect(placeOrder.mock.calls[1]).toEqual(placeOrder.mock.calls[0]);
  expect(page.text()).toContain('Vendes 0,01060 y recibes ≈ 498,20');
  await act(async () => answer(TIMEOUT));
});

it('mientras envía una parte, no se puede cambiar', async () => {
  let answer: (result: ApiResult<Order>) => void = () => undefined;
  placeOrder.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  await page.pressTestId('position-close-BTCUSD');
  await page.pressTestId('position-part-50');
  await page.pressTestId('position-confirm');
  await page.pressTestId('position-part-25');
  expect(markedParts()).toEqual([50]);
  await act(async () => answer(TIMEOUT));
});

it('una parte de menos del mínimo no se puede confirmar, y "Todo" sí (D-31)', async () => {
  const minimum = t('errors.belowMinimum', { min: formatMoney(MIN_ORDER_USD) });
  // 0,0004 × 47.000 = 18,80: la mitad son 9,40.
  await act(async () => useAccountStore.setState({ positions: [aPosition({ quantity: 0.0004 })] }));
  await page.pressTestId('position-close-BTCUSD');
  expect(page.byTestId('position-confirm')?.disabled).toBe(false);
  await page.pressTestId('position-part-50');
  expect(page.byTestId('position-confirm')?.disabled).toBe(true);
  expect(page.text()).toContain(minimum);
  await page.pressTestId('position-part-100');
  expect(page.byTestId('position-confirm')?.disabled).toBe(false);
  expect(page.text()).not.toContain(minimum);
});
