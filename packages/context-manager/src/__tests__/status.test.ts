// `/context status`, `/context purge` and the state logs (test-plan #E34, K11): (a) refused through a tool source
// prints `refused`, the package and the tool source; (b) active with lessons configured, web unconfigured and a
// docs floor calibrated at 1,000 chunks while the index has 1,300 prints the lessons chunk count, `web: empty`,
// the consumers per hook with their owners, the floor with its norm and a drift flag, registry `v1`.
// `/context purge` prints the removed path or the refusal; the state is logged once per session (a reload of the
// same session does not log again), and an `active` → `refused` transition once.
// Exemplar: helpers/fake-pi.ts, late-refusal.test.ts. See change: context-manager-kernel (tasks 11.1, 11.2).
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { SqliteFtsStore } from "@blackbelt-technology/pi-dashboard-kb";
import { afterEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { binder, kernelExtension } from "./helpers/chassis-fixtures.js";
import { createFakePi, type FakeExtension, type FakePi } from "./helpers/fake-pi.js";
import { bootGit, gitProject } from "./helpers/git-rig.js";
import { kbFake } from "./helpers/kb-rig.js";
import { liveChild, useLessonsRig, writeClaim, writeLesson } from "./helpers/lessons-rig.js";
import { providerExtension } from "./helpers/provider-rig.js";
import { bootReal, search, writeDoc, writeKbConfig } from "./helpers/tool-rig.js";

vi.setConfig({ testTimeout: 30_000 });

const rig = useLessonsRig();
const cleanup: (() => void)[] = [];
let info: MockInstance<typeof console.info>;
afterEach(() => {
  for (const f of cleanup.splice(0)) f();
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});
const spyInfo = () => {
  info = vi.spyOn(console, "info").mockImplementation(() => {});
};
const stateLines = (): string[] => info.mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith("[context-manager] state:"));

/** `/context <args>`; the text the command printed. */
async function run(fake: FakePi, args: string): Promise<string> {
  const before = fake.notifications.length;
  await fake.runCommand("context", args);
  return fake.notifications
    .slice(before)
    .map((n) => n.message)
    .join("\n");
}

/** `<root>/.pi/dashboard/context_manager.json` with the given content. */
function writeConfig(json: Record<string, unknown>): void {
  mkdirSync(join(rig.root, ".pi", "dashboard"), { recursive: true });
  writeFileSync(join(rig.root, ".pi", "dashboard", "context_manager.json"), JSON.stringify(json));
}

/** A context-mode package: its tool's `sourceInfo` path lies inside a package named `context-mode`. */
function contextMode(registerNow: boolean): FakeExtension & { registerLate: () => void } {
  mkdirSync(join(rig.loadDir, "cm", "dist"), { recursive: true });
  writeFileSync(join(rig.loadDir, "cm", "package.json"), JSON.stringify({ name: "context-mode" }));
  let api: { registerTool: (t: Record<string, unknown>) => void } | undefined;
  const registerLate = () => api?.registerTool({ name: "ctx_execute", description: "x", parameters: {} });
  return {
    name: "context-mode",
    sourceInfo: { source: "local", path: join(rig.loadDir, "cm", "dist", "index.js") },
    factory: (pi) => {
      api = pi as never;
      if (registerNow) registerLate();
    },
    registerLate,
  };
}

describe("E34 (a): a refused kernel", () => {
  it("`/context status` shows `refused`, the package and the tool source", async () => {
    const old = contextMode(true);
    const fake = createFakePi({ cwd: rig.root, extensions: [old, kernelExtension(rig.loadDir)] });
    await fake.start();
    const text = await run(fake, "status");
    expect(text).toContain("state: refused");
    expect(text).toContain("context-mode"); // the package
    expect(text).toContain("ctx_execute"); // its tool
    expect(text).toContain(join(rig.loadDir, "cm", "dist", "index.js")); // the tool source
    expect(text).toMatch(/registry: v1/);
    expect(text).not.toContain("scopes:"); // the kernel's tools are out: no scope report
  });
});

