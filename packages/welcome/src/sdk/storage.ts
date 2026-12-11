/**
 * In-memory `Storage`. A `sandbox="allow-scripts"` frame has an opaque origin, so merely reading
 * `window.localStorage` throws a SecurityError; libraries that touch it would crash. The shim
 * replaces an unusable `localStorage` / `sessionStorage` with a per-frame in-memory one.
 * See change: add-welcome-tutorial (task 3.2, design D2).
 */
export function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(String(key)) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(String(key)),
    setItem: (key, value) => void data.set(String(key), String(value)),
  };
}

const NAMES = ["localStorage", "sessionStorage"] as const;

/** Replace each storage the frame cannot use; returns the names it shimmed. */
export function installStorageShim(win: Window = window): string[] {
  const shimmed: string[] = [];
  for (const name of NAMES) {
    let usable = true;
    try {
      usable = win[name] != null;
    } catch {
      usable = false;
    }
    if (usable) continue;
    Object.defineProperty(win, name, { value: createMemoryStorage(), configurable: true, writable: true });
    shimmed.push(name);
  }
  return shimmed;
}
