import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { FeatureNode, ShotTarget, ThemeId } from "../../src/docs-registry.js";
import type { FrameManifest } from "../../src/frames-manifest.js";
import {
  compareInventory,
  type Driver,
  ensurePluginsActive,
  launcherInvocation,
  mergeBootManifests,
  orchestrate,
  pluginMissingRows,
  promoteStaged,
  promoteStills,
  type RecordRequest,
  resolveMocks,
  resolveRoute,
  runTarget,
  seedMtimes,
  stillPath,
} from "../lib.js";
import { type Boot, expectedSessionIds } from "../plan.js";

function fakeDriver(over: Partial<Driver> = {}, stage = mkdtempSync(join(tmpdir(), "stage-"))): Driver & { recs: RecordRequest[]; stage: string; log: string[] } {
  const recs: RecordRequest[] = [];
  const log: string[] = [];
  return {
    recs, stage, log,
    goto: async () => {}, isVisible: async () => true, click: async () => {}, fill: async () => {},
    type: async () => {}, press: async () => {}, waitText: async () => {}, scrollIntoView: async () => {},
    settle: async () => {}, dirty: async () => {}, isDeadRoute: async () => false,
    waitVisible: async () => {},
    box: async () => ({ x: 1, y: 2, w: 3, h: 4 }),
    recordFrame: async (req) => {
      recs.push(req);
      log.push(`record:${req.n}`);
      const files = {} as Record<ThemeId, string>;
      for (const theme of ["dark", "light"] as const) {
        const rel = `${req.target}/${req.viewport}-${theme}-${req.n}.html`;
        mkdirSync(join(stage, req.target), { recursive: true });
        writeFileSync(join(stage, rel), "<html></html>");
        files[theme] = rel;
      }
      return { files, width: 1440, height: 900 };
    },
    ...over,
  };
}

const target: ShotTarget = { name: "t", kind: "view", route: "/", ready: { testid: "never" } };

describe("runTarget (X1)", () => {
  it("writes no frame and reports MISSING with a reason when ready never resolves", async () => {
    const d = fakeDriver({ waitVisible: async () => { throw new Error("Timeout 8000ms exceeded"); } });
    const r = await runTarget(d, target, "desktop", { stagingDir: d.stage, timeoutMs: 10 });
    expect(r.status).toBe("missing");
    expect(r.reason).toMatch(/ready locator never appeared/);
    expect(d.recs).toEqual([]);
    expect(existsSync(join(d.stage, "t"))).toBe(false);
  });

  it("names a dead route when the shell shows its empty state", async () => {
    const d = fakeDriver({ waitVisible: async () => { throw new Error("t/o"); }, isDeadRoute: async () => true });
    const r = await runTarget(d, target, "desktop", { stagingDir: d.stage, timeoutMs: 10 });
    expect(r.reason).toMatch(/shell empty state/);
  });

  it("records a still as one frame pair; a cutout also carries its crop request", async () => {
    const d = fakeDriver();
    const view = await runTarget(d, target, "desktop", { stagingDir: d.stage });
    expect(view.entry).toEqual({ width: 1440, height: 900, frames: [{ files: { dark: "t/desktop-dark-1.html", light: "t/desktop-light-1.html" } }] });
    const dialog: ShotTarget = { name: "dlg", kind: "dialog", route: "/", testid: "d", ready: { testid: "x" }, openVia: [{ click: { testid: "o" } }] };
    await runTarget(d, dialog, "desktop", { stagingDir: d.stage });
    expect(d.recs.at(-1)).toMatchObject({ target: "dlg", n: 1, crop: { testid: "d" } });
  });

  // A target that leaves server state behind (a pending request whose modal would cover every later
  // target in the same boot) undoes it after recording. See change: add-client-environment-detection.
  it("runs cleanup after a successful record; a failing cleanup keeps the frame", async () => {
    const clicks: string[] = [];
    const d = fakeDriver({
      click: async (loc) => {
        clicks.push(JSON.stringify(loc));
        if (JSON.stringify(loc).includes("boom")) throw new Error("gone");
      },
    });
    const dialog: ShotTarget = {
      name: "dlg", kind: "dialog", route: "/", testid: "d", ready: { testid: "x" },
      openVia: [{ click: { testid: "o" } }], cleanup: [{ click: { testid: "close" } }],
    };
    const ok = await runTarget(d, dialog, "desktop", { stagingDir: d.stage });
    expect(ok.status).toBe("ok");
    expect(clicks).toEqual(['{"testid":"o"}', '{"testid":"close"}']);
    const failing = await runTarget(d, { ...dialog, cleanup: [{ click: { testid: "boom" } }] }, "desktop", { stagingDir: d.stage });
    expect(failing.status).toBe("ok");
  });

  it("does not run cleanup for a target that went MISSING", async () => {
    const clicks: string[] = [];
    const d = fakeDriver({ waitVisible: async () => { throw new Error("t/o"); }, click: async (loc) => { clicks.push(JSON.stringify(loc)); } });
    await runTarget(d, { ...target, cleanup: [{ click: { testid: "close" } }] }, "desktop", { stagingDir: d.stage, timeoutMs: 10 });
    expect(clicks).toEqual([]);
  });

  it("resolves folder placeholders", () => {
    expect(resolveRoute("{folder:/fixtures/sample-git:editor}")).toBe(
      `/folder/${Buffer.from("/fixtures/sample-git").toString("base64url")}/editor`);
  });
});

