/**
 * `pi-blender` CLI dispatch, `ensure`, `status` and the rule that nothing registers implicitly.
 * Registration itself is in mcp-register.test.ts.
 *
 * See change: add-blender-wasm-mcp (test-plan E56–E58, E62; tasks 5.5–5.7, 5.11).
 * See change: add-sculta-modelling (test-plan E61–E65, E67–E69, E72; tasks 5.4–5.8, 5.10–5.13).
 */
import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type CliDeps, main, USAGE } from "../bin/blender.js";
import type { CompanionAsset, CompanionPin } from "../companion/pin.js";
import type { ProbeResult } from "../host/probe.js";
import { PIN } from "../pin.js";
import { type ProvisionDeps, provision } from "../provision.js";
import { cacheStatus, type JspiMode } from "../report.js";
import { makeGlb, rendererKit, validGlb } from "./helpers/fake-renderer-kit.js";
import { gzipTar, makeRuntimeFixture, sha512Integrity, tarFile } from "./helpers/tar-fixtures.js";

const PKG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const LAUNCHER = path.join(PKG_DIR, "bin", "pi-blender");

const tmpDirs: string[] = [];
const tmp = (prefix = "blender-cli-"): string => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  tmpDirs.push(d);
  return d;
};
afterEach(() => {
  vi.unstubAllGlobals();
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

interface Harness {
  out: string[];
  err: string[];
  deps: Partial<CliDeps>;
  stdout: () => string;
  stderr: () => string;
}

function harness(extra: Partial<CliDeps> = {}): Harness {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    deps: { stdout: (t) => out.push(t), stderr: (t) => err.push(t), ...extra },
    stdout: () => out.join(""),
    stderr: () => err.join(""),
  };
}

const probeOf = (mode: JspiMode): (() => Promise<ProbeResult>) => async () => ({ mode, node: "v24.0.0-test" });

/** Real `provision`/`cacheStatus` over a fixture pin and a tmp cache; every network access is `fetchSpy`. */
function realProvisioning(fetchImpl?: typeof fetch) {
  const fx = makeRuntimeFixture();
  const home = tmp();
  const fetchSpy = vi.fn<typeof fetch>(fetchImpl ?? (async () => new Response(new Uint8Array(fx.tgz))));
  const provisionDeps: Partial<ProvisionDeps> = { env: { BLENDER_WASM_HOME: path.join(home, "cache") }, homedir: () => home, fetch: fetchSpy, pin: fx.pin, log: () => {} };
  const provisionSpy = vi.fn(() => provision(provisionDeps));
  return { fx, home, fetchSpy, provisionSpy, provisionDeps };
}

// ── E56 dispatch ─────────────────────────────────────────────────────────────

describe("dispatch", () => {
  it("E56/E61: `frobnicate` is an unknown command → usage on stderr, exit 1, nothing on stdout", async () => {
    const h = harness();
    expect(await main(["frobnicate"], h.deps)).toBe(1);
    expect(h.stderr()).toBe(USAGE);
    expect(h.stderr()).toMatch(/\bensure\b/);
    expect(h.stderr()).toMatch(/\bstatus\b/);
    expect(h.stderr()).toMatch(/\bmcp\b/);
    expect(h.stdout()).toBe("");
  });

  it("E56: no arguments → usage listing ensure/status/mcp on stderr, exit 1", async () => {
    const h = harness();
    expect(await main([], h.deps)).toBe(1);
    expect(h.stderr()).toBe(USAGE);
    for (const cmd of ["ensure", "status", "mcp"]) expect(h.stderr()).toContain(cmd);
    expect(h.stdout()).toBe("");
  });

  it("E56: --help (and -h) → usage, exit 0", async () => {
    for (const flag of ["--help", "-h"]) {
      const h = harness();
      expect(await main([flag], h.deps)).toBe(0);
      expect(h.stderr()).toBe(USAGE);
    }
  });

  it("E56: `mcp --help` prints usage and exits 0 without starting a server or registering", async () => {
    const runMcp = vi.fn(async () => 0);
    const register = vi.fn(() => 0);
    const h = harness({ runMcp, register });
    expect(await main(["mcp", "--help"], h.deps)).toBe(0);
    expect(h.stderr()).toBe(USAGE);
    expect(runMcp).not.toHaveBeenCalled();
    expect(register).not.toHaveBeenCalled();
  });

  it("E56: bin/pi-blender --help from a plain shell (no tsx, no NODE_OPTIONS) exits 0 with usage on stderr", () => {
    const r = spawnSync(process.execPath, [LAUNCHER, "--help"], { cwd: tmp(), encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "" }, timeout: 60_000 });
    expect(r.stderr).toContain("usage: pi-blender");
    expect(r.status).toBe(0);
  }, 90_000);

  it("E56/E61: bin/pi-blender with no command exits 1 and with `frobnicate` exits 1, usage on stderr", () => {
    for (const args of [[], ["frobnicate"]]) {
      const r = spawnSync(process.execPath, [LAUNCHER, ...args], { cwd: tmp(), encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "" }, timeout: 60_000 });
      expect(r.status, args.join(" ")).toBe(1);
      expect(r.stderr).toContain("usage: pi-blender");
      expect(r.stdout).toBe("");
    }
  }, 90_000);

  it("`mcp` option errors exit 1 without starting a server", async () => {
    for (const argv of [["mcp", "--root"], ["mcp", "--bogus"], ["mcp", "--root", "--register"]]) {
      const runMcp = vi.fn(async () => 0);
      const h = harness({ runMcp });
      expect(await main(argv, h.deps), argv.join(" ")).toBe(1);
      expect(runMcp).not.toHaveBeenCalled();
    }
  });

  it("`mcp [--root <dir>]` starts the server with the root; `--root=<dir>` is accepted", async () => {
    const runMcp = vi.fn(async () => 7);
    const h = harness({ runMcp });
    expect(await main(["mcp", "--root", "assets"], h.deps)).toBe(7);
    expect(await main(["mcp", "--root=other"], h.deps)).toBe(7);
    expect(await main(["mcp"], h.deps)).toBe(7);
    expect(runMcp.mock.calls.map((c) => (c as unknown as [{ root?: string }])[0].root)).toEqual(["assets", "other", undefined]);
  });

  it("`mcp --register --root <dir>` hands the root to the register dep", async () => {
    const register = vi.fn(() => 0);
    const runMcp = vi.fn(async () => 0);
    const h = harness({ register, runMcp });
    expect(await main(["mcp", "--register", "--root", "assets"], h.deps)).toBe(0);
    expect(register).toHaveBeenCalledWith({ root: "assets" });
    expect(runMcp).not.toHaveBeenCalled();
  });
});

