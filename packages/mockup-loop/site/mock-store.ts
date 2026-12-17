// GENERIC mock list store: the ONLY importer of `virtual:mock-site/mocks`. A mock-set change (a mock added, removed or
// edited, a decision written) reaches open tabs as a hot update of the virtual module, accepted here: the snapshot
// `{mocks, closed, errors, version}` is replaced and `useMocks()` subscribers re-render. No page reload, running panes
// keep playing. When Vite cannot apply the update it full-reloads and the shell restores the place (`place.ts`).
// See change: fix-mock-site-stability (design D1).
import { useSyncExternalStore } from "react";
import * as initial from "virtual:mock-site/mocks";

type MocksModule = typeof initial;
export interface MockSnapshot {
  mocks: MocksModule["MOCKS"];
  closed: MocksModule["CLOSED"];
  errors: MocksModule["ERRORS"];
  /** Bumped on every accepted update (0 = first load). */
  version: number;
}

const of = (m: MocksModule, version: number): MockSnapshot => ({ mocks: m.MOCKS, closed: m.CLOSED, errors: m.ERRORS, version });

const store = { snap: of(initial, 0), subs: new Set<() => void>() };

function set(m: MocksModule): void {
  store.snap = of(m, store.snap.version + 1);
  for (const fn of store.subs) fn();
}

import.meta.hot?.accept("virtual:mock-site/mocks", (m) => { if (m) set(m as MocksModule); });

const subscribe = (fn: () => void) => { store.subs.add(fn); return () => { store.subs.delete(fn); }; };
export const mockSnapshot = (): MockSnapshot => store.snap;
export const useMocks = (): MockSnapshot => useSyncExternalStore(subscribe, mockSnapshot);
