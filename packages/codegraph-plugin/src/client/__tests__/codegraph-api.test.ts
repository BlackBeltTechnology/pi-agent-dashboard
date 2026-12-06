/**
 * codegraph-api — URL shapes per scope, typed errors, HTML-body guard. See change: add-codegraph-code-plane (5.3).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CODEGRAPH_SETTINGS_PATH,
  CodegraphApiError,
  codegraphFolderUrl,
  fetchCodegraphBinary,
  fetchCodegraphStatus,
  installCodegraph,
  startCodegraphJob,
} from "../codegraph-api.js";

function jsonResp(body: unknown, status = 200): Response {
  return { ok: status < 400, status, statusText: "", headers: new Headers({ "content-type": "application/json" }), json: async () => body } as unknown as Response;
}
afterEach(() => vi.restoreAllMocks());
const mockFetch = (r: Response) => {
  const f = vi.fn(async (_url: string, _init?: RequestInit) => r);
  (globalThis as { fetch?: unknown }).fetch = f;
  return f;
};

describe("global (cwd-less) calls", () => {
  it("fetchCodegraphBinary hits /binary with NO cwd; refresh adds ?refresh=1", async () => {
    const f = mockFetch(jsonResp({ available: true, path: "/x", rung: "path", version: "1", rejected: [] }));
    await fetchCodegraphBinary();
    expect(f.mock.calls[0][0]).toBe("/api/codegraph/binary");
    await fetchCodegraphBinary({ refresh: true });
    expect(f.mock.calls[1][0]).toBe("/api/codegraph/binary?refresh=1");
    for (const c of f.mock.calls) expect(String(c[0])).not.toContain("cwd");
  });

  it("installCodegraph POSTs /binary/install without a cwd", async () => {
    const f = mockFetch(jsonResp({ binary: { available: true, path: "/x", rung: "npm-prefix", version: "1", rejected: [] } }));
    const res = await installCodegraph();
    expect(f.mock.calls[0][0]).toBe("/api/codegraph/binary/install");
    expect((f.mock.calls[0][1] as RequestInit).method).toBe("POST");
    expect(res.binary.available).toBe(true);
  });

  it("a typed install failure rejects with the server code + detail", async () => {
    mockFetch(jsonResp({ error: "prefix-not-writable", detail: "EACCES" }, 409));
    const err = await installCodegraph().catch((e) => e);
    expect(err).toBeInstanceOf(CodegraphApiError);
    expect(err).toMatchObject({ code: "prefix-not-writable", detail: "EACCES", status: 409 });
  });
});

describe("folder calls", () => {
  it("status and job starts carry the encoded cwd", async () => {
    const f = mockFetch(jsonResp({ folderMissing: false, index: null, indexing: false, jobStatus: "idle" }));
    await fetchCodegraphStatus("/repo/a b");
    expect(f.mock.calls[0][0]).toBe("/api/codegraph/status?cwd=%2Frepo%2Fa%20b");
    mockFetch(jsonResp({ status: "running", jobId: "codegraph-1", kind: "sync" }, 202));
    const g = mockFetch(jsonResp({ status: "running", jobId: "codegraph-1", kind: "sync" }, 202));
    await startCodegraphJob("/repo/a", "sync");
    expect(g.mock.calls[0][0]).toBe("/api/codegraph/sync?cwd=%2Frepo%2Fa");
    expect((g.mock.calls[0][1] as RequestInit).method).toBe("POST");
  });

  it("a 409 precondition and a 403 refusal surface their machine codes", async () => {
    mockFetch(jsonResp({ error: "binary-unavailable" }, 409));
    expect(await startCodegraphJob("/r", "init").catch((e) => e)).toMatchObject({ code: "binary-unavailable", status: 409 });
    mockFetch(jsonResp({ error: "cwd-not-allowed" }, 403));
    expect(await fetchCodegraphStatus("/r").catch((e) => e)).toMatchObject({ code: "cwd-not-allowed", status: 403 });
  });

  it("a 503 admission-unavailable carries retryAfterMs", async () => {
    mockFetch(jsonResp({ error: "cwd-admission-unavailable", retryAfterMs: 1000 }, 503));
    expect(await fetchCodegraphStatus("/r").catch((e) => e)).toMatchObject({ code: "cwd-admission-unavailable", retryAfterMs: 1000 });
  });

  it("an HTML proxy body is a typed error, not a JSON parse crash", async () => {
    mockFetch({ ok: true, status: 200, statusText: "OK", headers: new Headers({ "content-type": "text/html" }), json: async () => { throw new Error("no"); } } as unknown as Response);
    expect(await fetchCodegraphBinary().catch((e) => e)).toMatchObject({ code: "http-200" });
  });
});

describe("urls", () => {
  it("the dialog route is the base64url folder href; settings is the plugin page", () => {
    expect(codegraphFolderUrl("/repo/a")).toMatch(/^\/folder\/[A-Za-z0-9_-]+\/codegraph$/);
    expect(CODEGRAPH_SETTINGS_PATH).toBe("/settings/plugins/codegraph");
  });
});