// ── E57 ensure ───────────────────────────────────────────────────────────────

describe("ensure", () => {
  for (const mode of ["native", "flag"] as const) {
    it(`E57: JSPI ${mode} → provisions the runtime, \`ensure --json\` reports jspi:"${mode}", exit 0`, async () => {
      const p = realProvisioning();
      const h = harness({ probe: probeOf(mode), provision: p.provisionSpy });
      expect(await main(["ensure", "--json"], h.deps)).toBe(0);
      const report = JSON.parse(h.stdout()) as Record<string, unknown>;
      expect(report).toMatchObject({ version: p.fx.pin.version, source: "download", jspi: mode, licence: "GPL-3.0-or-later" });
      expect(typeof report.dir).toBe("string");
      expect(typeof report.bytes).toBe("number");
      expect(p.provisionSpy).toHaveBeenCalledTimes(1);
      expect(p.fetchSpy).toHaveBeenCalledTimes(1);

      // Second run: the cache is complete, so no further fetch; the report names the cache.
      const again = harness({ probe: probeOf(mode), provision: p.provisionSpy });
      expect(await main(["ensure", "--json"], again.deps)).toBe(0);
      expect(JSON.parse(again.stdout())).toMatchObject({ source: "cache", jspi: mode });
      expect(p.fetchSpy).toHaveBeenCalledTimes(1);
    });
  }

  it("E57: JSPI unavailable → exit 69, zero fetch and zero provision calls, stderr names Node/JSPI", async () => {
    const p = realProvisioning();
    const h = harness({ probe: probeOf("unavailable"), provision: p.provisionSpy });
    expect(await main(["ensure", "--json"], h.deps)).toBe(69);
    expect(p.fetchSpy).not.toHaveBeenCalled();
    expect(p.provisionSpy).not.toHaveBeenCalled();
    expect(h.stderr()).toMatch(/JSPI/);
    expect(h.stderr()).toMatch(/Node 24/);
    expect(JSON.parse(h.stdout())).toMatchObject({ code: "jspi-unavailable", jspi: "unavailable", node: "v24.0.0-test" });
    expect(fs.existsSync(path.join(p.home, "cache"))).toBe(false);
  });

  it("E57: unavailable without --json prints nothing on stdout", async () => {
    const p = realProvisioning();
    const h = harness({ probe: probeOf("unavailable"), provision: p.provisionSpy });
    expect(await main(["ensure"], h.deps)).toBe(69);
    expect(h.stdout()).toBe("");
    expect(p.fetchSpy).not.toHaveBeenCalled();
  });

  it("E57: a provisioning failure (integrity mismatch) → exit 69 with the machine code on stderr and in --json", async () => {
    const failing = vi.fn<typeof fetch>(async () => new Response(Buffer.from("not the pinned tarball")));
    const q = realProvisioning(failing);
    const h = harness({ probe: probeOf("native"), provision: q.provisionSpy });
    expect(await main(["ensure", "--json"], h.deps)).toBe(69);
    const body = JSON.parse(h.stdout()) as { code: string; message: string; jspi: string };
    expect(body.jspi).toBe("native");
    expect(body.code).toMatch(/^[a-z]+(-[a-z]+)*$/);
    expect(h.stderr()).toContain(`pi-blender: ${body.code}:`);
    expect(failing).toHaveBeenCalled();
  });

  it("E57: a rejected download → exit 69 (never an unhandled rejection)", async () => {
    const p = realProvisioning(async () => {
      throw new Error("network down");
    });
    const h = harness({ probe: probeOf("flag"), provision: () => provision({ ...p.provisionDeps, totalTimeoutMs: 2_000, stallTimeoutMs: 1_000 }) });
    expect(await main(["ensure"], h.deps)).toBe(69);
    expect(h.stderr()).toMatch(/^pi-blender: [a-z-]+: /m);
    expect(h.stdout()).toBe("");
  }, 30_000);

  it("`ensure` rejects unknown options with exit 1 before probing", async () => {
    const probe = vi.fn(probeOf("native"));
    const h = harness({ probe });
    expect(await main(["ensure", "--force"], h.deps)).toBe(1);
    expect(probe).not.toHaveBeenCalled();
  });
});

// ── E58 status ───────────────────────────────────────────────────────────────

