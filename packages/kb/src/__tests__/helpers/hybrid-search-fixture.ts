// Shared fixtures for hybrid-search.test.ts and its budget sibling: search options, a real-HTTP fake sidecar
// wired to a seeded vector plane, and the lexical-page oracle. See change: migrate-budget-assertions.
import { join } from "node:path";
import { DEFAULTS } from "../../config.js";
import { embedUnits } from "../../embed.js";
import { HttpEmbedder } from "../../embedder.js";
import { searchOptsFromConfig } from "../../search-opts.js";
import type { SqliteFtsStore } from "../../sqlite-store.js";
import type { SearchOpts } from "../../types.js";
import type { SqliteVectorStore } from "../../vector-store.js";
import { FakeEmbedder, startFakeSidecar } from "./omni-fixtures.js";

export const MODEL = DEFAULTS.omni.model;

export const opts = (over: Partial<SearchOpts> = {}, omni: Partial<NonNullable<SearchOpts["omni"]>> = {}): SearchOpts => ({
  limit: 10,
  ...searchOptsFromConfig(DEFAULTS, { overrides: { hybrid: true } }),
  ...over,
  omni: { ...searchOptsFromConfig(DEFAULTS, { overrides: { hybrid: true } }).omni!, ...omni },
});

/** Seed the vector plane with an in-memory embedder, then talk to a fake sidecar over real HTTP. */
export const startSidecarFixture = async (
  fx: { store: SqliteFtsStore; vec: SqliteVectorStore; dir: string },
  scOpts: Parameters<typeof startFakeSidecar>[0],
  timeoutMs = 400,
) => {
  await embedUnits(fx.store, fx.vec, new FakeEmbedder(MODEL), { unit: "chunk" });
  const sc = await startFakeSidecar({ model: MODEL, dim: 32, ...scOpts });
  const stateDir = join(fx.dir, "run");
  const http = new HttpEmbedder({ model: MODEL, stateDir, allowlist: [], sidecarCommand: "false" });
  sc.publish(stateDir, { configHash: http.configHash });
  return { sc, http, o: opts({}, { queryTimeoutMs: timeoutMs }) };
};

export const lexicalPage = (store: SqliteFtsStore, o: SearchOpts): string => JSON.stringify(store.search("tunnel gateway", { ...o, dense: undefined }));
