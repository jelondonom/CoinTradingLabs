import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeSocket } from '../../testing/fake-socket.js';
import { createLiveSocket, retryDelay, type SocketState } from './live-socket.js';

const PING = { type: 'ping' };

function setup() {
  const sockets: FakeSocket[] = [];
  const states: SocketState[] = [];
  const messages: string[] = [];
  const client = createLiveSocket({
    url: 'ws://test',
    onMessage: (text) => messages.push(text),
    onState: (state) => states.push(state),
    createSocket: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
    random: () => 1,
  });
  return { client, sockets, states, messages };
}

/** Una página con lo mínimo para avisar que se oculta, que vuelve o que recupera la red. */
function fakePage() {
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const win = new EventTarget();
  vi.stubGlobal('document', page);
  vi.stubGlobal('window', win);
  return {
    show(visibilityState: 'visible' | 'hidden') {
      page.visibilityState = visibilityState;
      page.dispatchEvent(new Event('visibilitychange'));
    },
    online: () => win.dispatchEvent(new Event('online')),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('retryDelay', () => {
  it('crece de forma exponencial hasta un tope', () => {
    expect(retryDelay(1, () => 1)).toBe(500);
    expect(retryDelay(3, () => 1)).toBe(2000);
    expect(retryDelay(20, () => 1)).toBe(8000);
  });

  it('aplica variación aleatoria entre la mitad y el total', () => {
    expect(retryDelay(3, () => 0)).toBe(1000);
  });
});

describe('una conexión que calla (DEF-015)', () => {
  it('se cambia por otra en 25 s, sin esperar el aviso de cierre', () => {
    const { sockets, states } = setup();
    sockets[0]!.open();
    vi.advanceTimersByTime(3_000);
    sockets[0]!.receive('{}');
    sockets[0]!.silent = true;
    vi.advanceTimersByTime(19_999);
    expect(states.at(-1)).toBe('open');
    vi.advanceTimersByTime(5_001);
    expect(states.at(-1)).toBe('reconnecting');
    vi.advanceTimersByTime(500);
    sockets[1]!.open();
    expect(states).toEqual(['connecting', 'open', 'reconnecting', 'open']);
  });

  it('si solo no hay novedades, el pong la mantiene', () => {
    const { sockets, states } = setup();
    sockets[0]!.open();
    vi.advanceTimersByTime(10 * 60_000);
    expect(sockets).toHaveLength(1);
    expect(states).toEqual(['connecting', 'open']);
    expect(sockets[0]!.sent.length).toBeGreaterThan(30);
  });

  it('mientras llegan mensajes, no manda ping', () => {
    const { sockets } = setup();
    sockets[0]!.open();
    for (let second = 0; second < 120; second += 1) {
      vi.advanceTimersByTime(1000);
      sockets[0]!.receive('{}');
    }
    expect(sockets[0]!.sent).toEqual([]);
  });

  it('lo que traiga tarde la anterior no cuenta, ni su cierre', () => {
    const { sockets, states, messages } = setup();
    sockets[0]!.open();
    sockets[0]!.silent = true;
    vi.advanceTimersByTime(20_500);
    sockets[1]!.open();
    sockets[0]!.receive('viejo');
    sockets[0]!.onclose?.({ code: 1006 });
    expect(messages).toEqual([]);
    expect(states.at(-1)).toBe('open');
    expect(sockets).toHaveLength(2);
  });

  it('si el reloj del equipo se atrasa, no se queda esperando', () => {
    const { sockets, states } = setup();
    sockets[0]!.open();
    sockets[0]!.silent = true;
    vi.setSystemTime(Date.now() - 3_600_000);
    vi.advanceTimersByTime(5_000);
    expect(states.at(-1)).toBe('reconnecting');
  });
});

describe('una conexión que no abre', () => {
  it('se cambia por otra a los 10 s, cada vez con más espera', () => {
    const { sockets, states } = setup();
    sockets[0]!.silent = true;
    vi.advanceTimersByTime(9_999);
    expect(states).toEqual(['connecting']);
    vi.advanceTimersByTime(1);
    expect(states).toEqual(['connecting', 'reconnecting']);
    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(2);
    sockets[1]!.silent = true;
    vi.advanceTimersByTime(10_000 + 999);
    expect(sockets).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(3);
  });

  it('si abre tarde, cuando ya hay otra, no cuenta', () => {
    const { sockets, states } = setup();
    sockets[0]!.silent = true;
    vi.advanceTimersByTime(10_000);
    sockets[0]!.open();
    expect(states).toEqual(['connecting', 'reconnecting']);
  });
});

describe('check', () => {
  it('si nadie contesta en 5 s, cambia de conexión', () => {
    const { client, sockets, states } = setup();
    sockets[0]!.open();
    sockets[0]!.silent = true;
    client.check();
    expect(sockets[0]!.sent).toEqual([PING]);
    vi.advanceTimersByTime(4_999);
    expect(states.at(-1)).toBe('open');
    vi.advanceTimersByTime(1);
    expect(states.at(-1)).toBe('reconnecting');
  });

  it('preguntar otra vez no alarga la espera', () => {
    const { client, sockets, states } = setup();
    sockets[0]!.open();
    sockets[0]!.silent = true;
    client.check();
    vi.advanceTimersByTime(3_000);
    client.check();
    vi.advanceTimersByTime(2_000);
    expect(states.at(-1)).toBe('reconnecting');
  });

  it('si contesta, no cambia nada', () => {
    const { client, sockets, states } = setup();
    sockets[0]!.open();
    client.check();
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
    expect(states).toEqual(['connecting', 'open']);
  });

  it('si esperaba para reintentar, reintenta ya y una sola vez', () => {
    const { client, sockets } = setup();
    sockets[0]!.close();
    client.check();
    expect(sockets).toHaveLength(2);
    vi.advanceTimersByTime(9_999);
    expect(sockets).toHaveLength(2);
  });

  it('mientras abre, no hace nada: ya tiene su límite', () => {
    const { client, sockets } = setup();
    client.check();
    expect(sockets).toHaveLength(1);
    expect(sockets[0]!.sent).toEqual([]);
  });
});

describe('la página', () => {
  it('al volver de un rato largo, cambia de conexión sin preguntar', () => {
    const page = fakePage();
    const { sockets, states } = setup();
    sockets[0]!.open();
    sockets[0]!.silent = true;
    page.show('hidden');
    // El navegador congela la página: los relojes no corren y la hora sí.
    vi.setSystemTime(Date.now() + 120_000);
    page.show('visible');
    expect(states.at(-1)).toBe('reconnecting');
  });

  it('al volver enseguida o al recuperar la red, pregunta', () => {
    const page = fakePage();
    const { sockets } = setup();
    sockets[0]!.open();
    page.show('hidden');
    expect(sockets[0]!.sent).toEqual([]);
    page.show('visible');
    page.online();
    expect(sockets[0]!.sent).toEqual([PING, PING]);
  });

  it('oculta, el navegador mira una vez por minuto y eso no la da por muerta', () => {
    const page = fakePage();
    const { sockets, states } = setup();
    sockets[0]!.open();
    page.show('hidden');
    for (let minute = 0; minute < 5; minute += 1) {
      vi.setSystemTime(Date.now() + 55_000);
      vi.advanceTimersByTime(5_000);
    }
    expect(states).toEqual(['connecting', 'open']);
    expect(sockets[0]!.sent).toHaveLength(5);
  });

  it('después de close() no escucha más a la página', () => {
    const page = fakePage();
    const { client, sockets } = setup();
    sockets[0]!.open();
    client.close();
    page.show('visible');
    page.online();
    client.check();
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
    expect(sockets[0]!.sent).toEqual([]);
  });
});