describe("status", () => {
  function statusHarness(mode: JspiMode = "flag") {
    const p = realProvisioning();
    const throwingFetch = vi.fn(async () => {
      throw new Error("status must never touch the network");
    });
    vi.stubGlobal("fetch", throwingFetch);
    const reader = vi.fn(() => cacheStatus(p.provisionDeps));
    const h = harness({ probe: probeOf(mode), cacheStatus: reader, provision: p.provisionSpy });
    return { p, throwingFetch, reader, h };
  }

  it("E58: empty cache + throwing fetch → pinned version reported as not cached, exit 0, zero fetch", async () => {
    const { p, throwingFetch, h } = statusHarness();
    expect(await main(["status"], h.deps)).toBe(0);
    expect(h.stdout()).toContain(`pinned runtime: ${p.fx.pin.version} — not cached`);
    expect(h.stdout()).toContain("cached versions: none");
    expect(h.stdout()).toContain("source: managed");
    expect(h.stdout()).toContain("JSPI: flag");
    expect(throwingFetch).not.toHaveBeenCalled();
    expect(p.fetchSpy).not.toHaveBeenCalled();
    expect(p.provisionSpy).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(p.home, "cache"))).toBe(false);
  });

  it("E58: `status --json` has the cache report plus jspi and node", async () => {
    const { p, throwingFetch, h } = statusHarness("native");
    expect(await main(["status", "--json"], h.deps)).toBe(0);
    const body = JSON.parse(h.stdout()) as Record<string, unknown>;
    expect(body).toMatchObject({
      pinned: { version: p.fx.pin.version, cached: false },
      source: "managed",
      versions: [],
      licence: "unknown",
      jspi: "native",
      node: "v24.0.0-test",
    });
    expect(Object.keys(body).sort()).toEqual(["companions", "jspi", "licence", "nativeBlender", "node", "pinned", "root", "source", "versions"]);
    expect(throwingFetch).not.toHaveBeenCalled();
  });

  it("E58: after `ensure` the same `status` reports the pinned version as cached (still zero further fetch)", async () => {
    const { p, h } = statusHarness();
    const ensured = harness({ probe: probeOf("flag"), provision: p.provisionSpy });
    expect(await main(["ensure"], ensured.deps)).toBe(0);
    expect(p.fetchSpy).toHaveBeenCalledTimes(1);
    expect(await main(["status"], h.deps)).toBe(0);
    expect(h.stdout()).toMatch(/pinned runtime: 0\.0\.5 — cached at /);
    expect(h.stdout()).toContain("licence: GPL-3.0-or-later");
    expect(p.fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("E58: status reports exit 0 even when JSPI is unavailable; unknown options exit 1", async () => {
    const { h } = statusHarness("unavailable");
    expect(await main(["status"], h.deps)).toBe(0);
    expect(h.stdout()).toContain("JSPI: unavailable");
    const bad = harness();
    expect(await main(["status", "--bogus"], bad.deps)).toBe(1);
  });

  it("E58: the real default `status` (plain shell, tmp BLENDER_WASM_HOME, empty cache) exits 0 and reports the pinned version not cached", () => {
    const home = tmp();
    const r = spawnSync(process.execPath, [LAUNCHER, "status", "--json"], {
      cwd: tmp(),
      encoding: "utf8",
      env: { ...process.env, NODE_OPTIONS: "", HOME: home, USERPROFILE: home, BLENDER_WASM_HOME: path.join(home, "cache") },
      timeout: 120_000,
    });
    expect(r.status, r.stderr).toBe(0);
    const body = JSON.parse(r.stdout) as { pinned: { version: string; cached: boolean }; jspi: string };
    expect(body.pinned).toMatchObject({ version: PIN.version, cached: false });
    expect(["native", "flag", "unavailable"]).toContain(body.jspi);
    expect(fs.existsSync(path.join(home, "cache"))).toBe(false);
  }, 150_000);
});

// ── E62 nothing registers implicitly ─────────────────────────────────────────

describe("no implicit registration", () => {
  it("E62: `ensure` and `mcp` without --register never create or modify <cwd>/.pi/mcp.json", async () => {
    const proj = tmp("blender-proj-");
    fs.mkdirSync(path.join(proj, ".git"));
    const p = realProvisioning();
    const before = process.cwd();
    process.chdir(proj);
    try {
      const h = harness({ probe: probeOf("native"), provision: p.provisionSpy, runMcp: async () => 0 });
      expect(await main(["ensure"], h.deps)).toBe(0);
      expect(await main(["mcp"], h.deps)).toBe(0);
      expect(await main(["mcp", "--root", "."], h.deps)).toBe(0);
      expect(await main(["status"], h.deps)).toBe(0);
    } finally {
      process.chdir(before);
    }
    expect(fs.existsSync(path.join(proj, ".pi"))).toBe(false);
    expect(fs.readdirSync(proj)).toEqual([".git"]);
  });

  it("E62: an existing mcp.json stays byte-identical across `ensure` and `mcp`", async () => {
    const proj = tmp("blender-proj-");
    const file = path.join(proj, ".pi", "mcp.json");
    fs.mkdirSync(path.dirname(file));
    const original = '{ "mcpServers": { "x": {"command":"y"} } }\n';
    fs.writeFileSync(file, original);
    const mtime = fs.statSync(file).mtimeMs;
    const p = realProvisioning();
    const before = process.cwd();
    process.chdir(proj);
    try {
      const h = harness({ probe: probeOf("flag"), provision: p.provisionSpy, runMcp: async () => 0 });
      expect(await main(["ensure"], h.deps)).toBe(0);
      expect(await main(["mcp"], h.deps)).toBe(0);
    } finally {
      process.chdir(before);
    }
    expect(fs.readFileSync(file, "utf8")).toBe(original);
    expect(fs.statSync(file).mtimeMs).toBe(mtime);
    expect(fs.readdirSync(path.dirname(file))).toEqual(["mcp.json"]);
  });

  it("E62: `ensure` through the real launcher in a project leaves .pi/mcp.json absent (fails fast, no download)", () => {
    const proj = tmp("blender-proj-");
    fs.mkdirSync(path.join(proj, ".git"));
    const home = tmp();
    // BLENDER_WASM_DIR points at a dir that is not a runtime, so `ensure` fails fast (override-invalid, or
    // jspi-unavailable on Node < 24), never reaching the network.
    const r = spawnSync(process.execPath, [LAUNCHER, "ensure"], {
      cwd: proj,
      encoding: "utf8",
      env: { ...process.env, NODE_OPTIONS: "", HOME: home, USERPROFILE: home, BLENDER_WASM_HOME: path.join(home, "cache"), BLENDER_WASM_DIR: path.join(home, "not-a-runtime") },
      timeout: 120_000,
    });
    expect(r.status, r.stderr).toBe(69);
    expect(r.stderr).toMatch(/^pi-blender: /m);
    expect(fs.existsSync(path.join(proj, ".pi"))).toBe(false);
  }, 150_000);
});

// ── add-sculta-modelling: companions, passthroughs, render (E61–E65, E67–E69, E72) ──

const HOST_KEY = `${process.platform}-${process.arch}`;
const SCULTA_NATIVE_URL = "https://example.test/cli/sculta-native.tgz";
const SCULTA_WASM_URL = "https://example.test/cli/sculta-wasm.tgz";
const JOLTEON_URL = "https://example.test/cli/jolteon.tgz";

function fixtureAsset(tgz: Buffer, url: string, over: Partial<CompanionAsset>): CompanionAsset {
  return { url, bytes: tgz.length, integrity: sha512Integrity(tgz), allowlist: [], executables: [], required: [], ...over };
}

/** Fixture Sculta (native for this host + wasm) and Jolteon pins over a tmp cache; every download is `fetchSpy`. */
function companionKit(opts: { fetch?: typeof fetch } = {}) {
  const home = tmp("cli-companion-");
  const nativeTgz = gzipTar([tarFile("sculta", "#!/bin/sh\necho sculta\n"), tarFile("sculta-mcp", "#!/bin/sh\necho mcp\n"), tarFile("LICENSE", "GPL\n")]);
  const wasmTgz = gzipTar([
    tarFile("package/bin/sculta.mjs", "console.log('sculta');\n"),
    tarFile("package/bin/sculta-mcp.mjs", "console.log('mcp');\n"),
    tarFile("package/package.json", JSON.stringify({ name: "sculta-3d", version: "9.9.9" })),
  ]);
  const jolteonTgz = gzipTar([tarFile("jolteon", "#!/bin/sh\necho jolteon\n")]);
  const native = fixtureAsset(nativeTgz, SCULTA_NATIVE_URL, { allowlist: ["sculta", "sculta-mcp", "LICENSE"], executables: ["sculta", "sculta-mcp"], required: ["sculta", "sculta-mcp"] });
  const wasm = fixtureAsset(wasmTgz, SCULTA_WASM_URL, {
    strip: "package/",
    allowlist: ["package/bin/*.mjs", "package/package.json"],
    required: ["bin/sculta.mjs", "bin/sculta-mcp.mjs"],
    entries: { sculta: "bin/sculta.mjs", "sculta-mcp": "bin/sculta-mcp.mjs" },
  });
  const jolteonAsset = fixtureAsset(jolteonTgz, JOLTEON_URL, { allowlist: ["jolteon"], executables: ["jolteon"], required: ["jolteon"] });
  const scultaPin: CompanionPin = { runtime: "sculta", version: "9.9.9", licence: "GPL-3.0-or-later", assets: { [HOST_KEY]: native, wasm } as CompanionPin["assets"] };
  const jolteonPin: CompanionPin = { runtime: "jolteon", version: "0.0.9-gfix", licence: "MIT", assets: { [HOST_KEY]: jolteonAsset } as CompanionPin["assets"] };
  const bodies = new Map<string, Buffer>([
    [SCULTA_NATIVE_URL, nativeTgz],
    [SCULTA_WASM_URL, wasmTgz],
    [JOLTEON_URL, jolteonTgz],
  ]);
  const fetchSpy = vi.fn<typeof fetch>(
    opts.fetch ??
      (async (input) => {
        const body = bodies.get(String(input));
        return body ? new Response(new Uint8Array(body)) : new Response("nope", { status: 404 });
      }),
  );
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, SCULTA_HOME: path.join(home, "sculta"), JOLTEON_HOME: path.join(home, "jolteon") };
  const deps: Partial<CliDeps> = {
    env,
    scultaPin,
    jolteonPin,
    companion: { homedir: () => home, fetch: fetchSpy, log: () => {}, verified: new Set<string>(), totalTimeoutMs: 2_000, stallTimeoutMs: 1_000 },
    discovery: { isExecutable: () => false, list: () => [] },
  };
  return { home, env, deps, fetchSpy, scultaPin, jolteonPin };
}