describe("runTarget walks (E22, E23)", () => {
  const walkTarget = (steps: number): ShotTarget => ({
    name: "w", kind: "view", route: "/", ready: { testid: "r" }, viewports: ["desktop", "mobile"],
    walk: {
      steps: Array.from({ length: steps }, (_, i) => ({ caption: `step ${i + 1}`, target: { testid: `t${i + 1}` }, do: [{ click: { testid: `t${i + 1}` } } as const] })),
      outcome: "all done",
    },
  });

  it("E22 records frame k BEFORE step k's do, then an outcome frame; a self-removing target is no MISSING", async () => {
    const d = fakeDriver();
    const removed = new Set<string>();
    d.click = async (loc) => { d.log.push(`do:${(loc as { testid: string }).testid}`); if ((loc as { testid: string }).testid === "t3") removed.add("t3"); };
    const r = await runTarget(d, walkTarget(4), "desktop", { stagingDir: d.stage });
    expect(r.status).toBe("ok");
    expect(d.log).toEqual(["record:1", "do:t1", "record:2", "do:t2", "record:3", "do:t3", "record:4", "do:t4", "record:5"]);
    expect(r.entry?.frames.map((f) => f.caption)).toEqual(["step 1", "step 2", "step 3", "step 4", "all done"]);
    expect(r.entry?.frames[0].focus).toEqual({ x: 1, y: 2, w: 3, h: 4 });
    expect(r.entry?.frames[4].focus).toBeUndefined();
    expect(readdirSync(join(d.stage, "w")).filter((f) => f.endsWith("-dark-1.html") || f.includes("-dark-")).length).toBe(5);
  });

  it("a waitFor step may widen its own timeout for a slow transition", async () => {
    const waits: number[] = [];
    const d = fakeDriver({ waitVisible: async (_loc, ms) => { waits.push(ms); } });
    const slow: ShotTarget = { name: "slow", kind: "view", route: "/", ready: { testid: "r" }, walk: {
      steps: [{ caption: "go", target: { testid: "t" }, do: [{ waitFor: { testid: "after" }, timeout: 45_000 }, { waitFor: { testid: "other" } }] }], outcome: "done" } };
    await runTarget(d, slow, "desktop", { stagingDir: d.stage, timeoutMs: 8_000 });
    expect(waits).toContain(45_000);
    expect(waits.at(-1)).toBe(8_000);
  });

  it("the same walk target records a plain still on mobile", async () => {
    const d = fakeDriver();
    const r = await runTarget(d, walkTarget(2), "mobile", { stagingDir: d.stage });
    expect(r.entry?.frames).toHaveLength(1);
    expect(d.recs).toHaveLength(1);
  });

  it("E23 a step target that never appears leaves no frame files and reports MISSING", async () => {
    const d = fakeDriver();
    d.waitVisible = async (loc) => { if ((loc as { testid: string }).testid === "t2") throw new Error("Timeout"); };
    const r = await runTarget(d, walkTarget(3), "desktop", { stagingDir: d.stage, timeoutMs: 10 });
    expect(r.status).toBe("missing");
    expect(r.reason).toMatch(/step 2/);
    expect(readdirSync(join(d.stage, "w"))).toEqual([]);
  });
});

const emptyManifest = (): FrameManifest => ({ files: {}, targets: { a: { desktop: { width: 1, height: 1, frames: [{ files: { dark: "a/desktop-dark-1.html", light: "a/desktop-light-1.html" } }] } } } });

