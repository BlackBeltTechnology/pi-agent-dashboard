import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ConfigError, isTrusted } from "@blackbelt-technology/pi-dashboard-openspec-pipeline/trust-core.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PIPELINE_TRUST_HTTP_SLOTS,
  PIPELINE_TRUST_RATE_MAX,
  PIPELINE_TRUST_RATE_WINDOW_MS,
  PIPELINE_TRUST_TTL_MS,
  type PipelineTrustChange,
  type PipelineTrustCore,
  type PipelineTrustCreateInput,
  type PipelineTrustCreateResult,
  type PipelineTrustDeps,
  PipelineTrustRegistry,
  type PipelineTrustView,
  pipelineTrustPhrase,
} from "../pipeline-trust-registry.js";
import type { HostGateMode } from "../prompt-channel.js";

/**
 * Pipeline-trust registry (change: dashboard-grant-pipeline-trust, tasks 2.2/2.4/2.5-2.13;
 * test-plan #E7-#E12, #E17, #E19, #X1). The trust core is a fake over an in-memory world (a
 * config hash per checkout, a trust set); time is the vitest fake clock the registry reads.
 */

const MIN = 60_000;
const T0 = 1_000_000;
const H1 = `6af91300${"0".repeat(56)}`;
const H2 = `7b02c4d1${"1".repeat(56)}`;
const MAIN = "/w/main";
const TRUST_FILE = "/home/u/.pi/openspec-pipeline-trust.json";

interface World {
  /** checkout root → commandsHash (absent ⇒ no config). */
  hashes: Map<string, string>;
  /** checkout root → what `resolveConfigIn` throws. */
  invalid: Map<string, ConfigError>;
  /** checkout root → main root (default `MAIN`). */
  mainRoots: Map<string, string>;
  gitDown: boolean;
  /** `mainRoot\0hash` entries. */
  trusted: Set<string>;
  writes: Array<[string, string]>;
  writeFails: boolean;
  resolveCalls: number;
  recordCalls: number;
}

interface State {
  kill: boolean;
  prompt: boolean;
  mode: HostGateMode;
  operators: number;
  electron: boolean;
  bootParentAlive: boolean;
  admitted: boolean;
}

interface Harness {
  reg: PipelineTrustRegistry;
  world: World;
  state: State;
  logs: string[];
  events: PipelineTrustChange[];
  readmit: ReturnType<typeof vi.fn>;
}

const key = (mainRoot: string, hash: string) => `${mainRoot}\u0000${hash}`;
const root = (n: string) => `/w/${n}`;
const phraseOf = (hash: string) => `trust ${hash.slice(0, 8)}`;