interface SpawnCall {
  command: string;
  args: string[];
  options: { stdio?: unknown; detached?: boolean; shell?: boolean };
}

/** Fake `spawn`: returns an EventEmitter child (pid 4242) and lets `behave` settle it. */
function fakeSpawn(behave: (child: EventEmitter) => void = (c) => c.emit("close", 0, null)) {
  const calls: SpawnCall[] = [];
  const spawn = vi.fn((command: string, args: string[], options: SpawnCall["options"]) => {
    calls.push({ command, args, options });
    const child = Object.assign(new EventEmitter(), { pid: 4242 });
    setImmediate(() => behave(child));
    return child;
  });
  return { calls, spawn: spawn as unknown as CliDeps["spawn"] };
}

describe("dispatch (add-sculta-modelling)", () => {
  it("E61: unknown command and no command → usage listing ensure/status/mcp/sculta/jolteon/render on stderr, exit 1", async () => {
    for (const argv of [["frobnicate"], []]) {
      const h = harness();
      expect(await main(argv, h.deps), argv.join(" ")).toBe(1);
      for (const cmd of ["ensure", "status", "mcp", "sculta", "jolteon", "render"]) expect(h.stderr()).toMatch(new RegExp(`\\b${cmd}\\b`));
    }
  });

  it("E61: --help → usage, exit 0", async () => {
    const h = harness();
    expect(await main(["--help"], h.deps)).toBe(0);
    expect(h.stderr()).toBe(USAGE);
  });

  it("E61: `sculta --help` goes to Sculta (spawn args [\"--help\"]), no pi-blender usage", async () => {
    const k = companionKit();
    const s = fakeSpawn();
    const h = harness({ ...k.deps, spawn: s.spawn, onTerminate: () => () => {} });
    expect(await main(["sculta", "--help"], h.deps)).toBe(0);
    expect(s.calls).toHaveLength(1);
    expect(s.calls[0].args.slice(-1)).toEqual(["--help"]);
    expect(h.stderr()).not.toContain("usage: pi-blender");
  });
});

