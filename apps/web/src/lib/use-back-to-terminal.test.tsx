import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useUiStore } from '../stores/ui-store.js';
import { mount } from '../testing/fake-dom.js';
import { useBackToTerminal } from './use-back-to-terminal.js';

function Probe({ enabled = true }: { enabled?: boolean }) {
  useBackToTerminal(enabled);
  return null;
}

/**
 * El historial de la pestaña. `position` empieza en 0, la página a la que llegó la persona: en -1 ya salió de
 * la app. Como en el navegador, `history.back()` se cumple un momento después.
 */
let position: number;
let entries: unknown[];
let tab: EventTarget;
let page: Awaited<ReturnType<typeof mount>>;

/** La persona toca "Atrás". */
const goBack = () =>
  act(async () => {
    position -= 1;
    tab.dispatchEvent(new Event('popstate'));
  });

async function open(probe = <Probe />, saved: unknown[] = [null]) {
  page = await mount(null);
  entries = saved;
  position = saved.length - 1;
  tab = Object.assign(new EventTarget(), {
    HTMLIFrameElement: class {},
    history: {
      get state() {
        return entries[position];
      },
      pushState(state: unknown) {
        position += 1;
        entries = [...entries.slice(0, position), state];
      },
      back: () => void setTimeout(goBack),
    },
  });
  vi.stubGlobal('window', tab);
  await page.render(probe);
}

const ui = () => useUiStore.getState();
const tap = (action: () => void) => act(async () => action());
const settle = () => act(async () => vi.runAllTimersAsync());

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(async () => {
  await page.unmount();
  useUiStore.setState(useUiStore.getInitialState(), true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each([
  ['Ranking', () => ui().setNav('ranking')],
  ['la gráfica ampliada', () => ui().toggleChart()],
])('desde %s, "Atrás" vuelve a la terminal (DEF-019)', async (_place, leave) => {
  await open();
  await tap(leave);
  await goBack();
  expect(ui()).toMatchObject({ nav: 'terminal', chartExpanded: false });
  expect(position).toBe(0);
});

it('de una sección a otra no se suman entradas', async () => {
  await open();
  await tap(() => ui().setNav('ranking'));
  await tap(() => ui().setNav('markets'));
  await goBack();
  expect(ui().nav).toBe('terminal');
  expect(position).toBe(0);
});

it('quien vuelve sin "Atrás" sale de la app con un solo toque, como siempre', async () => {
  await open();
  await tap(() => ui().setNav('markets'));
  await tap(() => ui().selectSymbol('AAPL'));
  await settle();
  expect(position).toBe(0);
  await goBack();
  expect(position).toBe(-1);
});

it('con toques muy seguidos queda lo último que se tocó', async () => {
  await open();
  await tap(() => ui().setNav('ranking'));
  await tap(() => ui().setNav('terminal'));
  await tap(() => ui().setNav('account'));
  await settle();
  expect(ui().nav).toBe('account');
  await goBack();
  expect(ui().nav).toBe('terminal');
  expect(position).toBe(0);
});

it('al recargar en otra sección se abre la terminal, sin la entrada que quedó', async () => {
  await open(<Probe />, [null, { away: true }]);
  await settle();
  expect(position).toBe(0);
});

it('en escritorio no toca el historial', async () => {
  await open(<Probe enabled={false} />);
  await tap(() => ui().setNav('ranking'));
  expect(entries).toEqual([null]);
});