function mk(over: Partial<Omit<PipelineTrustDeps, "core">> & { core?: Partial<PipelineTrustCore> } = {}): Harness {
  const world: World = {
    hashes: new Map(),
    invalid: new Map(),
    mainRoots: new Map(),
    gitDown: false,
    trusted: new Set(),
    writes: [],
    writeFails: false,
    resolveCalls: 0,
    recordCalls: 0,
  };
  const state: State = {
    kill: false,
    prompt: true,
    mode: "enforce",
    operators: 1,
    electron: false,
    bootParentAlive: false,
    admitted: true,
  };
  const logs: string[] = [];
  const events: PipelineTrustChange[] = [];
  const core: PipelineTrustCore = {
    resolveConfigIn(cwd) {
      world.resolveCalls += 1;
      const bad = world.invalid.get(cwd);
      if (bad) throw bad;
      const hash = world.hashes.get(cwd);
      if (!hash) throw new ConfigError([`.pi/openspec-pipeline.json not found (searched from ${cwd})`], 3);
      return { projectRoot: cwd, commandsHash: hash };
    },
    describeTrusted: (r) => [`verify.test = ${JSON.stringify(`npm test #${r.commandsHash.slice(0, 4)}`)}`, 'gates.deps.enabled = true'],
    async findMainRootAsync(cwd) {
      if (world.gitDown) throw Object.assign(new Error("git unavailable: timed out"), { code: "git_unavailable" });
      return world.mainRoots.get(cwd) ?? MAIN;
    },
    isTrusted: (m, h) => world.trusted.has(key(m, h)),
    async recordTrust(m, h) {
      world.recordCalls += 1;
      if (world.writeFails) throw new Error("EACCES");
      world.writes.push([m, h]);
      world.trusted.add(key(m, h));
    },
    trustFilePath: () => TRUST_FILE,
  };
  const readmit = vi.fn(async () => state.admitted);
  const { core: coreOver, ...depsOver } = over;
  const reg = new PipelineTrustRegistry({
    ladder: {
      killSwitch: () => state.kill,
      promptEnabled: () => state.prompt,
      hostGateMode: () => state.mode,
      operatorCount: () => state.operators,
    },
    core: { ...core, ...coreOver },
    readmit,
    realpath: (p) => p,
    electronInstance: () => state.electron,
    bootParentAlive: () => state.bootParentAlive,
    log: (l) => logs.push(l),
    ...depsOver,
  });
  reg.onChange((e) => events.push(e));
  return { reg, world, state, logs, events, readmit };
}

/** Give `r` a config with `hash` and return the create input for it. */
function cfg(h: Harness, r: string, hash: string, mainRoot?: string): void {
  h.world.hashes.set(r, hash);
  if (mainRoot) h.world.mainRoots.set(r, mainRoot);
}

const http = (r: string, extra: Partial<PipelineTrustCreateInput> = {}): PipelineTrustCreateInput => ({
  origin: "http",
  canonCwd: r,
  trustFile: TRUST_FILE,
  ...extra,
});
const ws = (r: string, extra: Partial<PipelineTrustCreateInput> = {}): PipelineTrustCreateInput => ({
  origin: "ws",
  canonCwd: r,
  ...extra,
});

const okView = (r: PipelineTrustCreateResult): PipelineTrustView => {
  if (!r.ok) throw new Error(`create refused: ${r.code}`);
  return r.request;
};
const code = (r: PipelineTrustCreateResult): string => (r.ok ? "ok" : r.code);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("PipelineTrustRegistry — keys and supersede (#E8, task 2.5)", () => {
  it("same projectRoot+hash returns the pending id; a new hash supersedes the older request", async () => {
    const h = mk();
    cfg(h, root("a"), H1);
    const a = okView(await h.reg.create(http(root("a"))));
    expect(a.state).toBe("pending");

    const again = await h.reg.create(http(root("a")));
    expect(again.ok && again.created).toBe(false);
    expect(okView(again).id).toBe(a.id);
    expect(h.reg.pendingSnapshot()).toHaveLength(1);

    cfg(h, root("a"), H2);
    const b = okView(await h.reg.create(http(root("a"))));
    expect(b.id).not.toBe(a.id);
    expect(h.reg.get(a.id)?.state).toBe("superseded");
    expect(h.reg.get(b.id)?.state).toBe("pending");
    expect(h.reg.pendingSnapshot().map((p) => p.id)).toEqual([b.id]);
    expect(h.events.map((e) => [e.type, e.type === "state" ? e.state : "-"])).toEqual([
      ["created", "-"],
      ["state", "superseded"],
      ["created", "-"],
    ]);
  });
});

describe("PipelineTrustRegistry — HTTP slots (#E9, task 2.6)", () => {
  it("accepts two HTTP creates for distinct roots and refuses the third (slots_full)", async () => {
    const h = mk();
    for (const n of ["a", "b", "c"]) cfg(h, root(n), H1, `/w/main-${n}`);
    expect(PIPELINE_TRUST_HTTP_SLOTS).toBe(2);
    expect(code(await h.reg.create(http(root("a"))))).toBe("ok");
    expect(code(await h.reg.create(http(root("b"))))).toBe("ok");
    const third = await h.reg.create(http(root("c")));
    expect(code(third)).toBe("slots_full");
    expect(h.reg.pendingSnapshot()).toHaveLength(2);
  });

  it("frees a slot when a request is superseded by the same root (no net growth)", async () => {
    const h = mk();
    cfg(h, root("a"), H1);
    cfg(h, root("b"), H1);
    await h.reg.create(http(root("a")));
    await h.reg.create(http(root("b")));
    cfg(h, root("a"), H2);
    expect(code(await h.reg.create(http(root("a"))))).toBe("ok");
    expect(h.reg.pendingSnapshot()).toHaveLength(2);
  });
});

describe("PipelineTrustRegistry — HTTP rate limit (#E10, task 2.7)", () => {
  it("refuses a 4th HTTP create for one projectRoot within 10 min; accepts it at 10 min + 1 ms", async () => {
    const h = mk();
    expect(PIPELINE_TRUST_RATE_MAX).toBe(3);
    const hashes = [H1, H2, `8c13d5e2${"2".repeat(56)}`, `9d24e6f3${"3".repeat(56)}`];
    for (let i = 0; i < 3; i++) {
      cfg(h, root("a"), hashes[i]);
      expect(code(await h.reg.create(http(root("a"))))).toBe("ok");
    }
    cfg(h, root("a"), hashes[3]);
    const refused = await h.reg.create(http(root("a")));
    expect(code(refused)).toBe("rate_limited");
    expect(!refused.ok && refused.retryAfterMs).toBe(PIPELINE_TRUST_RATE_WINDOW_MS);

    vi.setSystemTime(T0 + 10 * MIN);
    expect(code(await h.reg.create(http(root("a"))))).toBe("rate_limited");
    vi.setSystemTime(T0 + 10 * MIN + 1);
    expect(code(await h.reg.create(http(root("a"))))).toBe("ok");
  });

  it("does not count a same-key repeat, and never rate-limits WS opens", async () => {
    const h = mk();
    cfg(h, root("a"), H1);
    for (let i = 0; i < 5; i++) expect(code(await h.reg.create(http(root("a"))))).toBe("ok");
    const hashes = [H2, `8c13d5e2${"2".repeat(56)}`, `9d24e6f3${"3".repeat(56)}`, `ad35f704${"4".repeat(56)}`];
    for (const hash of hashes) {
      cfg(h, root("w"), hash);
      expect(code(await h.reg.create(ws(root("w"))))).toBe("ok");
    }
  });
});

describe("PipelineTrustRegistry — human slots (#E11, task 2.8)", () => {
  it("keeps two WS slots apart from the HTTP pool: 2 open, 3rd refused, HTTP usage unchanged", async () => {
    const h = mk();
    for (const n of ["a", "b", "c", "d", "e"]) cfg(h, root(n), H1, `/w/main-${n}`);
    await h.reg.create(http(root("a")));
    await h.reg.create(http(root("b")));
    expect(code(await h.reg.create(http(root("c"))))).toBe("slots_full");

    expect(code(await h.reg.create(ws(root("c"))))).toBe("ok");
    expect(code(await h.reg.create(ws(root("d"))))).toBe("ok");
    expect(code(await h.reg.create(ws(root("e"))))).toBe("slots_full");
    expect(h.reg.pendingSnapshot().filter((p) => ["a", "b"].includes(p.projectRoot.slice(3)))).toHaveLength(2);
    expect(h.reg.pendingSnapshot()).toHaveLength(4);
  });
});

describe("PipelineTrustRegistry — TTL (#E12, task 2.9)", () => {
  it("approves at 9:59.999 and refuses `expired` at 10:00.001, trust unchanged", async () => {
    const h = mk();
    cfg(h, root("a"), H1);
    cfg(h, root("b"), H1, "/w/main-b");
    const a = okView(await h.reg.create(http(root("a"))));
    const b = okView(await h.reg.create(http(root("b"))));
    expect(a.expiresAt - a.createdAt).toBe(PIPELINE_TRUST_TTL_MS);

    vi.setSystemTime(T0 + 10 * MIN - 1);
    expect((await h.reg.approve(a.id, phraseOf(H1), "ws")).ok).toBe(true);
    expect(h.world.writes).toEqual([[MAIN, H1]]);

    vi.setSystemTime(T0 + 10 * MIN + 1);
    const late = await h.reg.approve(b.id, phraseOf(H1), "ws");
    expect(late).toMatchObject({ ok: false, code: "expired" });
    expect(h.world.writes).toHaveLength(1);
    expect(h.reg.get(b.id)?.state).toBe("expired");
    expect(h.events.at(-1)).toMatchObject({ type: "state", id: b.id, state: "expired" });
  });

  it("keeps terminal states 10 minutes, then forgets them", async () => {
    const h = mk();
    cfg(h, root("a"), H1);
    const a = okView(await h.reg.create(http(root("a"))));
    h.reg.deny(a.id, "ws");
    vi.setSystemTime(T0 + 10 * MIN - 1);
    expect(h.reg.get(a.id)?.state).toBe("denied");
    vi.setSystemTime(T0 + 10 * MIN + 1);
    expect(h.reg.get(a.id)).toBeUndefined();
  });
});

describe("PipelineTrustRegistry — first terminal transition wins (#E17, task 2.10)", () => {
  it.each(["denied", "expired", "superseded"] as const)("a late approve of a %s request is refused and the state is unchanged", async (end) => {
    const h = mk();
    cfg(h, root("a"), H1);
    const a = okView(await h.reg.create(http(root("a"))));
    if (end === "denied") h.reg.deny(a.id, "ws");
    if (end === "expired") vi.setSystemTime(T0 + PIPELINE_TRUST_TTL_MS + 1);
    if (end === "superseded") {
      cfg(h, root("a"), H2);
      await h.reg.create(http(root("a")));
    }
    const late = await h.reg.approve(a.id, phraseOf(H1), "ws");
    expect(late).toMatchObject({ ok: false, code: end === "expired" ? "expired" : "not_pending" });
    expect(h.reg.get(a.id)?.state).toBe(end);
    expect(h.world.writes).toEqual([]);
    expect(h.reg.deny(a.id, "ws")).toMatchObject({ ok: false });
    expect(h.reg.get(a.id)?.state).toBe(end);
  });

  it("an approved request cannot be denied afterwards", async () => {
    const h = mk();
    cfg(h, root("a"), H1);
    const a = okView(await h.reg.create(http(root("a"))));
    expect((await h.reg.approve(a.id, phraseOf(H1), "ws")).ok).toBe(true);
    expect(h.reg.deny(a.id, "ws")).toMatchObject({ ok: false, code: "not_pending" });
    expect(h.reg.get(a.id)?.state).toBe("approved");
  });

  it("an unknown id is not_found", async () => {
    const h = mk();
    expect(await h.reg.approve("nope", "trust 00000000", "ws")).toMatchObject({ ok: false, code: "not_found" });
    expect(h.reg.deny("nope", "ws")).toMatchObject({ ok: false, code: "not_found" });
  });
});

describe("PipelineTrustRegistry — eligibility ladder (#E7, task 2.11)", () => {
  type Case = { name: string; set: (s: State) => void; httpCode: string; wsCode: string };
  const cases: Case[] = [
    { name: "kill switch", set: (s) => (s.kill = true), httpCode: "disabled", wsCode: "disabled" },
    { name: "host gate report", set: (s) => (s.mode = "report"), httpCode: "report_mode", wsCode: "report_mode" },
    { name: "no approver", set: (s) => (s.operators = 0), httpCode: "no_operator", wsCode: "no_operator" },
    { name: "prompting disabled", set: (s) => (s.prompt = false), httpCode: "prompting_disabled", wsCode: "ok" },
  ];
  it.each(cases)("$name × HTTP and WS", async ({ set, httpCode, wsCode }) => {
    const h = mk();
    cfg(h, root("a"), H1);
    set(h.state);
    expect(code(await h.reg.create(http(root("a"))))).toBe(httpCode);
    expect(code(await h.reg.create(ws(root("a"))))).toBe(wsCode);
    if (httpCode !== "ok" && wsCode !== "ok") {
      expect(h.reg.pendingSnapshot()).toHaveLength(0);
      expect(h.world.resolveCalls).toBe(0);
    }
  });

  it("a live Electron boot parent counts as the approver when no operator socket is connected", async () => {
    const h = mk();
    cfg(h, root("a"), H1);
    h.state.operators = 0;
    h.state.electron = true;
    h.state.bootParentAlive = true;
    expect(code(await h.reg.create(http(root("a"))))).toBe("ok");
    h.state.bootParentAlive = false;
    cfg(h, root("b"), H1, "/w/main-b");
    expect(code(await h.reg.create(http(root("b"))))).toBe("no_operator");
  });

  it("re-runs the ladder at approve (a kill switch raised while pending refuses; prompting toggle is HTTP-only)", async () => {
    const h = mk();
    cfg(h, root("a"), H1);
    const a = okView(await h.reg.create(http(root("a"))));
    h.state.prompt = false;
    h.state.kill = true;
    expect(await h.reg.approve(a.id, phraseOf(H1), "ws")).toMatchObject({ ok: false, code: "disabled" });
    h.state.kill = false;
    expect((await h.reg.approve(a.id, phraseOf(H1), "ws")).ok).toBe(true);
  });
});

describe("PipelineTrustRegistry — trust written elsewhere (#X1, task 2.12)", () => {
  it("moves a pending request to approved within 2 s and emits the state change", async () => {
    const h = mk();
    cfg(h, root("a"), H1);
    const a = okView(await h.reg.create(http(root("a"))));
    h.world.trusted.add(key(MAIN, H1)); // the terminal path wrote the file directly

    await vi.advanceTimersByTimeAsync(1_999);
    expect(h.reg.get(a.id)?.state).toBe("pending");
    await vi.advanceTimersByTimeAsync(1);
    expect(h.reg.get(a.id)?.state).toBe("approved");
    expect(h.events.at(-1)).toMatchObject({ type: "state", id: a.id, state: "approved" });
    expect(h.world.recordCalls).toBe(0);
  });

  it("stops observing once nothing is pending, and expires requests from the same timer", async () => {
    const h = mk();
    cfg(h, root("a"), H1);
    const a = okView(await h.reg.create(http(root("a"))));
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(10 * MIN + 2_000);
    expect(h.reg.get(a.id)?.state).toBe("expired");
    expect(vi.getTimerCount()).toBe(0);
    h.reg.dispose();
  });
});

describe("PipelineTrustRegistry — native-only (#E19, task 2.13)", () => {
  const matrix: Array<[boolean, boolean, boolean]> = [
    [false, false, false],
    [false, true, false],
    [true, false, false],
    [true, true, true],
  ];
  it.each(matrix)("env set=%s × boot parent alive=%s ⇒ native_only=%s", async (electron, alive, native) => {
    const h = mk();
    cfg(h, root("a"), H1);
    const a = okView(await h.reg.create(ws(root("a"))));
    h.state.electron = electron;
    h.state.bootParentAlive = alive;
    expect(h.reg.nativeOnly()).toBe(native);
    expect(h.reg.get(a.id)?.nativeOnly).toBe(native);
    expect(h.reg.pendingSnapshot()[0]?.nativeOnly).toBe(native);
    const r = await h.reg.approve(a.id, phraseOf(H1), "ws");
    if (native) {
      expect(r).toMatchObject({ ok: false, code: "native_only" });
      expect(h.world.writes).toEqual([]);
      expect(h.reg.get(a.id)?.state).toBe("pending");
    } else {
      expect(r.ok).toBe(true);
      expect(h.world.writes).toEqual([[MAIN, H1]]);
    }
  });
});

describe("PipelineTrustRegistry — creation refusals", () => {
  it("answers other_trust_file when the caller's trust file is not the server's, before anything is created", async () => {
    const h = mk();
    cfg(h, root("a"), H1);
    const r = await h.reg.create(http(root("a"), { trustFile: "/home/other/.pi/openspec-pipeline-trust.json" }));
    expect(code(r)).toBe("other_trust_file");
    expect(h.reg.pendingSnapshot()).toHaveLength(0);
    expect(h.events).toEqual([]);
  });

  it("requires trustFile for an HTTP create (fail closed) but not for a WS open", async () => {
    const h = mk();
    cfg(h, root("a"), H1);
    expect(code(await h.reg.create({ origin: "http", canonCwd: root("a") }))).toBe("other_trust_file");
    expect(code(await h.reg.create(ws(root("a"))))).toBe("ok");
  });

  it("compares trust files by realpath (a symlinked HOME is the same file)", async () => {
    const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pi-ptr-")));
    try {
      const realHome = path.join(tmp, "real");
      fs.mkdirSync(path.join(realHome, ".pi"), { recursive: true });
      fs.symlinkSync(realHome, path.join(tmp, "link"));
      const real = path.join(realHome, ".pi", "openspec-pipeline-trust.json");
      const viaLink = path.join(tmp, "link", ".pi", "openspec-pipeline-trust.json");
      // the registry's own trust file is the real path; the caller names it through the symlink (file not created yet)
      const h = mk({ realpath: undefined, core: { trustFilePath: () => real } });
      cfg(h, root("a"), H1);
      expect(code(await h.reg.create(http(root("a"), { trustFile: viaLink })))).toBe("ok");
      expect(code(await h.reg.create(http(root("b"), { trustFile: path.join(tmp, "elsewhere.json") })))).toBe("other_trust_file");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("refuses hash_mismatch when the supplied hash differs, and accepts a matching one", async () => {
    const h = mk();
    cfg(h, root("a"), H1);
    expect(code(await h.reg.create(http(root("a"), { suppliedHash: H2 })))).toBe("hash_mismatch");
    expect(h.reg.pendingSnapshot()).toHaveLength(0);
    expect(code(await h.reg.create(http(root("a"), { suppliedHash: H1 })))).toBe("ok");
  });

  it("refuses already_trusted when the hash is trusted under mainRoot", async () => {
    const h = mk();
    cfg(h, root("a"), H1);
    h.world.trusted.add(key(MAIN, H1));
    expect(code(await h.reg.create(http(root("a"))))).toBe("already_trusted");
    expect(h.reg.pendingSnapshot()).toHaveLength(0);
  });

  it("refuses no_config without a config, config_invalid with the resolver's lines, git_unavailable on git failure", async () => {
    const h = mk();
    expect(code(await h.reg.create(http(root("none"))))).toBe("no_config");

    h.world.invalid.set(root("bad"), new ConfigError(["verify.test: expected string, got number", "gates: unknown key"]));
    const bad = await h.reg.create(http(root("bad")));
    expect(bad).toMatchObject({ ok: false, code: "config_invalid", lines: ["verify.test: expected string, got number", "gates: unknown key"] });

    cfg(h, root("a"), H1);
    h.world.gitDown = true;
    expect(code(await h.reg.create(http(root("a"))))).toBe("git_unavailable");
    expect(h.reg.pendingSnapshot()).toHaveLength(0);
    expect(h.events).toEqual([]);
  });

  it("derives lines, projectRoot, mainRoot and hash itself and carries no requester text", async () => {
    const h = mk();
    cfg(h, root("a"), H1, "/w/main-a");
    const extra = { lines: ["evil = 1"], reason: "please trust me", requesterNote: "x" } as unknown as Partial<PipelineTrustCreateInput>;
    const v = okView(await h.reg.create(http(root("a"), extra)));
    expect(Object.keys(v).sort()).toEqual(
      ["commandsHash", "createdAt", "expiresAt", "id", "lines", "mainRoot", "nativeOnly", "origin", "projectRoot", "state"].sort(),
    );
    expect(v).toMatchObject({ projectRoot: root("a"), mainRoot: "/w/main-a", commandsHash: H1, state: "pending", origin: "http" });
    expect(v.lines).toEqual(['verify.test = "npm test #6af9"', "gates.deps.enabled = true"]);
    expect(JSON.stringify(v)).not.toMatch(/evil|trust me/);
  });
});

describe("PipelineTrustRegistry — approve order (D3)", () => {
  it("refuses a wrong phrase (exact match only) and records nothing", async () => {
    const h = mk();
    cfg(h, root("a"), H1);
    const a = okView(await h.reg.create(ws(root("a"))));
    expect(pipelineTrustPhrase(H1)).toBe("trust 6af91300");
    for (const p of ["trust 6af9130", "trust 6af913000", "Trust 6af91300", "trust  6af91300", " trust 6af91300", ""]) {
      expect(await h.reg.approve(a.id, p, "ws")).toMatchObject({ ok: false, code: "phrase" });
    }
    expect(h.world.writes).toEqual([]);
    expect(h.reg.get(a.id)?.state).toBe("pending");
    expect(await h.reg.approve(a.id, "trust 6af91300", "ws")).toMatchObject({ ok: true });
    expect(h.world.writes).toEqual([[MAIN, H1]]);
    expect(h.events.at(-1)).toMatchObject({ type: "state", id: a.id, state: "approved" });
  });

  it("refuses hash_mismatch when the config changed after create, and records nothing", async () => {
    const h = mk();
    cfg(h, root("a"), H1);
    const a = okView(await h.reg.create(ws(root("a"))));
    cfg(h, root("a"), H2);
    expect(await h.reg.approve(a.id, phraseOf(H1), "ws")).toMatchObject({ ok: false, code: "hash_mismatch" });
    expect(h.world.writes).toEqual([]);
    expect(h.reg.get(a.id)?.state).toBe("pending");
  });

  it("refuses hash_mismatch when the config disappeared or went invalid, and when mainRoot changed", async () => {
    const h = mk();
    cfg(h, root("a"), H1);
    const a = okView(await h.reg.create(ws(root("a"))));
    h.world.hashes.delete(root("a"));
    expect(await h.reg.approve(a.id, phraseOf(H1), "ws")).toMatchObject({ ok: false, code: "hash_mismatch" });
    cfg(h, root("a"), H1, "/w/elsewhere");
    expect(await h.reg.approve(a.id, phraseOf(H1), "ws")).toMatchObject({ ok: false, code: "hash_mismatch" });
    h.world.gitDown = true;
    expect(await h.reg.approve(a.id, phraseOf(H1), "ws")).toMatchObject({ ok: false, code: "git_unavailable" });
    expect(h.world.writes).toEqual([]);
  });

  it("re-admits the stored projectRoot before settling and refuses when it is no longer admitted", async () => {
    const h = mk();
    cfg(h, root("a"), H1);
    const a = okView(await h.reg.create(ws(root("a"))));
    h.state.admitted = false;
    expect(await h.reg.approve(a.id, phraseOf(H1), "ws")).toMatchObject({ ok: false, code: "cwd_not_admitted" });
    expect(h.readmit).toHaveBeenCalledWith(root("a"));
    expect(h.world.writes).toEqual([]);
    h.state.admitted = true;
    expect((await h.reg.approve(a.id, phraseOf(H1), "ws")).ok).toBe(true);
  });

  it("checks the phrase only after the ladder and the native-only gate", async () => {
    const h = mk();
    cfg(h, root("a"), H1);
    const a = okView(await h.reg.create(ws(root("a"))));
    h.state.electron = true;
    h.state.bootParentAlive = true;
    expect(await h.reg.approve(a.id, "wrong", "ws")).toMatchObject({ ok: false, code: "native_only" });
    h.state.operators = 0;
    h.state.kill = true;
    expect(await h.reg.approve(a.id, "wrong", "ws")).toMatchObject({ ok: false, code: "disabled" });
    h.state.kill = false;
    h.state.electron = false;
    expect(await h.reg.approve(a.id, "wrong", "ws")).toMatchObject({ ok: false, code: "no_operator" });
  });

  it("keeps the request pending and answers write_failed when the trust write fails", async () => {
    const h = mk();
    cfg(h, root("a"), H1);
    const a = okView(await h.reg.create(ws(root("a"))));
    h.world.writeFails = true;
    expect(await h.reg.approve(a.id, phraseOf(H1), "ws")).toMatchObject({ ok: false, code: "write_failed" });
    expect(h.reg.get(a.id)?.state).toBe("pending");
    h.world.writeFails = false;
    expect((await h.reg.approve(a.id, phraseOf(H1), "ws")).ok).toBe(true);
  });

  it("writes once for two concurrent approvals", async () => {
    const h = mk();
    cfg(h, root("a"), H1);
    const a = okView(await h.reg.create(ws(root("a"))));
    const [x, y] = await Promise.all([h.reg.approve(a.id, phraseOf(H1), "ws"), h.reg.approve(a.id, phraseOf(H1), "ws")]);
    expect([x.ok, y.ok].filter(Boolean)).toHaveLength(1);
    expect(h.world.recordCalls).toBe(1);
  });

  it("deny records nothing and emits `denied`", async () => {
    const h = mk();
    cfg(h, root("a"), H1);
    const a = okView(await h.reg.create(ws(root("a"))));
    expect(h.reg.deny(a.id, "ws")).toMatchObject({ ok: true });
    expect(h.reg.get(a.id)?.state).toBe("denied");
    expect(h.world.writes).toEqual([]);
    expect(h.events.at(-1)).toMatchObject({ type: "state", id: a.id, state: "denied" });
  });
});

describe("PipelineTrustRegistry — native results and listing", () => {
  it("lists pending requests for the desktop app with only server-derived fields", async () => {
    const h = mk();
    cfg(h, root("a"), H1, "/w/main-a");
    const a = okView(await h.reg.create(http(root("a"))));
    expect(h.reg.nativePending()).toEqual([
      {
        id: a.id,
        projectRoot: root("a"),
        mainRoot: "/w/main-a",
        commandsHash: H1,
        lines: a.lines,
        createdAt: a.createdAt,
        expiresAt: a.expiresAt,
      },
    ]);
    h.reg.deny(a.id, "ws");
    expect(h.reg.nativePending()).toEqual([]);
  });

  it("`trusted` is accepted only when the hash is already trusted; otherwise the request stays pending", async () => {
    const h = mk();
    cfg(h, root("a"), H1);
    const a = okView(await h.reg.create(http(root("a"))));
    expect(h.reg.markNativeResult(a.id, "trusted")).toMatchObject({ ok: false, code: "not_trusted" });
    expect(h.reg.get(a.id)?.state).toBe("pending");
    expect(h.world.recordCalls).toBe(0);

    h.world.trusted.add(key(MAIN, H1));
    expect(h.reg.markNativeResult(a.id, "trusted")).toMatchObject({ ok: true });
    expect(h.reg.get(a.id)?.state).toBe("approved");
    expect(h.world.recordCalls).toBe(0);
  });

  it("`denied` only ends the request; unknown and settled ids are refused", async () => {
    const h = mk();
    cfg(h, root("a"), H1);
    const a = okView(await h.reg.create(http(root("a"))));
    expect(h.reg.markNativeResult(a.id, "denied")).toMatchObject({ ok: true });
    expect(h.reg.get(a.id)?.state).toBe("denied");
    expect(h.reg.markNativeResult(a.id, "denied")).toMatchObject({ ok: false, code: "not_pending" });
    expect(h.reg.markNativeResult("nope", "denied")).toMatchObject({ ok: false, code: "not_found" });
  });
});

describe("PipelineTrustRegistry — status (D7)", () => {
  it("reports hasConfig / valid / trusted without creating a request", async () => {
    const h = mk();
    expect(await h.reg.status(root("none"))).toEqual({ ok: true, hasConfig: false, valid: false, trusted: false, projectRoot: null, mainRoot: null });
    h.world.invalid.set(root("bad"), new ConfigError(["x: bad"]));
    expect(await h.reg.status(root("bad"))).toEqual({ ok: true, hasConfig: true, valid: false, trusted: false, projectRoot: null, mainRoot: null });
    cfg(h, root("a"), H1);
    expect(await h.reg.status(root("a"))).toEqual({ ok: true, hasConfig: true, valid: true, trusted: false, projectRoot: root("a"), mainRoot: MAIN });
    h.world.trusted.add(key(MAIN, H1));
    expect(await h.reg.status(root("a"))).toMatchObject({ trusted: true });
    h.world.gitDown = true;
    expect(await h.reg.status(root("a"))).toEqual({ ok: false, code: "git_unavailable" });
    expect(h.reg.pendingSnapshot()).toHaveLength(0);
  });
});

describe("PipelineTrustRegistry — logging and stats", () => {
  it("logs create, settle and refusal with the reason", async () => {
    const h = mk();
    cfg(h, root("a"), H1);
    h.state.kill = true;
    await h.reg.create(http(root("a")));
    h.state.kill = false;
    const a = okView(await h.reg.create(http(root("a"))));
    await h.reg.approve(a.id, "bad", "ws");
    await h.reg.approve(a.id, phraseOf(H1), "ws");
    const text = h.logs.join("\n");
    expect(text).toMatch(/\[pipeline-trust\] refused .*reason=disabled/);
    expect(text).toMatch(new RegExp(`\\[pipeline-trust\\] created id=${a.id} .*origin=http`));
    expect(text).toMatch(new RegExp(`\\[pipeline-trust\\] refused id=${a.id} .*reason=phrase`));
    expect(text).toMatch(new RegExp(`\\[pipeline-trust\\] settled id=${a.id} state=approved via=ws`));
  });

  it("counts dropped responses and refusals", async () => {
    const h = mk();
    h.reg.recordDroppedResponse();
    await h.reg.create(http(root("none")));
    expect(h.reg.stats()).toMatchObject({ pending: 0, droppedResponses: 1, refused: 1, created: 0 });
  });
});

describe("PipelineTrustRegistry — default trust core (real git, real config, real trust file)", () => {
  it("creates from a real checkout, approves with the phrase and records trust under mainRoot", async () => {
    const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pi-ptr-real-")));
    const home = process.env.HOME;
    try {
      process.env.HOME = path.join(tmp, "home");
      const repo = path.join(tmp, "repo");
      fs.mkdirSync(path.join(repo, ".pi"), { recursive: true });
      fs.mkdirSync(path.join(repo, ".git"), { recursive: true });
      fs.writeFileSync(path.join(repo, ".pi", "openspec-pipeline.json"), JSON.stringify({ version: 1 }));
      const { execFileSync } = await import("node:child_process");
      execFileSync("git", ["init", "-q"], { cwd: repo });
      const trustFile = path.join(process.env.HOME, ".pi", "openspec-pipeline-trust.json");

      const reg = new PipelineTrustRegistry({
        ladder: { killSwitch: () => false, promptEnabled: () => true, hostGateMode: () => "enforce", operatorCount: () => 1 },
        readmit: async () => true,
        electronInstance: () => false,
        bootParentAlive: () => false,
        log: () => {},
      });
      const v = okView(await reg.create({ origin: "http", canonCwd: repo, trustFile }));
      expect(v.projectRoot).toBe(repo);
      expect(v.mainRoot).toBe(repo);
      expect(v.lines.length).toBeGreaterThan(0);
      expect(isTrusted(repo, v.commandsHash)).toBe(false);
      expect((await reg.approve(v.id, pipelineTrustPhrase(v.commandsHash), "ws")).ok).toBe(true);
      expect(isTrusted(repo, v.commandsHash)).toBe(true);
      expect(code(await reg.create({ origin: "http", canonCwd: repo, trustFile }))).toBe("already_trusted");
      reg.dispose();
    } finally {
      if (home === undefined) delete process.env.HOME;
      else process.env.HOME = home;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
