/**
 * In-memory `Storage` for specimens. `installMemoryStorage` swaps `window.localStorage` /
 * `sessionStorage` for it and returns the undo. Client components read these directly (theme,
 * language, drafts), so a specimen must never touch the real ones: in the opaque-origin frame they
 * throw, under test they would leak between specimens. See change: add-welcome-tutorial (task 5.2).
 */
function createMemoryStorage(initial: Readonly<Record<string, string>> = {}): Storage {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key) => map.get(key) ?? null,
    key: (index) => [...map.keys()][index] ?? null,
    removeItem: (key) => {
      map.delete(key);
    },
    setItem: (key, value) => {
      map.set(key, String(value));
    },
  };
}

function define(name: "localStorage" | "sessionStorage", value: Storage): () => void {
  const previous = Object.getOwnPropertyDescriptor(window, name);
  Object.defineProperty(window, name, { configurable: true, value });
  return () => {
    if (previous) Object.defineProperty(window, name, previous);
    else Reflect.deleteProperty(window, name);
  };
}

/** Install fresh in-memory local + session storage; call the returned function to restore. */
export function installMemoryStorage(initialLocal: Readonly<Record<string, string>> = {}): () => void {
  const undoLocal = define("localStorage", createMemoryStorage(initialLocal));
  const undoSession = define("sessionStorage", createMemoryStorage());
  return () => {
    undoSession();
    undoLocal();
  };
}
