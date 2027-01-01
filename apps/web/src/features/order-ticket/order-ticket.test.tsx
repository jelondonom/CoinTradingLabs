import type { Order, PlaceOrderRequest } from '@coin/shared';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoreApi } from 'zustand';
import { TICKET_SECTION_ID } from '../../components/go-to-ticket.js';
import { t } from '../../i18n/index.js';
import type { ApiResult } from '../../lib/api/api-client.js';
import { useAccountStore } from '../../stores/account-store.js';
import { useMarketStore } from '../../stores/market-store.js';
import { useSessionStore } from '../../stores/session-store.js';
import { useUiStore } from '../../stores/ui-store.js';
import { aPosition } from '../../testing/a-position.js';
import { anAccount } from '../../testing/an-account.js';
import { mount } from '../../testing/fake-dom.js';
import { OrderTicket } from './order-ticket.js';

const placeOrder = vi.hoisted(() =>
  vi.fn<(order: PlaceOrderRequest) => Promise<ApiResult<Order>>>(),
);
vi.mock('../../lib/api/index.js', () => ({ api: { placeOrder } }));
const checkAccountFeed = vi.hoisted(() => vi.fn());
vi.mock('../../lib/ws/account-feed.js', () => ({ checkAccountFeed }));

const BID = 47_166.97;
const ASK = 47_166.98;
const BUY = `${t('ticket.buy')}47.166,98`;
const SELL = `${t('ticket.sell')}47.166,97`;

/** La respuesta del servidor a una orden ejecutada. */
const filled = ({ symbol, side, clientOrderId }: PlaceOrderRequest): ApiResult<Order> => ({
  ok: true,
  status: 201,
  data: {
    id: '6f9c1d2e-0000-4000-8000-000000000201',
    accountId: '6f9c1d2e-0000-4000-8000-000000000001',
    clientOrderId,
    symbol,
    side,
    type: 'market',
    quantity: 0.0212,
    amountUsd: 1000,
    status: 'filled',
    filledPrice: ASK,
    rejectReason: null,
    trigger: null,
    triggerPrice: null,
    createdAt: 1,
    filledAt: 1,
  },
});

let page: Awaited<ReturnType<typeof mount>>;
const attribute = (testId: string, name: string) => page.byTestId(testId)?.attributes.get(name);
const text = (testId: string) => page.byTestId(testId)?.textContent;
const isDisabled = (testId: string) => page.byTestId(testId)?.disabled;
const show = async (isDesktop = false) => {
  page = await mount(
    <section id={TICKET_SECTION_ID}>
      <OrderTicket isDesktop={isDesktop} />
    </section>,
  );
};

function reset<State>(store: StoreApi<State>) {
  store.setState(store.getInitialState(), true);
}

beforeEach(() => {
  placeOrder.mockReset();
  checkAccountFeed.mockReset();
  useSessionStore.setState({ status: 'authenticated' });
  useAccountStore.setState({ account: anAccount({ balance: 5000 }) });
  useMarketStore.setState({ connection: 'live' });
  useMarketStore
    .getState()
    .applyTicks([{ symbol: 'BTCUSD', bid: BID, ask: ASK, last: BID, ts: Date.now() }]);
});

