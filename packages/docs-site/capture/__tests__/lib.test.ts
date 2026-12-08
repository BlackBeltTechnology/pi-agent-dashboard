import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { ShotTarget } from "../../src/docs-registry.js";
import {
  compareInventory,
  type Driver,
  launcherInvocation,
  orchestrate,
  promoteStaged,
  resolveRoute,
  runTarget,
  type ShotManifest,
  seedMtimes,
} from "../lib.js";

function fakeDriver(over: Partial<Driver> = {}): Driver & { shots: string[] } {
  const shots: string[] = [];
  return {
    shots,
    goto: async () => {}, isVisible: async () => true, click: async () => {}, fill: async () => {},
    type: async () => {}, press: async () => {}, waitText: async () => {}, scrollIntoView: async () => {},
    settle: async () => {}, dirty: async () => {}, isDeadRoute: async () => false,
    waitVisible: async () => {},
    screenshot: async (file) => { shots.push(file); writeFileSync(file, "png"); },
    ...over,
  };
}

const target: ShotTarget = { name: "t", kind: "view", route: "/", ready: { testid: "never" } };

describe("runTarget (X1)", () => {
  it("writes no image and reports MISSING with a reason when ready never resolves", async () => {
    const dir = mkdtempSync(join(tmpdir(), "stage-"));
    const d = fakeDriver({ waitVisible: async () => { throw new Error("Timeout 8000ms exceeded"); } });
    const r = await runTarget(d, target, join(dir, "desktop-dark", "t.png"), 10);
    expect(r.status).toBe("missing");
    expect(r.reason).toMatch(/ready locator never appeared/);
    expect(d.shots).toEqual([]);
    expect(existsSync(join(dir, "desktop-dark", "t.png"))).toBe(false);
  });

  it("names a dead route when the shell shows its empty state", async () => {
    const d = fakeDriver({ waitVisible: async () => { throw new Error("t/o"); }, isDeadRoute: async () => true });
    const r = await runTarget(d, target, join(mkdtempSync(join(tmpdir(), "s-")), "x.png"), 10);
    expect(r.reason).toMatch(/shell empty state/);
  });

  it("resolves folder placeholders", () => {
    expect(resolveRoute("{folder:/fixtures/sample-git:editor}")).toBe(
      `/folder/${Buffer.from("/fixtures/sample-git").toString("base64url")}/editor`);
  });
});

describe("promoteStaged (X2)", () => {
  it("refuses an over-budget staged tree and leaves live outputs byte-identical", () => {
    const root = mkdtempSync(join(tmpdir(), "promote-"));
    const live = join(root, "public", "screenshots");
    mkdirSync(join(live, "desktop-dark"), { recursive: true });
    writeFileSync(join(live, "desktop-dark", "a.png"), "OLD");
    const manifestPath = join(root, "shots-manifest.json");
    writeFileSync(manifestPath, '{"images":{"desktop-dark/a.png":{"width":1,"height":1,"sha256":"old"}}}\n');
    const staging = join(root, "staging");
    mkdirSync(join(staging, "desktop-dark"), { recursive: true });
    writeFileSync(join(staging, "desktop-dark", "a.png"), "NEW-AND-HUGE");
    const staged: ShotManifest = { images: { "desktop-dark/a.png": { width: 1, height: 1, sha256: "new" } } };
    const before = [readFileSync(join(live, "desktop-dark", "a.png")), readFileSync(manifestPath)];
    const r = promoteStaged({ stagingDir: staging, stagedManifest: staged, liveDir: live, liveManifestPath: manifestPath,
      check: () => ["desktop-dark/a.png: 12 bytes exceeds the per-image budget of 5"] });
    expect(r.promoted).toBe(false);
    expect(readFileSync(join(live, "desktop-dark", "a.png"))).toEqual(before[0]);
    expect(readFileSync(manifestPath)).toEqual(before[1]);
  });

  it("promotes a passing staged tree", () => {
    const root = mkdtempSync(join(tmpdir(), "promote-"));
    const staging = join(root, "staging");
    mkdirSync(staging, { recursive: true });
    writeFileSync(join(staging, "b.png"), "B");
    const r = promoteStaged({ stagingDir: staging, stagedManifest: { images: {} }, liveDir: join(root, "live"),
      liveManifestPath: join(root, "m.json"), check: () => [] });
    expect(r.promoted).toBe(true);
    expect(readFileSync(join(root, "live", "b.png"), "utf8")).toBe("B");
  });
});

describe("compareInventory (X3)", () => {
  it("aborts in both mismatch directions naming ids; equal sets pass", () => {
    expect(compareInventory(["a", "b", "c"], ["a", "b"])).toEqual({ ok: false, unexpected: ["c"], missing: [] });
    expect(compareInventory(["a", "b"], ["a", "b", "c"])).toEqual({ ok: false, unexpected: [], missing: ["c"] });
    expect(compareInventory(["b", "a"], ["a", "b"]).ok).toBe(true);
  });
});

describe("launcherInvocation (X4)", () => {
  it("runs from the dedicated capture dir with override vars stripped", () => {
    const pkg = resolve("/repo/packages/docs-site");
    const inv = launcherInvocation(pkg, {
      HOST_CWD: "/elsewhere", DASHBOARD_PORT: "18000", PI_GATEWAY_PORT: "18001", PW_E2E_PORT: "18000", PATH: "/bin",
      PI_HARNESS_ALLOW_OVERSUBSCRIBE: "1", TEST_EXTRA_COMPOSE: "/tmp/overlay.yml",
    });
    expect(inv.cwd).toBe(resolve("/repo/packages/docs-site/capture/.harness"));
    expect(inv.env).toEqual({ PATH: "/bin", PI_E2E_SEED: "1" });
    expect(inv.up[0]).toBe(resolve("/repo/docker/test-up.sh"));
    expect(inv.down[0]).toBe(resolve("/repo/docker/test-down.sh"));
    expect(inv.stateFile).toBe(join(inv.cwd, ".pi-test-harness.json"));
  });
});

describe("orchestrate (X5)", () => {
  it("a capacity refusal exits non-zero with the launcher message and never seeds", () => {
    const seed = vi.fn();
    const capture = vi.fn(() => 0);
    const r = orchestrate({
      up: () => ({ status: 1, output: "insufficient memory: a second 4 GiB harness needs 8 GiB" }),
      seed, capture, down: () => {},
    });
    expect(r.status).not.toBe(0);
    expect(r.message).toContain("insufficient memory");
    expect(seed).not.toHaveBeenCalled();
    expect(capture).not.toHaveBeenCalled();
  });

  it("always tears down after a failed capture", () => {
    const down = vi.fn();
    const r = orchestrate({ up: () => ({ status: 0, output: "" }), seed: () => {}, capture: () => 3, down });
    expect(r.status).toBe(3);
    expect(down).toHaveBeenCalledOnce();
  });
});

describe("seedMtimes (E20)", () => {
  it("rounds the anchor to the minute and subtracts offsets; rejects >= 30 days", () => {
    const now = new Date("2026-01-01T10:07:42Z");
    const { anchor, mtimes } = seedMtimes({ a: 0, b: 5 * 60_000, c: 2 * 3_600_000, d: 29 * 86_400_000 }, now);
    expect(new Date(anchor).toISOString()).toBe("2026-01-01T10:07:00.000Z");
    expect(mtimes).toEqual({ a: anchor, b: anchor - 300_000, c: anchor - 7_200_000, d: anchor - 29 * 86_400_000 });
    expect(() => seedMtimes({ e: 30 * 86_400_000 }, now)).toThrow(/e: age offset/);
  });
});
