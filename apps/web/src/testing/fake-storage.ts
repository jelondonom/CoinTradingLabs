export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/** Un `localStorage` en memoria. `saved` es lo que ya tenía guardado, por clave. */
export function fakeStorage(saved: Record<string, string> = {}): StorageLike {
  const data = new Map(Object.entries(saved));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
}

/** El navegador lo tiene bloqueado: leer o escribir lanza un error. */
export const blockedStorage: StorageLike = {
  getItem: () => {
    throw new Error('SecurityError');
  },
  setItem: () => {
    throw new Error('SecurityError');
  },
};
