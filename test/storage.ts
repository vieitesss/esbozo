/**
 * The page storage a Node test hands the placement modules: one that answers
 * like `localStorage`, and one whose every call throws, as a browser with
 * storage blocked does.
 */

/** An empty storage, answering what `localStorage` would. */
export function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

/** Storage that refuses every call, as a browser with storage blocked does. */
export function throwingStorage(): Storage {
  const fail = (): never => {
    throw new Error('storage blocked');
  };
  return {
    get length() {
      return 0;
    },
    clear: fail,
    getItem: fail,
    key: fail,
    removeItem: fail,
    setItem: fail,
  };
}