describe("ensure --only (add-sculta-modelling)", () => {
  it("E62: `ensure --json` (Node 24 flag) keeps the legacy single object, source download, jspi flag, exit 0", async () => {
    const p = realProvisioning();
    const h = harness({ probe: probeOf("flag"), provision: p.provisionSpy });
    expect(await main(["ensure", "--json"], h.deps)).toBe(0);
    const body = JSON.parse(h.stdout()) as Record<string, unknown>;
    expect(body).toMatchObject({ source: "download", jspi: "flag" });
    expect(body.sculta).toBeUndefined();
  });

  it("E62: `ensure` on Node 22 → jspi unavailable, names Node 24 or newer, no fetch, exit 69", async () => {
    const p = realProvisioning();
    const k = companionKit();
    const h = harness({ ...k.deps, probe: probeOf("unavailable"), provision: p.provisionSpy });
    expect(await main(["ensure"], h.deps)).toBe(69);
    expect(h.stderr()).toContain("Node 24 or newer");
    expect(p.fetchSpy).not.toHaveBeenCalled();
    expect(k.fetchSpy).not.toHaveBeenCalled();
  });

  it("E62: `ensure --only sculta --json` → {sculta: ready, flavour, licence}, exit 0, blender untouched", async () => {
    const p = realProvisioning();
    const k = companionKit();
    const probe = vi.fn(probeOf("unavailable"));
    const h = harness({ ...k.deps, probe, provision: p.provisionSpy });
    expect(await main(["ensure", "--only", "sculta", "--json"], h.deps)).toBe(0);
    const body = JSON.parse(h.stdout()) as Record<string, Record<string, unknown>>;
    expect(Object.keys(body)).toEqual(["sculta"]);
    expect(body.sculta).toMatchObject({ kind: "ready", version: "9.9.9", flavour: "native", licence: "GPL-3.0-or-later", source: "download" });
    expect(p.provisionSpy).not.toHaveBeenCalled();
    expect(probe).not.toHaveBeenCalled();
  });

  it("E62: `ensure --only all --json` on Node 22 → sculta + jolteon ready, blender jspi unavailable, exit 69", async () => {
    const p = realProvisioning();
    const k = companionKit();
    const h = harness({ ...k.deps, probe: probeOf("unavailable"), provision: p.provisionSpy });
    expect(await main(["ensure", "--only=all", "--json"], h.deps)).toBe(69);
    const body = JSON.parse(h.stdout()) as Record<string, Record<string, unknown>>;
    expect(Object.keys(body).sort()).toEqual(["blender", "jolteon", "sculta"]);
    expect(body.sculta).toMatchObject({ kind: "ready" });
    expect(body.jolteon).toMatchObject({ kind: "ready", version: "0.0.9-gfix", licence: "MIT" });
    expect(body.blender).toMatchObject({ code: "jspi-unavailable", jspi: "unavailable" });
    expect(p.fetchSpy).not.toHaveBeenCalled();
  });

  it("E62: `ensure --only cycles` → usage on stderr, exit 1, nothing provisioned", async () => {
    const k = companionKit();
    const probe = vi.fn(probeOf("flag"));
    const h = harness({ ...k.deps, probe });
    expect(await main(["ensure", "--only", "cycles"], h.deps)).toBe(1);
    expect(h.stderr()).toContain("usage: pi-blender");
    expect(probe).not.toHaveBeenCalled();
    expect(k.fetchSpy).not.toHaveBeenCalled();
  });
});

