import { afterEach, describe, expect, it } from "vitest";
import { gitIn, repoWithChange, runDispatch, type Stub, startStub } from "./helpers/implement-it-cli.js";

let stub: Stub | undefined;
afterEach(async () => {
  await stub?.close();
  stub = undefined;
});

const worktreePosts = () => (stub?.requests ?? []).filter((r) => r.method === "POST" && r.url === "/api/git/worktree");

describe("dispatch.ts health (test-plan E15)", () => {
  it("dials the DASHBOARD_PORT dashboard and checks health + config", async () => {
    stub = await startStub((r) => {
      if (r.url === "/api/health") return { json: { ok: true } };
      if (r.url === "/api/config") return { json: { success: true, data: { spawnStrategy: "headless" } } };
      return undefined;
    });
    const { code, json } = await runDispatch(["health"], { port: stub.port, cwd: repoWithChange("c") });
    expect(code).toBe(0);
    expect(json).toMatchObject({ ok: true, port: stub.port });
    const seen = stub.requests.map((r) => `${r.method} ${r.url}`);
    expect(seen).toContain("GET /api/health");
    expect(seen).toContain("GET /api/config");
  }, 60_000);
});

describe("dispatch.ts create — refusals", () => {
  it("refuses an invalid change name before any HTTP call (test-plan E2)", async () => {
    stub = await startStub();
    const { code, json } = await runDispatch(["create", "--change", "../x"], { port: stub.port, cwd: repoWithChange("c") });
    expect(code).toBe(1);
    expect(json).toMatchObject({ ok: false, code: "bad_change" });
    expect(stub.requests).toEqual([]);
  }, 60_000);

  it("surfaces a rejected create as fatal (test-plan X1)", async () => {
    stub = await startStub((r) =>
      r.url === "/api/git/worktree" ? { status: 400, json: { success: false, code: "base_not_found", error: "base ref not found: x" } } : undefined,
    );
    const { code, json } = await runDispatch(["create", "--change", "c", "--base", "HEAD"], { port: stub.port, cwd: repoWithChange("c") });
    expect(code).toBe(1);
    expect(json).toMatchObject({ ok: false, kind: "fatal", code: "base_not_found" });
    expect(worktreePosts()).toHaveLength(1);
  }, 60_000);

  it("refuses a ref without the change, for a new and an existing branch (test-plan E17)", async () => {
    stub = await startStub();
    const repo = repoWithChange("c");
    gitIn(repo, ["branch", "os/c", "HEAD~1"]);
    for (const args of [
      ["create", "--change", "c", "--base", "HEAD~1"],
      ["create", "--change", "c", "--base", "HEAD", "--existing-branch"],
    ]) {
      const { code, json } = await runDispatch(args, { port: stub.port, cwd: repo });
      expect(code).toBe(1);
      expect(json).toMatchObject({ ok: false, code: "change_not_in_base" });
    }
    expect(worktreePosts()).toEqual([]);
  }, 60_000);

  it("refuses an unknown base ref (test-plan E19)", async () => {
    stub = await startStub();
    const { code, json } = await runDispatch(["create", "--change", "c", "--base", "no-such-ref"], {
      port: stub.port,
      cwd: repoWithChange("c"),
    });
    expect(code).toBe(1);
    expect(json).toMatchObject({ ok: false, code: "base_not_found" });
    expect(worktreePosts()).toEqual([]);
  }, 60_000);
});
