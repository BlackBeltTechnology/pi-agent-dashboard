import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { errorLog, statusFile } from "../_lib.ts";
import { cleanup, dashboardCheckout, fakeCtx, git, gitCheckout, installFacade, rebaseMergeDir, tmpDir } from "./helpers.ts";

/** The roles plugin's disk reader the gate imports (moved from pi-dashboard-shared, extract-roles-from-core P7). */
const ROLE_CONFIG_DISK = "../../../../../../packages/roles-plugin/src/shared/role-config-disk.ts";

afterEach(() => {
  cleanup();
  vi.doUnmock(ROLE_CONFIG_DISK);
  vi.resetModules();
});

/** A temp HOME whose providers.json content is `body` (undefined → no file). */
function home(body?: string): string {
  const h = tmpDir("dash-home-");
  if (body !== undefined) {
    fs.mkdirSync(path.join(h, ".pi/agent"), { recursive: true });
    fs.writeFileSync(path.join(h, ".pi/agent/providers.json"), body);
  }
  return h;
}
const withCoding = (coding?: string) => home(JSON.stringify({ roles: coding === undefined ? {} : { coding } }));

async function loadGate() {
  return (await import("../gate.ts")).gate;
}

describe("#E6 gate role predicate", () => {
  it.each(["anthropic/x", "anthropic/x:high"])("coding=%s → ok", async (coding) => {
    installFacade();
    const gate = await loadGate();
    expect((await gate(fakeCtx(dashboardCheckout()), withCoding(coding))).branch).toBe("ok");
  });

  // providers.json body per case (undefined → no file).
  const noRole: Array<[string, string | undefined]> = [
    ["empty string", JSON.stringify({ roles: { coding: "" } })],
    ["absent", JSON.stringify({ roles: {} })],
    ["no provider prefix", JSON.stringify({ roles: { coding: "no-provider" } })],
    ["garbled json", "{not json"],
    ["missing file", undefined],
  ];
  it.each(noRole)("%s → no-role mentioning @coding", async (_n, body) => {
    installFacade();
    const h = home(body);
    const gate = await loadGate();
    const r = await gate(fakeCtx(dashboardCheckout()), h);
    expect(r.branch).toBe("no-role");
    expect(r.reason).toContain("@coding");
  });
});

describe("#E7 role-config import failure", () => {
  it("→ no-role with 'role check unavailable', no throw", async () => {
    vi.doMock(ROLE_CONFIG_DISK, () => {
      throw new Error("boom");
    });
    installFacade();
    const gate = await loadGate();
    const r = await gate(fakeCtx(dashboardCheckout()), withCoding("anthropic/x"));
    expect(r.branch).toBe("no-role");
    expect(r.reason).toContain("role check unavailable");
  });
});

describe("#E8 never leaks providers.json content", () => {
  it("sentinel appears in no output", async () => {
    installFacade();
    const h = home(JSON.stringify({ roles: {}, providers: { anthropic: { apiKey: "SENTINEL-7f3a" } } }));
    const cwd = dashboardCheckout();
    const ctx = fakeCtx(cwd);
    const gate = await loadGate();
    const r = await gate(ctx, h);
    expect(r.branch).toBe("no-role");
    const seen = [
      JSON.stringify(r),
      ...ctx.logs,
      ...ctx.summaries,
      fs.readFileSync(statusFile(cwd), "utf8"),
      fs.readFileSync(errorLog(cwd), "utf8"),
    ].join("\n");
    expect(seen).not.toContain("SENTINEL-7f3a");
  });
});

describe("#E9 no-role aborts an in-progress rebase", () => {
  it("aborts the rebase and keeps the local commit", async () => {
    const upstream = gitCheckout();
    const repo = tmpDir();
    git(repo, "clone", "-q", upstream, ".");
    git(repo, "config", "commit.gpgsign", "false");
    fs.writeFileSync(path.join(upstream, "f.txt"), "upstream\n");
    git(upstream, "commit", "-qam", "upstream change");
    fs.writeFileSync(path.join(repo, "f.txt"), "local\n");
    git(repo, "commit", "-qam", "local change");
    const localHead = git(repo, "rev-parse", "HEAD").trim();
    git(repo, "fetch", "-q");
    expect(() => git(repo, "rebase", "@{u}")).toThrow();
    expect(fs.existsSync(rebaseMergeDir(repo))).toBe(true);

    installFacade(undefined, true);
    const gate = await loadGate();
    const r = await gate(fakeCtx(repo), withCoding(undefined));
    expect(r.branch).toBe("no-role");
    expect(r.reason).toContain("rebase aborted");
    expect(fs.existsSync(rebaseMergeDir(repo))).toBe(false);
    expect(git(repo, "rev-parse", "HEAD").trim()).toBe(localHead);
  });
});