describe("status companions (add-sculta-modelling)", () => {
  function statusRun(extra: Partial<CliDeps> = {}, envOver: NodeJS.ProcessEnv = {}) {
    const p = realProvisioning();
    const k = companionKit({
      fetch: async () => {
        throw new Error("status must never touch the network");
      },
    });
    const h = harness({ ...k.deps, env: { ...k.env, ...envOver }, probe: probeOf("flag"), cacheStatus: () => cacheStatus(p.provisionDeps), ...extra });
    return { p, k, h };
  }

  it("E63: empty cache, offline → exit 0, no fetch, legacy fields kept, companions not cached", async () => {
    const { p, k, h } = statusRun();
    expect(await main(["status", "--json"], h.deps)).toBe(0);
    const body = JSON.parse(h.stdout()) as Record<string, unknown> & { companions: Record<string, Record<string, unknown>> };
    for (const key of ["pinned", "root", "source", "versions", "licence", "jspi", "node"]) expect(body).toHaveProperty(key);
    expect(body.companions.sculta).toMatchObject({ version: "9.9.9", flavour: "native", cached: false, bytes: 0, licence: "GPL-3.0-or-later", source: "managed" });
    expect(body.companions.jolteon).toMatchObject({ version: "0.0.9-gfix", flavour: "native", cached: false, bytes: 0, licence: "MIT", source: "managed" });
    expect(k.fetchSpy).not.toHaveBeenCalled();
    expect(p.fetchSpy).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(k.home, "sculta"))).toBe(false);
  });

  it("E63: SCULTA_BIN set → companions.sculta.source = override", async () => {
    const dir = tmp("sculta-bin-");
    const { h } = statusRun({}, { SCULTA_BIN: dir });
    expect(await main(["status", "--json"], h.deps)).toBe(0);
    expect(JSON.parse(h.stdout()).companions.sculta).toMatchObject({ source: "override" });
  });

  it("E63: BLENDER_BIN = an executable → nativeBlender is that path; none found → null", async () => {
    const bin = path.join(tmp("native-blender-"), "blender");
    fs.writeFileSync(bin, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    const { h } = statusRun({ discovery: { isExecutable: (f) => f === bin, list: () => [] } }, { BLENDER_BIN: bin });
    expect(await main(["status", "--json"], h.deps)).toBe(0);
    expect(JSON.parse(h.stdout()).nativeBlender).toBe(bin);

    const none = statusRun();
    expect(await main(["status", "--json"], none.h.deps)).toBe(0);
    expect(JSON.parse(none.h.stdout()).nativeBlender).toBeNull();
  });
});

describe("sculta passthrough (add-sculta-modelling)", () => {
  const ARGV = ["sculta", "eval", "--strict", "--out", "a.glb"];

  for (const [label, behave, code] of [
    ["(a) exits 0", (c: EventEmitter) => c.emit("close", 0, null), 0],
    ["(b) exits 3", (c: EventEmitter) => c.emit("close", 3, null), 3],
    ["(c) killed by SIGTERM", (c: EventEmitter) => c.emit("close", null, "SIGTERM"), 143],
  ] as const) {
    it(`E64${label}: args unchanged, stdio inherit, not detached → exit ${code}`, async () => {
      const k = companionKit();
      const s = fakeSpawn(behave);
      const h = harness({ ...k.deps, spawn: s.spawn, onTerminate: () => () => {} });
      expect(await main(ARGV, h.deps)).toBe(code);
      expect(s.calls).toHaveLength(1);
      expect(s.calls[0].command).toBe(path.join(k.env.SCULTA_HOME as string, "9.9.9-native", "sculta"));
      expect(s.calls[0].args).toEqual(["eval", "--strict", "--out", "a.glb"]);
      expect(s.calls[0].options.stdio).toBe("inherit");
      expect(s.calls[0].options.detached).toBeFalsy();
    });
  }

  it("E64(d): SIGTERM / disconnect on the launcher → killProcess on the child pid", async () => {
    const k = companionKit();
    let terminate: (() => void) | undefined;
    let child: EventEmitter | undefined;
    const s = fakeSpawn((c) => {
      child = c;
      terminate?.();
    });
    const kill = vi.fn(async () => {
      child?.emit("close", null, "SIGTERM");
    });
    const unregister = vi.fn();
    const h = harness({
      ...k.deps,
      spawn: s.spawn,
      kill,
      onTerminate: (fn) => {
        terminate = fn;
        return unregister;
      },
    });
    expect(await main(ARGV, h.deps)).toBe(143);
    expect(kill).toHaveBeenCalledWith(4242);
    expect(unregister).toHaveBeenCalled();
  });

  it("E64(e): flavour wasm → command = process.execPath with the wasm sculta entry", async () => {
    const k = companionKit();
    const s = fakeSpawn();
    const h = harness({ ...k.deps, env: { ...k.env, SCULTA_FLAVOR: "wasm" }, spawn: s.spawn, onTerminate: () => () => {} });
    expect(await main(ARGV, h.deps)).toBe(0);
    expect(s.calls[0].command).toBe(process.execPath);
    expect(s.calls[0].args).toEqual([path.join(k.env.SCULTA_HOME as string, "9.9.9-wasm", "bin", "sculta.mjs"), "eval", "--strict", "--out", "a.glb"]);
  });
});

