/**
 * kb-api — folder-path codec round-trip + fetch content-type guard (task 2.2).
 * See change: add-kb-folder-slot.
 */

import { encodeFolderPath } from "@blackbelt-technology/dashboard-plugin-runtime/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchKbStats, fetchStaleSummary, kbSettingsUrl, reindexKb, startResolveStale } from "../kb-api.js";

afterEach(() => vi.restoreAllMocks());

describe("kbSettingsUrl", () => {
  it("builds the Folder settings page url from the runtime sdk codec (change: redesign-kb-folder-page-and-stale-resolver)", () => {
    expect(kbSettingsUrl("/x")).toBe(`/folder/${encodeFolderPath("/x")}/settings/addon/kb`);
  });
});

describe("fetchKbStats content-type guard", () => {
  it("throws a typed error (not a JSON parse crash) on an HTML body", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response("<html>502 bad gateway</html>", { status: 502, headers: { "content-type": "text/html" } }),
    ));
    await expect(fetchKbStats("/x")).rejects.toThrow(/HTTP 502/);
  });

  it("surfaces the JSON error field on a non-2xx JSON body", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(JSON.stringify({ error: "cwd not allowed" }), { status: 403, headers: { "content-type": "application/json" } }),
    ));
    await expect(fetchKbStats("/x")).rejects.toThrow(/cwd not allowed/);
  });
});

// See change: kb-denied-folder-pin-state (design D1, D11).
const jsonRes = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const rejection = async (p: Promise<unknown>): Promise<Error & { code?: string; reason?: string; hint?: string }> => {
  try {
    await p;
  } catch (e) {
    return e as Error & { code?: string };
  }
  throw new Error("expected a rejection");
};

describe("typed cwd refusal (E1)", () => {
  it("a 403 cwd-not-allowed body rejects with code cwd_not_allowed on stats AND reindex", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonRes(403, { error: "cwd not allowed", reason: "r", hint: "h" })));
    for (const call of [fetchKbStats("/x"), reindexKb("/x")]) {
      const e = await rejection(call);
      expect(e).toBeInstanceOf(Error);
      expect(e.code).toBe("cwd_not_allowed");
      expect(e.message).toBe("cwd not allowed");
      expect(e.reason).toBe("r");
      expect(e.hint).toBe("h");
    }
  });
});

describe("other failures are not cwd refusals (E2)", () => {
  const cases: Array<[string, () => Response, string | RegExp]> = [
    ["403 network_not_allowed", () => jsonRes(403, { error: "network_not_allowed" }), "network_not_allowed"],
    ["403 host_not_allowed", () => jsonRes(403, { error: "host_not_allowed", reason: "r", hint: "h" }), "host_not_allowed"],
    ["403 forbidden", () => jsonRes(403, { error: "forbidden" }), "forbidden"],
    ["403 html", () => new Response("<html>no</html>", { status: 403, headers: { "content-type": "text/html" } }), /^HTTP 403/],
    ["500 boom", () => jsonRes(500, { error: "boom" }), "boom"],
  ];
  for (const [name, res, msg] of cases) {
    it(name, async () => {
      vi.stubGlobal("fetch", vi.fn(async () => res()));
      const e = await rejection(fetchKbStats("/x"));
      expect(e).toBeInstanceOf(Error);
      expect(e).not.toHaveProperty("code");
      if (typeof msg === "string") expect(e.message).toBe(msg);
      else expect(e.message).toMatch(msg);
    });
  }
});

describe("typed precondition refusal (E24)", () => {
  it("409 folder missing / no sources configured carry a code; another 409 does not", async () => {
    const expectCode = async (body: unknown, code: string | undefined) => {
      vi.stubGlobal("fetch", vi.fn(async () => jsonRes(409, body)));
      const e = await rejection(reindexKb("/x"));
      expect(e).toBeInstanceOf(Error);
      if (code) expect(e.code).toBe(code);
      else expect(e).not.toHaveProperty("code");
    };
    await expectCode({ error: "folder missing" }, "folder_missing");
    await expectCode({ error: "no sources configured" }, "no_sources");
    await expectCode({ error: "duplicate ref" }, undefined);
  });
});

// See change: redesign-kb-folder-page-and-stale-resolver (design D4, D5).
describe("stale summary + resolve start", () => {
  it("fetchStaleSummary GETs the summary with the encoded cwd", async () => {
    const body = { stale: 37, withDiff: 36, noBaseline: 1, agentsFiles: 14, fastModel: "a/b", subagentsInstalled: true, subagentLimit: 8, running: null };
    const f = vi.fn(async (_url: string) => jsonRes(200, body));
    vi.stubGlobal("fetch", f);
    expect(await fetchStaleSummary("/a b")).toEqual(body);
    expect(String(f.mock.calls[0][0])).toBe("/api/kb/stale-summary?cwd=%2Fa%20b");
  });

  it("startResolveStale POSTs and returns the started body", async () => {
    const f = vi.fn(async (_url: string, _init?: RequestInit) => jsonRes(200, { status: "started", reservation: "r1", name: "KB: resolve 36 stale rows" }));
    vi.stubGlobal("fetch", f);
    expect((await startResolveStale("/x")).name).toBe("KB: resolve 36 stale rows");
    expect(f.mock.calls[0][1]?.method).toBe("POST");
    expect(String(f.mock.calls[0][0])).toContain("/api/kb/resolve-stale?cwd=%2Fx");
  });

  it("a 409 { running } rejects with code resolver_running and the session id", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonRes(409, { running: { sessionId: "s-kb" } })));
    const e = await rejection(startResolveStale("/x"));
    expect(e.code).toBe("resolver_running");
    expect((e as { sessionId?: string }).sessionId).toBe("s-kb");
  });

  it("412 / 422 / 504 stay plain errors carrying the server message", async () => {
    for (const status of [412, 422, 504]) {
      vi.stubGlobal("fetch", vi.fn(async () => jsonRes(status, { error: `e${status}` })));
      const e = await rejection(startResolveStale("/x"));
      expect(e.message).toBe(`e${status}`);
      expect(e.code).toBeUndefined();
    }
  });
});