afterEach(async () => {
  await page.unmount();
  reset(useSessionStore);
  reset(useAccountStore);
  reset(useMarketStore);
  reset(useUiStore);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('OrderTicket: la línea bajo el monto', () => {
  it('listo: cuánto se recibe y cuánto hay disponible', async () => {
    await show();
    expect(attribute('ticket-status', 'data-state')).toBe('ready');
    expect(text('ticket-status')).toContain('5.000,00');
    expect(attribute('ticket-estimate', 'data-value')).toBe('0.0212');
    expect(text('ticket-estimate')).toBe('≈ 0,02120 BTCUSD');
  });

  it('un monto mayor que lo disponible avisa, pero no bloquea: decide el servidor', async () => {
    useAccountStore.setState({ account: anAccount({ balance: 500 }) });
    await show();
    expect(text('ticket-status')).toContain('No te alcanza');
    expect(attribute('ticket-status', 'data-state')).toBe('ready');
    expect(isDisabled('ticket-buy')).toBe(false);
  });

  it('sin conexión sale el motivo en lugar de la estimación, y no deja operar', async () => {
    useMarketStore.setState({ connection: 'reconnecting' });
    await show();
    expect(text('ticket-status')).toBe(t('ticket.offline'));
    expect(text('ticket-estimate')).toBe('');
    expect(attribute('ticket-estimate', 'data-value')).toBeUndefined();
    for (const testId of ['ticket-buy', 'ticket-sell']) expect(isDisabled(testId)).toBe(true);
  });

  it('un invitado ve cuánto recibiría y el botón para ingresar', async () => {
    useSessionStore.setState({ status: 'anonymous' });
    useAccountStore.setState({ account: null });
    await show();
    expect(attribute('ticket-status', 'data-state')).toBe('no-session');
    expect(attribute('ticket-estimate', 'data-value')).toBe('0.0212');
    expect(text('ticket-login')).toBe(t('ticket.login'));
    expect(isDisabled('ticket-buy')).toBe(true);
    // Todavía no se sabe qué tiene: el botón dice el precio.
    expect(text('ticket-sell')).toBe(SELL);
  });

  it('bajo el mínimo, el motivo es el error del campo y se anuncia una sola vez', async () => {
    // A este precio, 1.000 USD no compran ni la cantidad más pequeña.
    const price = 1e12;
    useMarketStore
      .getState()
      .applyTicks([{ symbol: 'BTCUSD', bid: price, ask: price, last: price, ts: Date.now() }]);
    await show();
    expect(attribute('ticket-status', 'data-state')).toBe('below-minimum');
    expect(attribute('ticket-amount', 'aria-invalid')).toBe('true');
    expect(page.testIds().filter((id) => id === 'ticket-status')).toHaveLength(1);
    expect(page.text().split('El monto mínimo por orden')).toHaveLength(2);
  });
});

describe('OrderTicket: Vender', () => {
  it('sin posición está desactivado y dice por qué en el mismo botón', async () => {
    await show();
    expect(isDisabled('ticket-sell')).toBe(true);
    expect(text('ticket-sell')).toBe(`${t('ticket.sell')}No tienes BTCUSD`);
  });

  it('con posición, la confirmación dice cuánto se tiene', async () => {
    useAccountStore.setState({ positions: [aPosition()] });
    await show();
    expect(page.text()).not.toContain('Tienes');
    await page.press(SELL);
    expect(page.text()).toContain('Tienes 0,02120 BTCUSD');
  });
});

describe('OrderTicket: el envío', () => {
  for (const [name, isDesktop] of [
    ['celular', false],
    ['escritorio', true],
  ] as const) {
    it(`en ${name}, Comprar conserva el foco mientras envía y no acepta otro toque`, async () => {
      let answer: (result: ApiResult<Order>) => void = () => undefined;
      placeOrder.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      await show(isDesktop);
      await page.press(BUY);
      await page.press(t('ticket.confirmBuy'));

      expect(attribute('ticket-status', 'data-state')).toBe('sending');
      expect(attribute('ticket-buy', 'aria-disabled')).toBe('true');
      expect(isDisabled('ticket-buy')).toBe(false);
      expect(isDisabled('ticket-sell')).toBe(true);
      expect(page.focusedTestId()).toBe('ticket-buy');
      // El monto a la vista sigue siendo el de la orden: es el que repetiría "Reintentar".
      await page.press('5.000');
      expect(attribute('ticket-quick-1000', 'aria-pressed')).toBe('true');
      await page.press(`${BUY}${t('ticket.sendingButton')}`);
      expect(page.byTestId('ticket-confirm')).toBeUndefined();

      await act(async () => answer(filled(placeOrder.mock.calls[0]![0])));
      expect(attribute('ticket-result', 'data-state')).toBe('success');
      expect(attribute('ticket-buy', 'aria-disabled')).toBeUndefined();
      expect(page.focusedTestId()).toBe('ticket-buy');
      expect(placeOrder).toHaveBeenCalledTimes(1);
    });
  }

  it('el segundo clic de un doble clic en Comprar o en Cancelar no llega a la página', async () => {
    /** Si la página recibe el segundo clic de un doble clic. */
    const secondClick = () => {
      const event = new Event('click', { cancelable: true });
      Object.defineProperty(event, 'detail', { value: 2 });
      document.dispatchEvent(event);
      return !event.defaultPrevented;
    };
    await show();
    expect(secondClick()).toBe(true);
    await page.press(BUY);
    expect(secondClick()).toBe(false);
    document.dispatchEvent(new Event('click'));
    expect(secondClick()).toBe(true);
    await page.press(t('ticket.cancel'));
    expect(secondClick()).toBe(false);
  });

  it('ocultar la columna de escritorio cancela la confirmación y conserva el monto', async () => {
    await show(true);
    await page.press('5.000');
    await page.press(BUY);
    expect(page.byTestId('ticket-confirm')).toBeDefined();
    await act(async () => useUiStore.getState().toggleSide());
    expect(page.byTestId('ticket-confirm')).toBeUndefined();
    expect(attribute('ticket-quick-5000', 'aria-pressed')).toBe('true');
    expect(placeOrder).not.toHaveBeenCalled();
  });

  it('si la orden falla con la columna oculta, la columna vuelve; si sale bien, no', async () => {
    const hide = async () => act(async () => useUiStore.setState({ sideOpen: false }));
    let answer: (result: ApiResult<Order>) => void = () => undefined;
    placeOrder.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await show(true);
    await page.press(BUY);
    await page.press(t('ticket.confirmBuy'));
    await hide();
    await act(async () => answer(filled(placeOrder.mock.calls[0]![0])));
    expect(useUiStore.getState().sideOpen).toBe(false);

    await act(async () => useUiStore.setState({ sideOpen: true }));
    await page.press(BUY);
    await page.press(t('ticket.confirmBuy'));
    await hide();
    await act(async () => answer({ ok: false, failure: { kind: 'network', reason: 'timeout' } }));
    expect(attribute('ticket-result', 'data-state')).toBe('error');
    expect(useUiStore.getState().sideOpen).toBe(true);
  });

  it('si la orden falla con la gráfica ampliada, la gráfica se reduce; si sale bien, no', async () => {
    const expanded = () => useUiStore.getState().chartExpanded;
    let answer: (result: ApiResult<Order>) => void = () => undefined;
    placeOrder.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await show(true);
    await page.press(BUY);
    await page.press(t('ticket.confirmBuy'));
    await act(async () => useUiStore.setState({ chartExpanded: true }));
    await act(async () => answer(filled(placeOrder.mock.calls[0]![0])));
    expect(expanded()).toBe(true);

    await page.press(BUY);
    await page.press(t('ticket.confirmBuy'));
    await act(async () => answer({ ok: false, failure: { kind: 'network', reason: 'timeout' } }));
    expect(attribute('ticket-result', 'data-state')).toBe('error');
    expect(expanded()).toBe(false);
  });

  it('si al terminar Vender queda desactivado, el foco pasa al monto', async () => {
    useAccountStore.setState({ positions: [aPosition()] });
    placeOrder.mockImplementation(async (order) => {
      useAccountStore.setState({ positions: [] });
      return filled(order);
    });
    await show();
    await page.press(SELL);
    await page.press(t('ticket.confirmSell'));
    expect(isDisabled('ticket-sell')).toBe(true);
    expect(page.focusedTestId()).toBe('ticket-amount');
  });

  it('con la respuesta, revisa la conexión que trae la posición y el saldo (DEF-015)', async () => {
    let answer: (result: ApiResult<Order>) => void = () => undefined;
    placeOrder.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await show();
    await page.press(BUY);
    await page.press(t('ticket.confirmBuy'));
    expect(checkAccountFeed).not.toHaveBeenCalled();
    await act(async () => answer(filled(placeOrder.mock.calls[0]![0])));
    expect(checkAccountFeed).toHaveBeenCalledTimes(1);
  });

  it('el resultado se quita con la X, y el foco pasa al ticket', async () => {
    placeOrder.mockImplementation(async (order) => filled(order));
    await show();
    await page.press(BUY);
    await page.press(t('ticket.confirmBuy'));
    expect(text('ticket-result')).toContain(t('ticket.boughtTitle'));
    await page.press(t('ticket.closeResult'));
    expect(page.byTestId('ticket-result')).toBeUndefined();
    expect(page.focusedId()).toBe(TICKET_SECTION_ID);
  });

  it('si no se sabe si llegó, el error queda y "Reintentar" usa el mismo clientOrderId', async () => {
    placeOrder.mockResolvedValueOnce({
      ok: false,
      failure: { kind: 'network', reason: 'timeout' },
    });
    placeOrder.mockImplementation(async (order) => filled(order));
    await show();
    await page.press(BUY);
    await page.press(t('ticket.confirmBuy'));
    expect(attribute('ticket-result', 'data-state')).toBe('error');
    await page.press(t('ticket.retry'));
    expect(attribute('ticket-result', 'data-state')).toBe('success');
    expect(page.focusedTestId()).toBe('ticket-buy');
    const [first, second] = placeOrder.mock.calls.map(([order]) => order);
    expect(second).toEqual(first);
  });

  it('un resultado bueno se borra solo a los 6 s; si el foco estaba en la X, pasa al ticket', async () => {
    placeOrder.mockImplementation(async (order) => filled(order));
    await show();
    vi.useFakeTimers();
    await page.press(BUY);
    await page.press(t('ticket.confirmBuy'));
    page.byLabel(t('ticket.closeResult'))?.focus();
    await act(async () => vi.advanceTimersByTime(6_000));
    expect(page.byTestId('ticket-result')).toBeUndefined();
    expect(page.focusedId()).toBe(TICKET_SECTION_ID);
  });
});