describe("promoteStaged (E26, E27)", () => {
  it("E26 refuses a staged tree that fails the check and leaves frames/ and manifest byte-identical", () => {
    const root = mkdtempSync(join(tmpdir(), "promote-"));
    const live = join(root, "frames");
    mkdirSync(join(live, "a"), { recursive: true });
    writeFileSync(join(live, "a", "desktop-dark-1.html"), "OLD");
    const manifestPath = join(live, "manifest.json");
    writeFileSync(manifestPath, '{"files":{},"targets":{}}\n');
    const staging = join(root, "staging");
    mkdirSync(join(staging, "a"), { recursive: true });
    writeFileSync(join(staging, "a", "desktop-dark-1.html"), "NEW-AND-HUGE");
    const before = [readFileSync(join(live, "a", "desktop-dark-1.html")), readFileSync(manifestPath)];
    const r = promoteStaged({ stagingDir: staging, stagedManifest: emptyManifest(), liveDir: live, liveManifestPath: manifestPath,
      check: () => ["a/desktop-dark-1.html: 12 bytes exceeds the per-frame budget of 5"] });
    expect(r.promoted).toBe(false);
    expect(readFileSync(join(live, "a", "desktop-dark-1.html"))).toEqual(before[0]);
    expect(readFileSync(manifestPath)).toEqual(before[1]);
  });

  it("E27 garbage-collects unreferenced sheets and assets; the manifest lists exactly the kept files", () => {
    const root = mkdtempSync(join(tmpdir(), "promote-"));
    const staging = join(root, "staging");
    for (const d of ["a", "css", "assets/fonts"]) mkdirSync(join(staging, d), { recursive: true });
    writeFileSync(join(staging, "a", "desktop-dark-1.html"), '<link href="../css/keep.css"><img src="../assets/kept.png">');
    writeFileSync(join(staging, "a", "desktop-light-1.html"), '<link href="../css/keep.css">');
    writeFileSync(join(staging, "css", "keep.css"), "@font-face{src:url(../assets/fonts/f.woff2)} .x{background:url(../assets/via-css.png)}");
    writeFileSync(join(staging, "css", "orphan.css"), ".y{}");
    writeFileSync(join(staging, "assets", "kept.png"), "k");
    writeFileSync(join(staging, "assets", "via-css.png"), "v");
    writeFileSync(join(staging, "assets", "orphan.png"), "o");
    writeFileSync(join(staging, "assets", "fonts", "f.woff2"), "f");
    const live = join(root, "frames");
    const manifestPath = join(live, "manifest.json");
    const r = promoteStaged({ stagingDir: staging, stagedManifest: emptyManifest(), liveDir: live, liveManifestPath: manifestPath, check: () => [] });
    expect(r.promoted).toBe(true);
    const kept = ["a/desktop-dark-1.html", "a/desktop-light-1.html", "assets/fonts/f.woff2", "assets/kept.png", "assets/via-css.png", "css/keep.css"];
    expect(Object.keys(JSON.parse(readFileSync(manifestPath, "utf8")).files)).toEqual(kept);
    expect(existsSync(join(live, "css", "orphan.css"))).toBe(false);
    expect(existsSync(join(live, "assets", "orphan.png"))).toBe(false);
  });

  it("merges the per-boot manifest pieces by target and viewport", () => {
    const m = mergeBootManifests([
      { a: { mobile: { width: 390, height: 844, frames: [] } } },
      { a: { desktop: { width: 1440, height: 900, frames: [] } }, b: { desktop: { width: 1440, height: 900, frames: [] } } },
    ]);
    expect(Object.keys(m.targets)).toEqual(["a", "b"]);
    expect(Object.keys(m.targets.a)).toEqual(["desktop", "mobile"]);
  });
});