describe("E34 (b): an active kernel", () => {
  it("prints the lessons chunk count, `web: empty`, consumers per hook with owners, the floor with norm and a drift flag, registry v1", async () => {
    writeLesson(rig, "a.md", "statusquark lesson");
    writeConfig({ retrieval: { floor: { docs: { value: 4, norm: "per-term", chunks: 1000 } } } });
    const docs = { docsCounts: async () => ({ outcome: "ok", chunks: 1300 }) };
    const fake = createFakePi({
      cwd: rig.root,
      extensions: [
        kernelExtension(rig.loadDir),
        providerExtension("kb-extension", () => docs),
        binder("kb-extension", () => [
          { hook: "tool_call", order: 10, fn: () => undefined },
          { hook: "tool_result", order: 10, fn: () => undefined },
          { hook: "turn_start", order: 10, fn: () => undefined },
        ]),
      ],
    });
    await fake.start();
    expect((await search(fake, { query: "statusquark", scope: "lessons" })).details.outcomes).toEqual({ lessons: "ok" }); // builds lessons.db

    const text = await run(fake, "status");
    const built = SqliteFtsStore.openExisting(rig.db);
    const lessonsChunks = built?.counts().chunks as number;
    built?.close();
    expect(lessonsChunks).toBeGreaterThan(0);

    expect(text).toContain("state: active");
    expect(text).toMatch(/^\s*docs: 1300 chunks$/m);
    expect(text).toMatch(new RegExp(`^\\s*lessons: ${lessonsChunks} chunks$`, "m"));
    expect(text).toMatch(/^\s*web: empty$/m);
    expect(text).toMatch(/^\s*sessions: empty$/m);
    expect(text).toMatch(/^\s*tool_result: kernel, kb-extension$/m); // the kernel's own handler first, then the bound owner
    expect(text).toMatch(/^\s*before_agent_start: kernel$/m);
    expect(text).toMatch(/^\s*turn_start: kb-extension$/m);
    expect(text).toMatch(/^\s*docs: per-term 4 — calibrated at 1000 chunks, now 1300 \(\+30%\): drift /m);
    expect(text).toContain("calibrate-floor"); // the hint to re-run the script
    expect(text).toMatch(/registry: v1/);
  });

  it("no drift flag within 25% growth; a floor without a calibration count says so; an inactive floor is not listed", async () => {
    writeConfig({ retrieval: { floor: { docs: { value: 4, norm: "raw", chunks: 1000 }, lessons: { value: 2, norm: "raw" }, git: { value: 0, norm: "raw" } } } });
    const docs = { docsCounts: async () => ({ outcome: "ok", chunks: 1250 }) };
    const fake = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir), providerExtension("kb-extension", () => docs)] });
    await fake.start();
    const text = await run(fake, "status");
    expect(text).toMatch(/^\s*docs: raw 4 — calibrated at 1000 chunks, now 1250 \(\+25%\)$/m);
    expect(text).not.toContain("drift");
    expect(text).toMatch(/^\s*lessons: raw 2 — no calibration chunk count$/m);
    expect(text).not.toMatch(/^\s*git: raw/m);
  });

  it("scopes: lessons not configured → `empty`; no docs provider → `unavailable`; no floors → `floors: none`", async () => {
    const fake = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir)] });
    await fake.start();
    const text = await run(fake, "status");
    expect(text).toMatch(/^\s*docs: unavailable$/m);
    expect(text).toMatch(/^\s*lessons: empty$/m);
    expect(text).toMatch(/^\s*git: unavailable$/m);
    expect(text).toContain("floors: none");
  });

  it("the real kb-extension reports the docs index chunk count without indexing anything itself", async () => {
    writeKbConfig(rig.root, ["docs"]);
    writeDoc(rig.root, "docs/a.md", "Alpha", { One: "first section", Two: "second section" });
    const fake = await bootReal(rig);
    expect((await search(fake, { query: "alpha", scope: "docs" })).details.outcomes).toEqual({ docs: "ok" });
    const store = SqliteFtsStore.openExisting(join(rig.root, ".pi", "dashboard", "kb", "index.db"));
    const chunks = store?.counts().chunks as number;
    store?.close();
    expect(chunks).toBeGreaterThan(0);
    expect(await run(fake, "status")).toMatch(new RegExp(`^\\s*docs: ${chunks} chunks$`, "m"));
  });
});

