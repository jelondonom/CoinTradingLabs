import type { AccountServerMessage } from '@coin/shared';

type Listener<T> = (value: T) => void;

/**
 * Eventos del WS de cuenta. Hoy viven en memoria porque la API corre en un solo proceso (A2). Si
 * algún día hay varios procesos, se cambia esta implementación (por ejemplo, por Redis) sin tocar
 * a quien publica ni a quien escucha.
 */
export interface AccountEvents {
  /** Escucha los mensajes de una cuenta. Devuelve la función que deja de escuchar. */
  subscribe(accountId: string, listener: Listener<AccountServerMessage>): () => void;
  /** Envía los mensajes, en ese orden, a cada socket abierto de la cuenta. */
  publish(accountId: string, messages: AccountServerMessage[]): void;
  /** Avisa cuando una sesión (huella SHA-256 del token) se revoca con logout. */
  onRevoke(tokenHash: string, listener: () => void): () => void;
  /** Revoca la sesión: los sockets abiertos con ese token se cierran. */
  revoke(tokenHash: string): void;
}

/** Mapa de llave a conjunto de oyentes, que borra la llave cuando queda vacía. */
class ListenerMap<T> {
  private readonly listeners = new Map<string, Set<Listener<T>>>();

  add(key: string, listener: Listener<T>): () => void {
    let set = this.listeners.get(key);
    if (!set) {
      set = new Set();
      this.listeners.set(key, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0 && this.listeners.get(key) === set) this.listeners.delete(key);
    };
  }

  emit(key: string, value: T): void {
    // Copia: un oyente puede dejar de escuchar mientras se recorre el conjunto.
    for (const listener of [...(this.listeners.get(key) ?? [])]) listener(value);
  }

  /** Oyentes registrados; solo para tests. */
  size(): number {
    let total = 0;
    for (const set of this.listeners.values()) total += set.size;
    return total;
  }
}

/** Implementación en memoria (un solo proceso, A2). */
export class MemoryAccountEvents implements AccountEvents {
  private readonly accounts = new ListenerMap<AccountServerMessage>();
  private readonly sessions = new ListenerMap<void>();

  subscribe(accountId: string, listener: Listener<AccountServerMessage>): () => void {
    return this.accounts.add(accountId, listener);
  }

  publish(accountId: string, messages: AccountServerMessage[]): void {
    for (const message of messages) this.accounts.emit(accountId, message);
  }

  onRevoke(tokenHash: string, listener: () => void): () => void {
    return this.sessions.add(tokenHash, listener);
  }

  revoke(tokenHash: string): void {
    this.sessions.emit(tokenHash, undefined);
  }

  /** Oyentes de cuentas y de sesiones; para comprobar en los tests que nada queda colgado. */
  listenerCount(): number {
    return this.accounts.size() + this.sessions.size();
  }
}