describe("jolteon passthrough (add-sculta-modelling)", () => {
  const ARGV = ["jolteon", "render", "a.glb", "--mode", "pt", "--spp", "16", "--out", "a.png"];

  it("E65(a): platform freebsd-x64, no JOLTEON_BIN → render-backend-unavailable, exit 69, no spawn", async () => {
    const k = companionKit();
    const s = fakeSpawn();
    const h = harness({ ...k.deps, companion: { ...k.deps.companion, platform: "freebsd", arch: "x64" }, spawn: s.spawn, onTerminate: () => () => {} });
    expect(await main(ARGV, h.deps)).toBe(69);
    expect(h.stderr()).toContain("render-backend-unavailable");
    expect(s.calls).toHaveLength(0);
  });

  // Simulates a POSIX platform against a real file: Windows files have no execute bit.
  it.skipIf(process.platform === "win32")("E65(b): freebsd-x64 with JOLTEON_BIN → the override is spawned, its exit code returned", async () => {
    const k = companionKit();
    const bin = path.join(tmp("jolteon-bin-"), "jolteon");
    fs.writeFileSync(bin, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    const s = fakeSpawn((c) => c.emit("close", 5, null));
    const h = harness({ ...k.deps, env: { ...k.env, JOLTEON_BIN: bin }, companion: { ...k.deps.companion, platform: "freebsd", arch: "x64" }, spawn: s.spawn, onTerminate: () => () => {} });
    expect(await main(ARGV, h.deps)).toBe(5);
    expect(s.calls[0].command).toBe(bin);
  });

  it("E65(c): cached runtime on this host → args unchanged, stdio inherited", async () => {
    const k = companionKit();
    const s = fakeSpawn();
    const h = harness({ ...k.deps, spawn: s.spawn, onTerminate: () => () => {} });
    expect(await main(ARGV, h.deps)).toBe(0);
    expect(s.calls[0].command).toBe(path.join(k.env.JOLTEON_HOME as string, "0.0.9-gfix-native", "jolteon"));
    expect(s.calls[0].args).toEqual(ARGV.slice(1));
    expect(s.calls[0].options.stdio).toBe("inherit");
  });

  it("E65(d): cached runtime fails to start (ENOEXEC) → repairCompanion removes the damaged version dir, exit 69", async () => {
    const k = companionKit();
    const dir = path.join(k.env.JOLTEON_HOME as string, "0.0.9-gfix-native");
    // The cached executable is damaged after provisioning, then fails to start.
    const s = fakeSpawn((c) => {
      fs.writeFileSync(path.join(dir, "jolteon"), "garbage");
      c.emit("error", Object.assign(new Error("spawn ENOEXEC"), { code: "ENOEXEC" }));
    });
    const h = harness({ ...k.deps, spawn: s.spawn, onTerminate: () => () => {} });
    expect(await main(ARGV, h.deps)).toBe(69);
    expect(s.calls).toHaveLength(1);
    expect(h.stderr()).toContain("failed to start");
    expect(fs.existsSync(dir)).toBe(false);
  });
});

describe.skipIf(process.platform === "win32")("render CLI (add-sculta-modelling)", () => {
  function renderRun(steps: Parameters<ReturnType<typeof rendererKit>["setSteps"]>[0] = [], extra: Partial<CliDeps> = {}) {
    const kit = rendererKit({ steps });
    const cwd = tmp("cli-render-");
    fs.writeFileSync(path.join(cwd, "a.glb"), validGlb());
    const h = harness({ env: kit.env, cwd: () => cwd, render: kit.deps(), onTerminate: () => () => {}, ...extra });
    return { kit, cwd, h };
  }

  it("E67(a): ok renderer → a.png written, one JSON report backend jolteon, mode preview, exit 0", async () => {
    const { cwd, h } = renderRun();
    expect(await main(["render", "a.glb", "-o", "a.png", "--json"], h.deps)).toBe(0);
    const report = JSON.parse(h.stdout()) as Record<string, unknown>;
    expect(report).toMatchObject({ backend: "jolteon", mode: "preview", width: 960, height: 640, out: path.join(cwd, "a.png") });
    expect(report.bytes).toBe(fs.statSync(path.join(cwd, "a.png")).size);
    expect(typeof report.durationMs).toBe("number");
    expect(h.stdout().trim().split("\n")).toHaveLength(1);
  });

  it("E67(b): no -o → usage on stderr, exit 1", async () => {
    const { kit, h } = renderRun();
    expect(await main(["render", "a.glb"], h.deps)).toBe(1);
    expect(h.stderr()).toContain("usage: pi-blender");
    expect(kit.starts()).toHaveLength(0);
  });

  it("E67(b'): empty -o \"\" / --out= → usage error, exit 1, nothing rendered or written", async () => {
    for (const argv of [["-o", ""], ["--out="]]) {
      const { kit, cwd, h } = renderRun();
      expect(await main(["render", "a.glb", ...argv], h.deps), argv.join(" ")).toBe(1);
      expect(h.stderr()).toContain("usage: pi-blender");
      expect(kit.starts()).toHaveLength(0);
      expect(fs.readdirSync(cwd)).toEqual(["a.glb"]);
    }
  });

  it("E67(c): --width 15 → exit 1, no render", async () => {
    const { kit, h } = renderRun();
    expect(await main(["render", "a.glb", "-o", "a.png", "--width", "15"], h.deps)).toBe(1);
    expect(kit.starts()).toHaveLength(0);
  });

  it("E67(d): --backend blender with none found → stderr names render-backend-unavailable and BLENDER_BIN, exit 69", async () => {
    const kit = rendererKit();
    const cwd = tmp("cli-render-");
    fs.writeFileSync(path.join(cwd, "a.glb"), validGlb());
    const h = harness({ env: kit.env, cwd: () => cwd, render: kit.deps({ discovery: { isExecutable: () => false, list: () => [] } }), onTerminate: () => () => {} });
    expect(await main(["render", "a.glb", "-o", "a.png", "--backend", "blender"], h.deps)).toBe(69);
    expect(h.stderr()).toContain("render-backend-unavailable");
    expect(h.stderr()).toContain("BLENDER_BIN");
  });

  it("E67(e): renderer exits 1 → exit 70", async () => {
    const { h } = renderRun([{ exit: 1 }]);
    expect(await main(["render", "a.glb", "-o", "a.png"], h.deps)).toBe(70);
  });

  it("E67(f): renderer stalls with --timeout 1 → exit 70", async () => {
    const { h } = renderRun([{ never: true }]);
    expect(await main(["render", "a.glb", "-o", "a.png", "--timeout", "1"], h.deps)).toBe(70);
    expect(h.stderr()).toContain("timeout");
  }, 20_000);

  it("E68(a): cwd = sub dir, `../a.glb -o ../out/a.png` succeeds (unconfined)", async () => {
    const { cwd, h } = renderRun();
    const sub = path.join(cwd, "sub");
    fs.mkdirSync(sub);
    const h2 = harness({ ...h.deps, cwd: () => sub });
    expect(await main(["render", "../a.glb", "-o", "../out/a.png"], h2.deps)).toBe(0);
    expect(fs.existsSync(path.join(cwd, "out", "a.png"))).toBe(true);
  });

  it("E68(b): existing a.png = OLD, renderer fails → a.png still OLD, no temp sibling", async () => {
    const { cwd, h } = renderRun([{ exit: 1 }]);
    fs.writeFileSync(path.join(cwd, "a.png"), "OLD");
    expect(await main(["render", "a.glb", "-o", "a.png"], h.deps)).toBe(70);
    expect(fs.readFileSync(path.join(cwd, "a.png"), "utf8")).toBe("OLD");
    expect(fs.readdirSync(cwd).sort()).toEqual(["a.glb", "a.png"]);
  });

  it("E68(c): `--ev=-2` and `--ev -2` → renderer argv holds the two tokens --ev, -2", async () => {
    const { kit, h } = renderRun();
    expect(await main(["render", "a.glb", "-o", "a.png", "--ev=-2"], h.deps)).toBe(0);
    expect(await main(["render", "a.glb", "-o", "b.png", "--ev", "-2"], h.deps)).toBe(0);
    const starts = kit.starts();
    expect(starts).toHaveLength(2);
    for (const s of starts) {
      const i = (s.argv ?? []).indexOf("--ev");
      expect(i).toBeGreaterThanOrEqual(0);
      expect(s.argv?.[i + 1]).toBe("-2");
    }
  });

  it("E69(a): bad.glb with an external image URI → stdout one {code: unsupported-format, message}, exit 1", async () => {
    const { cwd, h } = renderRun();
    fs.writeFileSync(path.join(cwd, "bad.glb"), makeGlb({ asset: { version: "2.0" }, images: [{ uri: "tex.png" }] }));
    expect(await main(["render", "bad.glb", "-o", "a.png", "--json"], h.deps)).toBe(1);
    const lines = h.stdout().trim().split("\n");
    expect(lines).toHaveLength(1);
    const body = JSON.parse(lines[0]) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["code", "message"]);
    expect(body.code).toBe("unsupported-format");
  });

  it("E69(b): renderer exits 1 → stdout one {code: render-failed, message}, exit 70", async () => {
    const { h } = renderRun([{ exit: 1 }]);
    expect(await main(["render", "a.glb", "-o", "a.png", "--json"], h.deps)).toBe(70);
    const lines = h.stdout().trim().split("\n");
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({ code: "render-failed", message: expect.any(String) });
  });
});