describe("B8: the git line reports the scope's state, not provider presence", () => {
  const gitState = (state: unknown) => ({ gitSearch: async () => ({}), gitCounts: async () => state });
  const gitLine = (text: string): string => (/^\s*git: (.*)$/m.exec(text) as RegExpExecArray)[1];
  const withProvider = async (record: Record<string, unknown>) => {
    const fake = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir), providerExtension("kb-extension", () => record)] });
    await fake.start();
    return fake;
  };

  it("a bound git provider is not `available`: each provider state is printed as is (disabled, unavailable, empty, chunk count)", async () => {
    for (const [state, line] of [
      [{ state: "disabled" }, "unavailable (disabled)"],
      [{ state: "unavailable" }, "unavailable"],
      [{ state: "empty" }, "empty"],
      [{ state: "chunks", chunks: 42 }, "42 chunks"],
    ] as const) {
      expect(gitLine(await run(await withProvider(gitState(state)), "status"))).toBe(line);
      delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
    }
  });

  it("a provider without `gitCounts`, a throwing one and a malformed answer are `unavailable`", async () => {
    expect(gitLine(await run(await withProvider({ gitSearch: async () => ({}) }), "status"))).toBe("unavailable");
    delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
    expect(gitLine(await run(await withProvider({ gitCounts: async () => Promise.reject(new Error("boom")) }), "status"))).toBe("unavailable");
    delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
    expect(gitLine(await run(await withProvider(gitState({ state: "chunks", chunks: "many" })), "status"))).toBe("unavailable");
  });

  it("a calibrated git floor gets the current chunk count for the drift indicator", async () => {
    writeConfig({ retrieval: { floor: { git: { value: 3, norm: "raw", chunks: 100 } } } });
    const text = await run(await withProvider(gitState({ state: "chunks", chunks: 130 })), "status");
    expect(text).toMatch(/^\s*git: raw 3 — calibrated at 100 chunks, now 130 \(\+30%\): drift /m);
  });

  it("the real kb-extension: disabled by `git.enabled: false`, empty before anything was indexed (status indexes nothing), a chunk count once searched", async () => {
    gitProject(rig);
    writeKbConfig(rig.root, ["docs"], { git: { enabled: false } });
    expect(gitLine(await run(await bootGit(rig), "status"))).toBe("unavailable (disabled)");
    delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];

    writeKbConfig(rig.root, ["docs"]);
    const fake = await bootGit(rig);
    const indexDir = join(rig.home, ".pi", "dashboard", "kb", "git");
    expect(gitLine(await run(fake, "status"))).toBe("empty");
    expect(existsSync(indexDir)).toBe(false); // a status read creates and refreshes nothing

    expect((await search(fake, { query: "token", scope: "git" })).details.outcomes).toEqual({ git: "ok" }); // indexes the repository
    const line = gitLine(await run(fake, "status"));
    expect(line).toMatch(/^[1-9]\d* chunks$/);
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("the real kb-extension: an index that cannot be accessed is `unavailable`, not `empty` (review round 4, B5)", async () => {
    gitProject(rig);
    writeKbConfig(rig.root, ["docs"]);
    const fake = await bootGit(rig);
    expect((await search(fake, { query: "token", scope: "git" })).details.outcomes).toEqual({ git: "ok" });
    const indexDir = join(rig.home, ".pi", "dashboard", "kb", "git");
    const repoDirs = readdirSync(indexDir).map((d) => join(indexDir, d));
    for (const d of repoDirs) chmodSync(d, 0o000);
    try {
      expect(gitLine(await run(fake, "status"))).toBe("unavailable");
    } finally {
      for (const d of repoDirs) chmodSync(d, 0o700);
    }
    expect(gitLine(await run(fake, "status"))).toMatch(/^[1-9]\d* chunks$/);
  });

  it("the real kb-extension outside a repository is `unavailable`", async () => {
    const plain = realpathSync(mkdtempSync(join(tmpdir(), "cm-status-plain-")));
    cleanup.push(() => rmSync(plain, { recursive: true, force: true }));
    const fake = createFakePi({ cwd: plain, extensions: [kernelExtension(rig.loadDir), kbFake()] });
    await fake.start();
    expect(gitLine(await run(fake, "status"))).toBe("unavailable");
  });
});