describe("compareInventory (X3, E28)", () => {
  it("aborts in both mismatch directions naming ids; equal sets pass", () => {
    expect(compareInventory(["a", "b", "c"], ["a", "b"])).toEqual({ ok: false, unexpected: ["c"], missing: [] });
    expect(compareInventory(["a", "b"], ["a", "b", "c"])).toEqual({ ok: false, unexpected: [], missing: ["c"] });
    expect(compareInventory(["b", "a"], ["a", "b"]).ok).toBe(true);
  });

  it("E28 is profile-aware: first-run with a session fails, default with the manifest ids passes", () => {
    const ids = ["s1", "s2", "s3", "s4", "s5"];
    expect(compareInventory(["s1"], expectedSessionIds("first-run", ids)).ok).toBe(false);
    expect(compareInventory(["s1"], expectedSessionIds("first-run", ids)).unexpected).toEqual(["s1"]);
    expect(compareInventory([], expectedSessionIds("first-run", ids)).ok).toBe(true);
    expect(compareInventory(ids, expectedSessionIds("default", ids)).ok).toBe(true);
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

  it("applies the boot's env (plugin fakes, enable list) on top of the cleaned env", () => {
    const inv = launcherInvocation(resolve("/repo/packages/docs-site"), { PATH: "/bin", PI_CHAT_GATEWAY_FAKE: "stale" }, { PI_CHAT_GATEWAY_FAKE: "1", PI_E2E_PLUGINS_ENABLED: "goal,automation" });
    expect(inv.env).toEqual({ PATH: "/bin", PI_E2E_SEED: "1", PI_CHAT_GATEWAY_FAKE: "1", PI_E2E_PLUGINS_ENABLED: "goal,automation" });
  });
});

const boot = (kind: Boot["kind"], profile: Boot["profile"], name: string): Boot => ({
  kind, profile, targets: [{ name, viewports: kind === "walk" ? ["desktop"] : ["desktop", "mobile"], mode: kind === "walk" ? "walk" : "still" }],
});
const plan5 = { boots: [boot("profile", "default", "s"), boot("profile", "first-run", "f"), boot("walk", "default", "w1"), boot("walk", "default", "w2"), boot("walk", "first-run", "w3")] };

describe("orchestrate (X5, E25, X2)", () => {
  it("X2 a capacity refusal on the first profile exits non-zero with the launcher message and never seeds", async () => {
    const seed = vi.fn();
    const capture = vi.fn(() => 0);
    const down = vi.fn();
    const r = await orchestrate({
      up: () => ({ status: 1, output: "insufficient memory: a second 4 GiB harness needs 8 GiB" }),
      seed, capture, down,
    }, plan5);
    expect(r.status).not.toBe(0);
    expect(r.message).toContain("insufficient memory");
    expect(seed).not.toHaveBeenCalled();
    expect(capture).not.toHaveBeenCalled();
    expect(r.booted).toBe(0);
  });

  it("always tears down after a failed capture, and still runs the remaining boots", async () => {
    const down = vi.fn();
    const r = await orchestrate({ up: () => ({ status: 0, output: "" }), seed: () => {}, capture: (b) => (b.targets[0].name === "s" ? 3 : 0), down }, plan5);
    expect(r.status).toBe(3);
    expect(down).toHaveBeenCalledTimes(5);
    expect(r.message).toContain("capture failed (3)");
  });

  it("E25 boots 5 fresh harnesses in plan order; a launch failure on walk 2 tears every started harness down and exits non-zero", async () => {
    const events: string[] = [];
    const name = (b: Boot) => `${b.kind}:${b.targets[0].name}`;
    const r = await orchestrate({
      up: (b) => { events.push(`up ${name(b)}`); return b.targets[0].name === "w2" ? { status: 1, output: "boom" } : { status: 0, output: "" }; },
      seed: (b) => { events.push(`seed ${name(b)}`); },
      capture: (b) => { events.push(`capture ${name(b)}`); return 0; },
      down: (b) => { events.push(`down ${name(b)}`); },
    }, plan5);
    expect(r.status).not.toBe(0);
    expect(events).toEqual([
      "up profile:s", "seed profile:s", "capture profile:s", "down profile:s",
      "up profile:f", "seed profile:f", "capture profile:f", "down profile:f",
      "up walk:w1", "seed walk:w1", "capture walk:w1", "down walk:w1",
      "up walk:w2", "down walk:w2",
    ]);
    expect(r.booted).toBe(3);
  });

  it("a seed failure still tears that harness down", async () => {
    const down = vi.fn();
    await expect(orchestrate({ up: () => ({ status: 0, output: "" }), seed: () => { throw new Error("seed failed"); }, capture: () => 0, down }, { boots: [plan5.boots[0]] })).rejects.toThrow("seed failed");
    expect(down).toHaveBeenCalledOnce();
  });
});

describe("plugin activation gate (X1)", () => {
  const registry: FeatureNode[] = [{ id: "a", title: "a", category: "chat", specs: ["s"], blurb: "b", shots: [
    { name: "fake-page", kind: "view", route: "/", ready: { testid: "x" }, plugin: "fake-plugin" },
    { name: "plain", kind: "view", route: "/", ready: { testid: "x" } },
  ] }];

  it("restarts the container once when a plugin is inactive after /api/restart; still inactive → targets MISSING", async () => {
    const restartContainer = vi.fn();
    const r = await ensurePluginsActive({ inactive: () => ["fake-plugin"], restartContainer });
    expect(restartContainer).toHaveBeenCalledOnce();
    expect(r).toEqual({ ok: false, inactive: ["fake-plugin"], containerRestarts: 1 });
    expect(pluginMissingRows(registry, r.inactive)).toEqual([{ name: "fake-page", reason: expect.stringMatching(/fake-plugin.*inactive/) }]);
  });

  it("does not restart when everything is active, and succeeds when the restart fixes it", async () => {
    const restart = vi.fn();
    expect(await ensurePluginsActive({ inactive: () => [], restartContainer: restart })).toEqual({ ok: true, inactive: [], containerRestarts: 0 });
    expect(restart).not.toHaveBeenCalled();
    let calls = 0;
    const fixed = await ensurePluginsActive({ inactive: () => (calls++ === 0 ? ["p"] : []), restartContainer: () => {} });
    expect(fixed).toEqual({ ok: true, inactive: [], containerRestarts: 1 });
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

describe("still targets (welcome set)", () => {
  const still: ShotTarget = { name: "s", kind: "view", route: "/", ready: { testid: "r" }, setup: [{ click: { testid: "c" } }], still: { crop: { testid: "k" } } };

  it("reaches the target, then records a still (never HTML frames) with the crop", async () => {
    const stills: unknown[] = [];
    const d = fakeDriver({ recordStill: async (req) => { stills.push(req); return { width: 10, height: 20 }; } });
    const r = await runTarget(d, still, "desktop", { stagingDir: d.stage });
    expect(r).toEqual({ status: "ok", entry: { width: 10, height: 20, frames: [] } });
    expect(stills).toEqual([{ target: "s", crop: { testid: "k" } }]);
    expect(d.recs).toEqual([]);
  });

  it("is MISSING with the reason when the ready locator never appears; records nothing", async () => {
    const d = fakeDriver({ waitVisible: async () => { throw new Error("Timeout"); }, recordStill: async () => { throw new Error("must not run"); } });
    const r = await runTarget(d, still, "desktop", { stagingDir: d.stage, timeoutMs: 10 });
    expect(r.status).toBe("missing");
    expect(r.reason).toMatch(/ready locator never appeared/);
  });

  it("is MISSING when the driver cannot record stills", async () => {
    const r = await runTarget(fakeDriver(), still, "desktop", { stagingDir: "x" });
    expect(r).toMatchObject({ status: "missing", reason: expect.stringMatching(/cannot record stills/) });
  });

  it("resolveMocks replaces $now / $now+N string values deep, leaves everything else", () => {
    const out = resolveMocks([{ url: "**/x", json: { a: "$now", b: ["$now+600000", "keep"], c: { d: 7 } } }], 1_000);
    expect(out).toEqual([{ url: "**/x", json: { a: 1_000, b: [601_000, "keep"], c: { d: 7 } } }]);
  });
});

describe("promoteStills", () => {
  const webp = (): Buffer => Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), Buffer.alloc(8)]);
  const stage = (ids: string[], themes: ThemeId[] = ["light", "dark"]): string => {
    const dir = mkdtempSync(join(tmpdir(), "stills-"));
    for (const id of ids) for (const t of themes) {
      mkdirSync(join(dir, t), { recursive: true });
      writeFileSync(join(dir, stillPath(t, id)), webp());
    }
    return dir;
  };

  it("replaces the output dir atomically when every id x theme is a WebP", () => {
    const out = join(mkdtempSync(join(tmpdir(), "out-")), "en");
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "old.txt"), "old");
    expect(promoteStills({ stagingDir: stage(["a", "b"]), outDir: out, ids: ["a", "b"] })).toEqual({ promoted: true, errors: [] });
    expect(readdirSync(join(out, "dark")).sort()).toEqual(["a.webp", "b.webp"]);
    expect(existsSync(join(out, "old.txt"))).toBe(false);
  });

  it("leaves the output untouched and names every problem: missing theme, not WebP, unexpected file", () => {
    const out = join(mkdtempSync(join(tmpdir(), "out-")), "en");
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "old.txt"), "old");
    const dir = stage(["a"], ["light"]);
    writeFileSync(join(dir, "light", "a.webp"), "PNG not webp");
    writeFileSync(join(dir, "light", "stray.webp"), webp());
    const r = promoteStills({ stagingDir: dir, outDir: out, ids: ["a"] });
    expect(r.promoted).toBe(false);
    expect(r.errors).toEqual(expect.arrayContaining(["light/a.webp: not a WebP", "dark/a.webp: not produced", "light/stray.webp: unexpected file"]));
    expect(readFileSync(join(out, "old.txt"), "utf8")).toBe("old");
  });
});