describe("companion overrides via the CLI (add-sculta-modelling)", () => {
  it("E72(a): SCULTA_FLAVOR=gpu → `ensure --only sculta` exit 69, stderr names override-invalid and gpu", async () => {
    const k = companionKit();
    const h = harness({ ...k.deps, env: { ...k.env, SCULTA_FLAVOR: "gpu" } });
    expect(await main(["ensure", "--only", "sculta"], h.deps)).toBe(69);
    expect(h.stderr()).toContain("override-invalid");
    expect(h.stderr()).toContain("gpu");
  });

  it("E72(b): SCULTA_BIN dir lacking sculta → exit 69, names override-invalid and the missing sculta", async () => {
    const k = companionKit();
    const h = harness({ ...k.deps, env: { ...k.env, SCULTA_BIN: tmp("empty-sculta-bin-") } });
    expect(await main(["ensure", "--only", "sculta"], h.deps)).toBe(69);
    expect(h.stderr()).toContain("override-invalid");
    expect(h.stderr()).toMatch(/sculta/);
  });

  it("E72(c): empty cache, offline → `sculta spec` stderr `pi-blender: download-failed`, exit 69, no spawn", async () => {
    const k = companionKit({
      fetch: async () => {
        throw new Error("offline");
      },
    });
    const s = fakeSpawn();
    const h = harness({ ...k.deps, spawn: s.spawn, onTerminate: () => () => {} });
    expect(await main(["sculta", "spec"], h.deps)).toBe(69);
    expect(h.stderr()).toContain("pi-blender: download-failed");
    expect(s.calls).toHaveLength(0);
  }, 30_000);
});