describe("`/context purge`", () => {
  it("runs the lessons purge and prints the removed path", async () => {
    writeLesson(rig, "a.md", "purgequark lesson");
    const fake = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir)] });
    await fake.start();
    await search(fake, { query: "purgequark", scope: "lessons" });
    expect(existsSync(rig.db)).toBe(true);
    const text = await run(fake, "purge");
    expect(text).toBe(`removed ${dirname(rig.db)}`);
    expect(existsSync(dirname(rig.db))).toBe(false);
  });

  it("prints the refusal while another process builds", async () => {
    writeLesson(rig, "a.md", "purgequark lesson");
    const child = liveChild();
    cleanup.push(child.kill);
    writeClaim(rig.db, child.pid);
    const fake = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir)] });
    await fake.start();
    expect(await run(fake, "purge")).toBe(`(lessons purge refused: build in progress in pid ${child.pid})`);
    expect(existsSync(dirname(rig.db))).toBe(true);
  });

  it("an unknown subcommand lists the two; no subcommand is `status`", async () => {
    const fake = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir)] });
    await fake.start();
    expect(await run(fake, "bogus")).toMatch(/status.*purge/);
    expect(await run(fake, "")).toContain("state: active");
  });
});

describe("state logs (K11)", () => {
  it("logs the state and its evidence once per session; a reload of the same session does not log again", async () => {
    spyInfo();
    const fake = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir)] });
    await fake.start();
    await fake.beforeAgentStart({ messageType: "user", prompt: "one" });
    await fake.beforeAgentStart({ messageType: "user", prompt: "two" });
    expect(stateLines()).toHaveLength(1);
    expect(stateLines()[0]).toMatch(/^\[context-manager\] state: active \(.+\)$/);
    await fake.reload();
    await fake.beforeAgentStart({ messageType: "user", prompt: "three" });
    expect(stateLines()).toHaveLength(1);
  });

  it("a session refused at its start logs one refusal line (no separate state line)", async () => {
    spyInfo();
    const fake = createFakePi({ cwd: rig.root, extensions: [contextMode(true), kernelExtension(rig.loadDir)] });
    await fake.start();
    await fake.beforeAgentStart({ messageType: "user", prompt: "one" });
    expect(stateLines()).toEqual([]);
    const lines = rig.warn.mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith("[context-manager]"));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("state: refused");
    expect(lines[0]).toContain("context-mode");
  });

  it("an `active` → `refused` transition logs once, after the one state line", async () => {
    spyInfo();
    const late = contextMode(false);
    const fake = createFakePi({ cwd: rig.root, extensions: [late, kernelExtension(rig.loadDir)] });
    await fake.start();
    await fake.beforeAgentStart({ messageType: "user", prompt: "one" });
    expect(stateLines()).toHaveLength(1);
    late.registerLate();
    await fake.beforeAgentStart({ messageType: "user", prompt: "two" });
    await fake.beforeAgentStart({ messageType: "user", prompt: "three" });
    const lines = rig.warn.mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith("[context-manager]"));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("state: active → refused");
    expect(stateLines()).toHaveLength(1);
  });

  it("a kernel loaded with the flag on but a session whose cwd has it off logs `disabled` with the reason", async () => {
    spyInfo();
    delete process.env.PI_CONTEXT_MANAGER;
    mkdirSync(join(rig.loadDir, ".pi", "dashboard"), { recursive: true });
    writeFileSync(join(rig.loadDir, ".pi", "dashboard", "context_manager.json"), JSON.stringify({ enabled: true })); // on at load
    writeConfig({ enabled: false }); // off for the session's cwd
    const fake = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir)] });
    await fake.start();
    expect(stateLines()).toHaveLength(1);
    expect(stateLines()[0]).toMatch(/^\[context-manager\] state: disabled \(.+\)$/);
  });
});
