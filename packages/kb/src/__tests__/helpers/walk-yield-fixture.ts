// Temp docs tree + store for the walk-yield tests (blocking + budget). See change: migrate-budget-assertions (M-kb-10, M-kb-11).
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach } from "vitest";
import { SqliteFtsStore } from "../../sqlite-store.js";

/** Max event-loop delay (ms) the walk may cause (kb-indexing-pipeline K1). */
export const MAX_LAG_MS = 250;

/** Registers beforeEach/afterEach that make `<d>/docs` and an initialised store at `<d>/.kb.db`. */
export function useWalkFixture(): { readonly d: string; readonly store: SqliteFtsStore } {
  let d = "";
  let store: SqliteFtsStore;
  beforeEach(() => {
    d = mkdtempSync(join(tmpdir(), "kb-walkyield-"));
    mkdirSync(join(d, "docs"));
    store = new SqliteFtsStore(join(d, ".kb.db"));
    store.init();
  });
  afterEach(() => {
    store.close();
    rmSync(d, { recursive: true, force: true });
  });
  return {
    get d() {
      return d;
    },
    get store() {
      return store;
    },
  };
}
