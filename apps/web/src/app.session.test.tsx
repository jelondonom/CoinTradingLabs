import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useAccountFeed } from './app.js';
import { useSessionStore } from './stores/session-store.js';
import { useUiStore } from './stores/ui-store.js';
import { mount } from './testing/fake-dom.js';

const feed = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn() }));
vi.mock('./lib/ws/account-feed.js', () => ({
  startAccountFeed: feed.start.mockReturnValue(feed.stop),
  stopAccountFeed: vi.fn(),
}));

function Probe() {
  useAccountFeed();
  return null;
}

let page: Awaited<ReturnType<typeof mount>>;
const session = (status: 'authenticated' | 'anonymous') =>
  act(async () => useSessionStore.setState({ status }));

beforeEach(async () => {
  useUiStore.setState(useUiStore.getInitialState(), true);
  page = await mount(<Probe />);
});

afterEach(async () => {
  await page.unmount();
  useSessionStore.setState(useSessionStore.getInitialState(), true);
  vi.unstubAllGlobals();
});

it('quien sale desde "Cuenta" vuelve a entrar en la terminal, donde está el ticket', async () => {
  await session('authenticated');
  expect(feed.start).toHaveBeenCalledTimes(1);
  useUiStore.getState().setNav('account');
  await session('anonymous');
  expect(feed.stop).toHaveBeenCalledTimes(1);
  await session('authenticated');
  expect(useUiStore.getState().nav).toBe('terminal');
});

it('quien entra después de otro ve la columna derecha, con la lista y el ticket', async () => {
  await session('authenticated');
  useUiStore.getState().setSideTab('ranking');
  useUiStore.getState().toggleSide();
  await session('anonymous');
  expect(useUiStore.getState()).toMatchObject({ sideOpen: true, sideTab: 'watchlist' });
});

it('quien entra después de otro ve el ticket, aunque la gráfica quedara ampliada', async () => {
  await session('authenticated');
  useUiStore.getState().toggleChart();
  await session('anonymous');
  expect(useUiStore.getState().chartExpanded).toBe(false);
});

it('entrar no cambia la sección', async () => {
  useUiStore.getState().setNav('ranking');
  await session('authenticated');
  expect(useUiStore.getState().nav).toBe('ranking');
});
