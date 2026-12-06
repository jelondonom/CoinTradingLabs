import type { AccountServerMessage } from '@coin/shared';
import { describe, expect, it } from 'vitest';
import { MemoryAccountEvents } from './account-events.js';

const pong = (ts: number): AccountServerMessage => ({ type: 'pong', ts });

describe('MemoryAccountEvents', () => {
  it('entrega los mensajes en orden solo a los sockets de esa cuenta', () => {
    const events = new MemoryAccountEvents();
    const a: AccountServerMessage[] = [];
    const b: AccountServerMessage[] = [];
    events.subscribe('cuenta-a', (message) => a.push(message));
    events.subscribe('cuenta-b', (message) => b.push(message));

    events.publish('cuenta-a', [pong(1), pong(2), pong(3)]);

    expect(a).toEqual([pong(1), pong(2), pong(3)]);
    expect(b).toEqual([]);
  });

  it('dejar de escuchar no deja oyentes colgados, ni de cuentas ni de sesiones', () => {
    const events = new MemoryAccountEvents();
    const received: AccountServerMessage[] = [];
    const stopA = events.subscribe('cuenta-a', (message) => received.push(message));
    const stopB = events.subscribe('cuenta-a', () => {});
    const stopRevoke = events.onRevoke('huella', () => {});
    expect(events.listenerCount()).toBe(3);

    stopA();
    events.publish('cuenta-a', [pong(1)]);
    expect(received).toEqual([]);
    stopB();
    stopRevoke();
    expect(events.listenerCount()).toBe(0);
  });

  it('revoke avisa solo a los sockets de esa sesión, aunque uno deje de escuchar al recibirlo', () => {
    const events = new MemoryAccountEvents();
    const closed: string[] = [];
    const stop = events.onRevoke('huella-1', () => {
      closed.push('primero');
      stop();
    });
    events.onRevoke('huella-1', () => closed.push('segundo'));
    events.onRevoke('huella-2', () => closed.push('otra sesión'));

    events.revoke('huella-1');

    expect(closed).toEqual(['primero', 'segundo']);
  });

  it('un oyente que lanza no deja sin el mensaje a los demás y el error se reporta', () => {
    const errors: unknown[] = [];
    const events = new MemoryAccountEvents((error) => errors.push(error));
    const received: AccountServerMessage[] = [];
    events.subscribe('cuenta-a', () => {
      throw new Error('socket roto');
    });
    events.subscribe('cuenta-a', (message) => received.push(message));

    events.publish('cuenta-a', [pong(1), pong(2)]);

    expect(received).toEqual([pong(1), pong(2)]);
    expect(errors).toHaveLength(2);
  });

  it('hasListeners dice si alguien escucha la cuenta', () => {
    const events = new MemoryAccountEvents();
    expect(events.hasListeners('cuenta-a')).toBe(false);
    const stop = events.subscribe('cuenta-a', () => {});
    expect(events.hasListeners('cuenta-a')).toBe(true);
    expect(events.hasListeners('cuenta-b')).toBe(false);
    stop();
    expect(events.hasListeners('cuenta-a')).toBe(false);
  });
});
