/**
 * Tests for the provider-catalogue cache.
 *
 * One catalogue per bridge connection, merged on read (most recent push
 * wins per id); a disconnect drops one connection's entry.
 * See changes: simplify-model-selection-channels, package-registered-provider-loading (D6).
 */

import type { ProviderInfo } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  _resetForTests,
  dropCatalogueForSession,
  getCatalogueReports,
  getLatestCatalogue,
  isCatalogueReady,
  onCatalogueChange,
  setCatalogueForSession,
  setModelsForSession,
} from "../package/provider-catalogue-cache.js";
import { registerProviderAuthRoutes } from "../routes/provider-auth-routes.js";

const A: ProviderInfo = { id: "a", displayName: "A", hasOAuth: false, configured: false };
const B: ProviderInfo = { id: "b", displayName: "B", hasOAuth: false, configured: false };

describe("provider-catalogue-cache", () => {
  beforeEach(() => _resetForTests());

  it("getLatestCatalogue returns [] before any push", () => {
    expect(getLatestCatalogue()).toEqual([]);
  });

  it("a push replaces only that connection's entry; reads merge", () => {
    setCatalogueForSession("s1", [A]);
    setCatalogueForSession("s2", [B]);
    expect(getLatestCatalogue()).toEqual([A, B]);
    setCatalogueForSession("s1", [B]);
    expect(getLatestCatalogue()).toEqual([B]);
  });

  it("the most recent push wins per id", () => {
    const A2 = { ...A, displayName: "A2" };
    setCatalogueForSession("s1", [A, B]);
    setCatalogueForSession("s2", [A2]);
    expect(getLatestCatalogue()).toEqual([A2, B]);
    setCatalogueForSession("s1", [A, B]);
    expect(getLatestCatalogue()).toEqual([A, B]);
  });

  it("_resetForTests clears the snapshot", () => {
    setCatalogueForSession("s1", [A]);
    _resetForTests();
    expect(getLatestCatalogue()).toEqual([]);
  });

  it("reports carry the pushing session's folder and its models for that provider", () => {
    setModelsForSession("s1", [
      { provider: "a", id: "m1", name: "M1" },
      { provider: "b", id: "x" },
    ]);
    setCatalogueForSession("s1", [A], { cwd: "/w/a" });
    expect(getCatalogueReports()).toEqual([
      { info: A, sessionId: "s1", cwd: "/w/a", models: [{ provider: "a", id: "m1", name: "M1" }] },
    ]);
  });

  it("a push with `connected` drops entries of sessions no longer connected", () => {
    setCatalogueForSession("old", [A]);
    setCatalogueForSession("new", [B], { connected: ["new"] });
    expect(getLatestCatalogue()).toEqual([B]);
  });

  it("notifies change listeners on push and drop", () => {
    const listener = vi.fn();
    const off = onCatalogueChange(listener);
    setCatalogueForSession("s1", [A]);
    setCatalogueForSession("s2", [B]);
    dropCatalogueForSession("s1", ["s2"]);
    off();
    setCatalogueForSession("s1", [A]);
    expect(listener).toHaveBeenCalledTimes(3);
  });
});

// Test-plan #E9. See change: fix-provider-catalogue-first-run (D2).
describe("provider-catalogue-cache: empty push", () => {
  beforeEach(() => _resetForTests());
  afterEach(() => vi.restoreAllMocks());

  it("(a) an empty push with nothing held leaves the catalogue not ready", () => {
    const debug = vi.spyOn(console, "debug").mockImplementation(() => {});
    setCatalogueForSession("s1", []);
    setCatalogueForSession("s1", []);
    expect(isCatalogueReady()).toBe(false);
    expect(getLatestCatalogue()).toEqual([]);
    expect(debug).toHaveBeenCalledTimes(1);
  });

  it("(b) an empty push keeps the held snapshot and stays ready", () => {
    const debug = vi.spyOn(console, "debug").mockImplementation(() => {});
    setCatalogueForSession("s1", [A]);
    setCatalogueForSession("s1", []);
    setCatalogueForSession("s1", []);
    expect(isCatalogueReady()).toBe(true);
    expect(getLatestCatalogue()).toEqual([A]);
    expect(debug).toHaveBeenCalledTimes(1);
  });
});

// ── Route level (test-plan #E23, #E24). See change: package-registered-provider-loading (D6). ──

describe("catalogues per pi process through the provider-auth routes", () => {
  let app: ReturnType<typeof Fastify>;
  const info = (id: string, extra: Partial<ProviderInfo> = {}): ProviderInfo => ({
    id,
    displayName: id,
    hasOAuth: false,
    configured: false,
    ...extra,
  });

  beforeEach(async () => {
    _resetForTests();
    app = Fastify();
    registerProviderAuthRoutes(app, {
      piGateway: {
        broadcast: vi.fn(),
        sendToSession: vi.fn(),
        getConnectedSessionIds: () => [],
      } as any,
      browserGateway: { broadcastToAll: vi.fn() } as any,
      oauthRegistry: [],
      oauthReady: Promise.resolve(),
    });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    _resetForTests();
  });

  const statusIds = async (): Promise<string[]> =>
    (await app.inject({ method: "GET", url: "/api/provider-auth/status" }))
      .json()
      .map((r: { id: string }) => r.id)
      .sort();
  const ready = async (): Promise<boolean> =>
    (await app.inject({ method: "GET", url: "/api/provider-auth/catalogue-ready" })).json().ready;

  it("#E23 one process's disconnect drops only its entries; reconnect restores; not ready only when both are gone", async () => {
    setCatalogueForSession("A", [info("a-llm")]);
    setCatalogueForSession("B", [info("b-llm")]);
    expect(await statusIds()).toEqual(["a-llm", "b-llm"]);

    dropCatalogueForSession("A", ["B"]);
    expect(await statusIds()).toEqual(["b-llm"]);
    expect(await ready()).toBe(true);

    // Reconnect state sync re-pushes A's catalogue.
    setCatalogueForSession("A", [info("a-llm")], { connected: ["A", "B"] });
    expect(await statusIds()).toEqual(["a-llm", "b-llm"]);

    dropCatalogueForSession("A", ["B"]);
    expect(await ready()).toBe(true);
    dropCatalogueForSession("B", []);
    expect(await ready()).toBe(false);
  });

  it("#E24 the most recent push describes a shared id: one zai row with B's envVar", async () => {
    setCatalogueForSession("A", [info("zai", { configured: true, source: "environment", envVar: "A" })]);
    setCatalogueForSession("B", [info("zai", { configured: true, source: "environment", envVar: "B" })]);
    const rows = (await app.inject({ method: "GET", url: "/api/provider-auth/status" }))
      .json()
      .filter((r: { id: string }) => r.id === "zai");
    expect(rows).toHaveLength(1);
    expect(rows[0].envVar).toBe("B");
  });
});
