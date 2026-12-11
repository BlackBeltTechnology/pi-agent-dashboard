/**
 * Process-wide side-effect host for specimens. Client components reach `fetch`, `localStorage`,
 * `sessionStorage` and `WebSocket` as globals, and a tutorial chapter mounts several specimens at once,
 * so the mocks are installed ONCE (first `acquire`) and removed with the last `release`.
 *
 *  - `fetch` answers from the union of every mounted specimen's routes (first match wins), so a
 *    handler must key on the fixture's own ids (e.g. the `cwd` query) when two specimens share an endpoint.
 *  - Storage is a fresh in-memory pair; the real storage is never read or written.
 *  - `WebSocket` throws: specimens have no live connection (the mock store is `PluginContextProvider` props).
 *
 * See change: add-welcome-tutorial (task 5.2).
 */

import { installMemoryStorage } from "./memory-storage.js";
import { createMockApi, type MockApi, type MockRoute } from "./mock-api.js";

interface Installed {
  restoreStorage: () => void;
  restoreFetch: () => void;
  restoreSocket: () => void;
  api: MockApi;
}

const routeSets = new Set<readonly MockRoute[]>();
let installed: Installed | null = null;
let holders = 0;

/** Every request the mocked fetch saw since the first acquire; `unhandled` = no route matched. */
const log = { calls: [] as string[], unhandled: [] as string[], inflight: 0 };

function currentRoutes(): readonly MockRoute[] {
  return [...routeSets].flat();
}

function install(language: string): Installed {
  const restoreStorage = installMemoryStorage({ "pi-dashboard-language": language });
  // One merged API whose route table is read per request (specimens mount/unmount over time).
  const api: MockApi = {
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const inner = createMockApi(currentRoutes());
      log.inflight += 1;
      try {
        const res = await inner.fetch(input, init);
        log.calls.push(...inner.calls);
        log.unhandled.push(...inner.unhandled);
        return res;
      } finally {
        log.inflight -= 1;
      }
    }) as typeof fetch,
    get calls() {
      return log.calls;
    },
    get unhandled() {
      return log.unhandled;
    },
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = api.fetch;
  const realSocket = globalThis.WebSocket;
  class NoSocket {
    constructor() {
      throw new Error("specimen: WebSocket is not available (no network)");
    }
  }
  globalThis.WebSocket = NoSocket as unknown as typeof WebSocket;
  return {
    restoreStorage,
    restoreFetch: () => {
      globalThis.fetch = realFetch;
    },
    restoreSocket: () => {
      globalThis.WebSocket = realSocket;
    },
    api,
  };
}

/** Register a specimen's routes and (first holder only) install the mocks. Returns `release`. */
const routeKey = (r: MockRoute) => `${r.method} ${String(r.path)} ${JSON.stringify(r.query ?? {})}`;

/** A route two mounted specimens both claim: the first mounted wins, so the later one shows the wrong data. */
function warnOnConflicts(routes: readonly MockRoute[]): void {
  const mine = new Set(routes.map(routeKey));
  for (const other of routeSets) {
    if (other === routes) continue;
    const clash = other.map(routeKey).find((k) => mine.has(k));
    if (clash) {
      console.warn(`[specimen] two mounted specimens mock "${clash}"; the first mounted wins. Mount one fixture of an \`exclusive\` specimen per page.`);
      return;
    }
  }
}

export function acquireSpecimenHost(routes: readonly MockRoute[], language: string): () => void {
  warnOnConflicts(routes);
  routeSets.add(routes);
  holders += 1;
  if (!installed) {
    log.calls.length = 0;
    log.unhandled.length = 0;
    log.inflight = 0;
    installed = install(language);
  }
  // Every specimen of one page shares the language (the tutorial is built per language); a later holder wins.
  window.localStorage.setItem("pi-dashboard-language", language);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    routeSets.delete(routes);
    holders -= 1;
    if (holders === 0 && installed) {
      installed.restoreSocket();
      installed.restoreFetch();
      installed.restoreStorage();
      installed = null;
    }
  };
}

/** Test/diagnostic view of the mocked network (`inflight` = requests issued but not yet answered). */
export function specimenNetworkLog(): { calls: readonly string[]; unhandled: readonly string[]; inflight: number } {
  return log;
}
