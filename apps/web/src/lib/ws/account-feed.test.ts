import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useAccountStore } from '../../stores/account-store.js';
import { aPosition } from '../../testing/a-position.js';
import { anAccount } from '../../testing/an-account.js';
import { FakeSocket } from '../../testing/fake-socket.js';
import { checkAccountFeed, startAccountFeed, stopAccountFeed } from './account-feed.js';

let sockets: FakeSocket[];

beforeEach(() => {
  vi.useFakeTimers();
  sockets = [];
  vi.stubGlobal('window', { location: { protocol: 'https:', host: 'test' } });
  vi.stubGlobal(
    'WebSocket',
    class extends FakeSocket {
      constructor(readonly url: string) {
        super();
        sockets.push(this);
      }
    },
  );
});

afterEach(() => {
  stopAccountFeed();
  useAccountStore.setState(useAccountStore.getInitialState(), true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('tras una orden, si la conexión está muerta, la compra llega por otra (DEF-015)', () => {
  const snapshot = { type: 'account.snapshot', account: anAccount(), positions: [], orders: [] };
  startAccountFeed();
  sockets[0]!.open();
  sockets[0]!.receive(snapshot);
  sockets[0]!.silent = true;
  checkAccountFeed();
  vi.advanceTimersByTime(5_500);
  expect(sockets).toHaveLength(2);
  sockets[1]!.open();
  sockets[1]!.receive({ ...snapshot, positions: [aPosition()] });
  expect(useAccountStore.getState()).toMatchObject({
    connection: 'open',
    positions: [aPosition()],
  });
});

it('sin conexión de cuenta, revisar no hace nada', () => {
  startAccountFeed()();
  checkAccountFeed();
  vi.advanceTimersByTime(60_000);
  expect(sockets).toHaveLength(1);
  expect(sockets[0]!.sent).toEqual([]);
});
