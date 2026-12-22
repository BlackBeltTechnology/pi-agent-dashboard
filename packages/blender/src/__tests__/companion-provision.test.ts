/**
 * Companion runtime provisioning (Sculta, Jolteon): pin + flavour resolution, bounded download, integrity,
 * safe extraction, per-flavour atomic cache, executable verification, repair, overrides and licences.
 *
 * See change: add-sculta-modelling (test-plan E40, E41, E43, E45–E49).
 */
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COMPANION_STAMP, type CompanionAsset, type CompanionPin, resolveAsset } from "../companion/pin.js";
import {
  type CompanionDeps,
  type CompanionOutcome,
  type CompanionReport,
  prepareCompanionLaunch,
  provisionCompanion,
  repairCompanion,
} from "../companion/provision.js";
import { JOLTEON_PIN } from "../jolteon/pin.js";
import { readStamp } from "../pin.js";
import { ProvisionError } from "../provision.js";
import { SCULTA_PIN } from "../sculta/pin.js";
import { gzipTar, sha256Hex, sha512Integrity, tarEntry, tarFile, tarSymlink } from "./helpers/tar-fixtures.js";

// ── Harness ─────────────────────────────────────────────────────────────────

const tmpDirs: string[] = [];
const tmp = (): string => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "companion-prov-"));
  tmpDirs.push(d);
  return d;
};

afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const VERSION = "0.4.7";
const NATIVE_URL = "https://example.test/sculta-native.tar.gz";
const WASM_URL = "https://example.test/sculta-3d.tgz";
const JOLTEON_URL = "https://example.test/jolteon.tar.gz";
const GPL = "GPL-3.0-or-later";
const SCULTA_LICENCE_URL = "https://example.test/sculta/LICENSE";
const JOLTEON_LICENCE_URL = "https://example.test/jolteon/LICENSE";

const nativeMembers = (): Buffer[] => [
  tarFile("sculta", "#!/bin/sh\necho sculta\n"),
  tarFile("sculta-mcp", "#!/bin/sh\necho sculta-mcp\n"),
  tarFile("LICENSE", "GNU GENERAL PUBLIC LICENSE\n"),
  tarFile("README.md", "not allowlisted\n"),
];

const wasmMembers = (): Buffer[] => [
  tarFile("package/bin/sculta.mjs", "console.log('sculta');\n"),
  tarFile("package/bin/sculta-mcp.mjs", "console.log('sculta-mcp');\n"),
  tarFile("package/lib/index.mjs", "export {};\n"),
  tarFile("package/lib/nested/deep.mjs", "export {};\n"),
  tarFile("package/wasm/sculta.wasm", "\0asm"),
  tarFile("package/package.json", JSON.stringify({ name: "sculta-3d", version: VERSION, license: GPL })),
  tarFile("package/LICENSE", "GNU GENERAL PUBLIC LICENSE\n"),
  tarFile("package/README.md", "not allowlisted\n"),
];

const jolteonMembers = (): Buffer[] => [tarFile("jolteon", "#!/bin/sh\necho jolteon\n")];

function asset(tgz: Buffer, url: string, over: Partial<CompanionAsset> = {}): CompanionAsset {
  return {
    url,
    bytes: tgz.length,
    integrity: sha512Integrity(tgz),
    allowlist: ["sculta", "sculta-mcp", "LICENSE"],
    executables: ["sculta", "sculta-mcp"],
    required: ["sculta", "sculta-mcp"],
    ...over,
  };
}

function wasmAsset(tgz: Buffer): CompanionAsset {
  return asset(tgz, WASM_URL, {
    strip: "package/",
    allowlist: ["package/bin/*.mjs", "package/lib/**", "package/wasm/sculta.wasm", "package/package.json", "package/LICENSE"],
    executables: [],
    required: ["bin/sculta.mjs", "bin/sculta-mcp.mjs", "wasm/sculta.wasm", "package.json"],
    entries: { sculta: "bin/sculta.mjs", "sculta-mcp": "bin/sculta-mcp.mjs" },
  });
}

function scultaPin(nativeTgz: Buffer, wasmTgz: Buffer, nativeOver: Partial<CompanionAsset> = {}): CompanionPin {
  const native = asset(nativeTgz, NATIVE_URL, nativeOver);
  return {
    runtime: "sculta",
    version: VERSION,
    licence: GPL,
    licenceUrl: SCULTA_LICENCE_URL,
    assets: { "darwin-arm64": native, "darwin-x64": native, "linux-x64": native, "linux-arm64": native, wasm: wasmAsset(wasmTgz) },
  };
}

function jolteonPin(tgz: Buffer): CompanionPin {
  const a = asset(tgz, JOLTEON_URL, { allowlist: ["jolteon", "LICENSE"], executables: ["jolteon"], required: ["jolteon"] });
  return { runtime: "jolteon", version: "0.1.0-g0000000", licence: "MIT", licenceUrl: JOLTEON_LICENCE_URL, assets: { "darwin-arm64": a, "linux-x64": a } };
}

function setup(opts: { native?: Buffer[]; wasm?: Buffer[]; jolteon?: Buffer[] } = {}) {
  const home = tmp();
  const scultaHome = path.join(home, "sculta-cache");
  const jolteonHome = path.join(home, "jolteon-cache");
  const nativeTgz = gzipTar(opts.native ?? nativeMembers());
  const wasmTgz = gzipTar(opts.wasm ?? wasmMembers());
  const jolteonTgz = gzipTar(opts.jolteon ?? jolteonMembers());
  const bodies = new Map<string, Buffer>([
    [NATIVE_URL, nativeTgz],
    [WASM_URL, wasmTgz],
    [JOLTEON_URL, jolteonTgz],
  ]);
  const fetchSpy = vi.fn<typeof fetch>(async (input) => {
    const body = bodies.get(String(input));
    return body ? new Response(new Uint8Array(body)) : new Response("nope", { status: 404 });
  });
  const deps = (extra: Partial<CompanionDeps> = {}): Partial<CompanionDeps> => ({
    env: { SCULTA_HOME: scultaHome, JOLTEON_HOME: jolteonHome },
    homedir: () => home,
    platform: "darwin",
    arch: "arm64",
    fetch: fetchSpy,
    log: () => {},
    verified: new Set<string>(),
    ...extra,
  });
  return {
    home,
    scultaHome,
    jolteonHome,
    nativeTgz,
    wasmTgz,
    jolteonTgz,
    fetchSpy,
    deps,
    pin: scultaPin(nativeTgz, wasmTgz),
    jpin: jolteonPin(jolteonTgz),
    nativeDir: path.join(scultaHome, `${VERSION}-native`),
    wasmDir: path.join(scultaHome, `${VERSION}-wasm`),
  };
}

function ready(o: CompanionOutcome): CompanionReport {
  if (o.kind !== "ready") throw new Error(`expected a ready report, got ${o.kind}`);
  return o;
}

async function rejectsWith(p: Promise<unknown>, code: string): Promise<ProvisionError> {
  const err = await p.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ProvisionError);
  expect((err as ProvisionError).code).toBe(code);
  return err as ProvisionError;
}

const entries = (dir: string): string[] => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []);

function listAll(dir: string, prefix = ""): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...listAll(path.join(dir, e.name), rel));
    else out.push(rel);
  }
  return out.sort();
}

function makeExecutable(file: string, content: string, mode = 0o755): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  fs.chmodSync(file, mode);
  return file;
}

/**
 * Override tests check real files, so on a Windows host they run as win32: a simulated POSIX platform would
 * look for an execute bit that Windows files never have.
 */
const WIN = process.platform === "win32";
const hostPlatform = WIN ? { platform: "win32" as const } : {};
const exe = (name: string): string => (WIN ? `${name}.exe` : name);

// ── E40: pinned identity ────────────────────────────────────────────────────

describe("pinned companion runtime identities", () => {
  it("E40(a): pinned bytes commit the native runtime", async () => {
    const s = setup();
    const r = ready(await provisionCompanion(s.pin, "native", s.deps()));
    expect(r).toMatchObject({ runtime: "sculta", version: VERSION, flavour: "native", source: "download", dir: s.nativeDir });
    expect(fs.existsSync(path.join(s.nativeDir, "sculta-mcp"))).toBe(true);
    expect(s.fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("E40(b): pinned bytes + 1 → download-failed, no version dir", async () => {
    const s = setup();
    s.fetchSpy.mockImplementation(async () => new Response(new Uint8Array(Buffer.concat([s.nativeTgz, Buffer.from([0])]))));
    await rejectsWith(provisionCompanion(s.pin, "native", s.deps()), "download-failed");
    expect(entries(s.scultaHome)).toEqual([]);
  });

  it("E40(c): bytes whose sha512 differs from the pin → integrity-mismatch, no version dir", async () => {
    const s = setup();
    const tampered = Buffer.from(s.nativeTgz);
    tampered[tampered.length - 1] ^= 0xff;
    s.fetchSpy.mockImplementation(async () => new Response(new Uint8Array(tampered)));
    await rejectsWith(provisionCompanion(s.pin, "native", s.deps()), "integrity-mismatch");
    expect(entries(s.scultaHome)).toEqual([]);
  });

  it("E40(d): a body that stalls past the watchdog → download-failed, no version dir", async () => {
    const s = setup();
    let pulls = 0;
    s.fetchSpy.mockImplementation(
      async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            pull(c) {
              if (pulls++ === 0) c.enqueue(new Uint8Array(10));
              else return new Promise<void>(() => undefined);
            },
          }),
        ),
    );
    const err = await rejectsWith(provisionCompanion(s.pin, "native", s.deps({ stallTimeoutMs: 100 })), "download-failed");
    expect(err.message).toMatch(/no bytes/);
    expect(entries(s.scultaHome)).toEqual([]);
  });
});

// ── E41: flavour resolution ─────────────────────────────────────────────────

describe("Sculta native first, WebAssembly fallback", () => {
  it("E41(a)(b): darwin-arm64 and linux-x64 resolve and provision the native flavour", async () => {
    for (const [platform, arch] of [
      ["darwin", "arm64"],
      ["linux", "x64"],
    ] as const) {
      const s = setup();
      const host = { env: { SCULTA_HOME: s.scultaHome }, platform, arch, homedir: () => s.home };
      expect(resolveAsset(s.pin, host)).toMatchObject({ kind: "asset", flavour: "native" });
      expect(ready(await provisionCompanion(s.pin, undefined, s.deps({ platform, arch }))).flavour).toBe("native");
    }
  });

  it("E41(c): win32-x64 has no native asset → wasm, launched with process.execPath", async () => {
    const s = setup();
    const r = ready(await provisionCompanion(s.pin, undefined, s.deps({ platform: "win32", arch: "x64" })));
    expect(r.flavour).toBe("wasm");
    expect(r.dir).toBe(s.wasmDir);
    expect(r.launch["sculta-mcp"]).toEqual({ command: process.execPath, args: [path.join(s.wasmDir, "bin", "sculta-mcp.mjs")] });
    expect(r.launch.sculta).toEqual({ command: process.execPath, args: [path.join(s.wasmDir, "bin", "sculta.mjs")] });
  });

  it("E41(d): SCULTA_FLAVOR=wasm on darwin-arm64 → wasm", async () => {
    const s = setup();
    const env = { SCULTA_HOME: s.scultaHome, SCULTA_FLAVOR: "wasm" };
    expect(resolveAsset(s.pin, { env, platform: "darwin", arch: "arm64", homedir: () => s.home })).toMatchObject({ flavour: "wasm" });
    expect(ready(await provisionCompanion(s.pin, undefined, s.deps({ env }))).flavour).toBe("wasm");
  });

  it("E41(e): SCULTA_FLAVOR=gpu → override-invalid naming gpu", async () => {
    const s = setup();
    const err = await rejectsWith(provisionCompanion(s.pin, undefined, s.deps({ env: { SCULTA_HOME: s.scultaHome, SCULTA_FLAVOR: "gpu" } })), "override-invalid");
    expect(err.message).toContain("gpu");
    expect(s.fetchSpy).not.toHaveBeenCalled();
  });

  it("E41(f): win32-x64 + SCULTA_FLAVOR=native → override-invalid naming native", async () => {
    const s = setup();
    const err = await rejectsWith(
      provisionCompanion(s.pin, undefined, s.deps({ platform: "win32", arch: "x64", env: { SCULTA_HOME: s.scultaHome, SCULTA_FLAVOR: "native" } })),
      "override-invalid",
    );
    expect(err.message).toContain("native");
    expect(s.fetchSpy).not.toHaveBeenCalled();
  });

  it("E41(g): a valid SCULTA_BIN wins over SCULTA_FLAVOR=gpu, nothing fetched", async () => {
    const s = setup();
    const bin = tmp();
    makeExecutable(path.join(bin, exe("sculta")), "#!/bin/sh\n");
    makeExecutable(path.join(bin, exe("sculta-mcp")), "#!/bin/sh\n");
    const r = ready(await provisionCompanion(s.pin, undefined, s.deps({ ...hostPlatform, env: { SCULTA_HOME: s.scultaHome, SCULTA_BIN: bin, SCULTA_FLAVOR: "gpu" } })));
    expect(r.source).toBe("override");
    expect(r.executables["sculta-mcp"]).toBe(path.join(bin, exe("sculta-mcp")));
    expect(r.launch["sculta-mcp"]).toEqual({ command: path.join(bin, exe("sculta-mcp")), args: [] });
    expect(s.fetchSpy).not.toHaveBeenCalled();
  });

  it("E41: a pin with no asset for the host and no override resolves unsupported-platform (not an error)", async () => {
    const s = setup();
    const empty: CompanionPin = { ...s.jpin, assets: {} };
    const host = { env: {}, platform: "linux" as const, arch: "x64", homedir: () => s.home };
    expect(resolveAsset(empty, host)).toMatchObject({ kind: "unsupported-platform", runtime: "jolteon", platformKey: "linux-x64" });
    expect(await provisionCompanion(empty, undefined, s.deps({ platform: "linux", arch: "x64" }))).toMatchObject({ kind: "unsupported-platform" });
    expect(s.fetchSpy).not.toHaveBeenCalled();
  });
});

// ── E43: single-flight ──────────────────────────────────────────────────────

describe("lazy companion provisioning", () => {
  it("E43: two concurrent first calls share one 200 ms download and the same version dir", async () => {
    const s = setup();
    s.fetchSpy.mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 200));
      return new Response(new Uint8Array(s.nativeTgz));
    });
    const [a, b] = await Promise.all([provisionCompanion(s.pin, "native", s.deps()), provisionCompanion(s.pin, "native", s.deps())]);
    expect(s.fetchSpy).toHaveBeenCalledTimes(1);
    expect(ready(a).dir).toBe(s.nativeDir);
    expect(ready(b).dir).toBe(s.nativeDir);
  });
});

// ── E45: safe extraction ────────────────────────────────────────────────────

describe("safe companion extraction", () => {
  const bad: Array<[string, Buffer]> = [
    ["(a) ../evil", tarFile("../evil", "pwned")],
    ["(b) /abs", tarFile("/abs", "pwned")],
    ["(c) a symlink", tarSymlink("sculta-link", "/etc/passwd")],
    ["(d) a hard link", tarEntry({ name: "sculta-hard", type: "1", linkname: "sculta" })],
    ["(e) a char device", tarEntry({ name: "tty", type: "3" })],
  ];
  for (const [label, entry] of bad) {
    it(`E45${label} → unsafe-archive, nothing outside staging, no version dir`, async () => {
      const s = setup({ native: [...nativeMembers(), entry] });
      await rejectsWith(provisionCompanion(s.pin, "native", s.deps()), "unsafe-archive");
      expect(entries(s.scultaHome)).toEqual([]);
      expect(fs.existsSync(path.join(s.home, "evil"))).toBe(false);
      expect(fs.existsSync(path.join(path.dirname(s.scultaHome), "evil"))).toBe(false);
      expect(fs.existsSync("/abs")).toBe(false);
    });
  }

  it.skipIf(process.platform === "win32")("E45(f): members with mode 0o777 commit; only the pin's executables are 0o755", async () => {
    const s = setup({
      native: [
        tarEntry({ name: "sculta", data: "#!/bin/sh\n", mode: 0o777 }),
        tarEntry({ name: "sculta-mcp", data: "#!/bin/sh\n", mode: 0o777 }),
        tarEntry({ name: "LICENSE", data: "GPL\n", mode: 0o777 }),
      ],
    });
    ready(await provisionCompanion(s.pin, "native", s.deps()));
    for (const rel of listAll(s.nativeDir)) {
      const mode = fs.statSync(path.join(s.nativeDir, rel)).mode & 0o777;
      if (rel === "sculta" || rel === "sculta-mcp") expect(mode, rel).toBe(0o755);
      else expect(mode & 0o111, rel).toBe(0);
    }
  });
});

// ── E46: per-flavour atomic cache ───────────────────────────────────────────

describe("atomic, per-flavour companion cache", () => {
  it("E46(a): native → wasm → native: third run fetches nothing, both flavour dirs intact", async () => {
    const s = setup();
    ready(await provisionCompanion(s.pin, undefined, s.deps()));
    ready(await provisionCompanion(s.pin, undefined, s.deps({ env: { SCULTA_HOME: s.scultaHome, SCULTA_FLAVOR: "wasm" } })));
    s.fetchSpy.mockClear();
    const third = ready(await provisionCompanion(s.pin, undefined, s.deps()));
    expect(s.fetchSpy).not.toHaveBeenCalled();
    expect(third.source).toBe("cache");
    expect(entries(s.scultaHome)).toEqual([`${VERSION}-native`, `${VERSION}-wasm`]);
    expect(fs.existsSync(path.join(s.nativeDir, "sculta-mcp"))).toBe(true);
    expect(fs.existsSync(path.join(s.wasmDir, "bin", "sculta-mcp.mjs"))).toBe(true);
  });

  it("E46(b): SCULTA_HOME / JOLTEON_HOME replace the root; unset → <PI_CODING_AGENT_DIR>/tools/<runtime>", async () => {
    const s = setup();
    expect(ready(await provisionCompanion(s.pin, "native", s.deps())).dir).toBe(path.join(s.scultaHome, `${VERSION}-native`));
    expect(ready(await provisionCompanion(s.jpin, undefined, s.deps())).dir).toBe(path.join(s.jolteonHome, `${s.jpin.version}-native`));
    const agentDir = path.join(s.home, "agent");
    const env = { PI_CODING_AGENT_DIR: agentDir };
    expect(ready(await provisionCompanion(s.pin, "wasm", s.deps({ env }))).dir).toBe(path.join(agentDir, "tools", "sculta", `${VERSION}-wasm`));
    expect(ready(await provisionCompanion(s.jpin, undefined, s.deps({ env }))).dir).toBe(path.join(agentDir, "tools", "jolteon", `${s.jpin.version}-native`));
    expect(ready(await provisionCompanion(s.jpin, undefined, s.deps({ env: {} }))).dir).toBe(
      path.join(s.home, ".pi", "agent", "tools", "jolteon", `${s.jpin.version}-native`),
    );
  });

  it("E46(c): two processes commit the same flavour at once: both exit 0, stamp lists every file's size and sha256", async () => {
    const s = setup();
    const tgzPath = path.join(tmp(), "native.tgz");
    fs.writeFileSync(tgzPath, s.nativeTgz);
    const barrier = tmp();
    const child = fileURLToPath(new URL("./helpers/companion-provision-child.ts", import.meta.url));
    const run = () =>
      new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
        const p = spawn(
          process.execPath,
          ["--import", pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href, child, tgzPath, JSON.stringify(s.pin), s.scultaHome, barrier, "2"],
          { stdio: ["ignore", "pipe", "pipe"] },
        );
        let out = "";
        let err = "";
        p.stdout.on("data", (d) => (out += d));
        p.stderr.on("data", (d) => (err += d));
        p.on("close", (code) => resolve({ code, out, err }));
      });
    const [a, b] = await Promise.all([run(), run()]);
    expect(a.err).toBe("");
    expect(b.err).toBe("");
    expect([a.code, b.code]).toEqual([0, 0]);
    const ra = JSON.parse(a.out) as CompanionReport;
    const rb = JSON.parse(b.out) as CompanionReport;
    expect(ra.dir).toBe(s.nativeDir);
    expect(rb.dir).toBe(s.nativeDir);
    expect([ra.source, rb.source].sort()).toEqual(["cache", "download"]);
    const stamp = readStamp(s.nativeDir, COMPANION_STAMP);
    expect(stamp).toBeDefined();
    const files = listAll(s.nativeDir).filter((f) => f !== COMPANION_STAMP);
    expect(Object.keys(stamp?.files ?? {}).sort()).toEqual(files);
    for (const f of files) {
      const buf = fs.readFileSync(path.join(s.nativeDir, f));
      expect(stamp?.files[f]).toEqual({ bytes: buf.length, sha256: sha256Hex(buf) });
    }
    s.fetchSpy.mockClear();
    expect(ready(await provisionCompanion(s.pin, "native", s.deps())).source).toBe("cache");
    expect(s.fetchSpy).not.toHaveBeenCalled();
  }, 60_000);
});

// ── E47: executable verification + repair ───────────────────────────────────

describe("native executables verified before first start; cache repair", () => {
  it("E47(a): same-size swapped sculta-mcp is re-provisioned before the first start in a new process; no re-hash on the second start", async () => {
    const s = setup();
    ready(await provisionCompanion(s.pin, "native", s.deps()));
    const mcp = path.join(s.nativeDir, "sculta-mcp");
    const original = fs.readFileSync(mcp);
    const swapped = Buffer.alloc(original.length, "#");
    swapped.write("#!/bin/sh\n");
    fs.writeFileSync(mcp, swapped);
    s.fetchSpy.mockClear();

    const hashSpy = vi.fn<(file: string) => Promise<string>>(async (file) => sha256Hex(fs.readFileSync(file)));
    const processDeps = s.deps({ verified: new Set<string>(), hashFile: hashSpy }); // a new process
    const first = await prepareCompanionLaunch(s.pin, "native", processDeps);
    expect(ready(first).dir).toBe(s.nativeDir);
    expect(s.fetchSpy).toHaveBeenCalledTimes(1);
    expect(fs.readFileSync(mcp).equals(original)).toBe(true);
    const hashesAfterFirst = hashSpy.mock.calls.length;
    expect(hashesAfterFirst).toBe(2); // sculta + sculta-mcp, once each

    await prepareCompanionLaunch(s.pin, "native", processDeps);
    expect(hashSpy.mock.calls.length).toBe(hashesAfterFirst);
    expect(s.fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("E47(a'): two concurrent first starts on a swapped executable re-provision once; both ready, dir intact", async () => {
    const s = setup();
    ready(await provisionCompanion(s.pin, "native", s.deps()));
    const mcp = path.join(s.nativeDir, "sculta-mcp");
    const original = fs.readFileSync(mcp);
    const swapped = Buffer.alloc(original.length, "#");
    swapped.write("#!/bin/sh\n");
    fs.writeFileSync(mcp, swapped);
    s.fetchSpy.mockClear();

    const verified = new Set<string>(); // a new process
    const hash = async (file: string): Promise<string> => sha256Hex(fs.readFileSync(file));
    // The second caller's verification finishes after the first caller already re-provisioned.
    let firstDone: () => void = () => undefined;
    const gate = new Promise<void>((r) => {
      firstDone = r;
    });
    const slowHash = async (file: string): Promise<string> => {
      const h = await hash(file);
      if (path.basename(file) === "sculta-mcp") await Promise.race([gate, new Promise((r) => setTimeout(r, 2000))]);
      return h;
    };
    const pa = prepareCompanionLaunch(s.pin, "native", s.deps({ verified, hashFile: hash })).finally(() => firstDone());
    const pb = prepareCompanionLaunch(s.pin, "native", s.deps({ verified, hashFile: slowHash }));
    const [a, b] = await Promise.all([pa, pb]);
    expect(ready(a).dir).toBe(s.nativeDir);
    expect(ready(b).dir).toBe(s.nativeDir);
    expect(s.fetchSpy).toHaveBeenCalledTimes(1);
    expect(fs.readFileSync(mcp).equals(original)).toBe(true);
  });

  it("E47(b): stamp version ≠ pin → next provision re-downloads", async () => {
    const s = setup();
    ready(await provisionCompanion(s.pin, "native", s.deps()));
    const stampPath = path.join(s.nativeDir, COMPANION_STAMP);
    const stamp = JSON.parse(fs.readFileSync(stampPath, "utf8")) as { version: string };
    stamp.version = "0.0.1";
    fs.writeFileSync(stampPath, JSON.stringify(stamp));
    s.fetchSpy.mockClear();
    expect(ready(await provisionCompanion(s.pin, "native", s.deps())).source).toBe("download");
    expect(s.fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("E47(c): sculta-mcp shorter than stamped → next provision re-downloads", async () => {
    const s = setup();
    ready(await provisionCompanion(s.pin, "native", s.deps()));
    fs.writeFileSync(path.join(s.nativeDir, "sculta-mcp"), "#!");
    s.fetchSpy.mockClear();
    expect(ready(await provisionCompanion(s.pin, "native", s.deps())).source).toBe("download");
    expect(s.fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("E47(d): same-size garbage jolteon → repairCompanion deletes the version dir; next provision fetches", async () => {
    const s = setup();
    const r = ready(await provisionCompanion(s.jpin, undefined, s.deps()));
    const bin = path.join(r.dir, "jolteon");
    fs.writeFileSync(bin, Buffer.alloc(fs.statSync(bin).size, 0x41));
    expect(await repairCompanion(r, s.deps())).toBe(true);
    expect(fs.existsSync(r.dir)).toBe(false);
    s.fetchSpy.mockClear();
    expect(ready(await provisionCompanion(s.jpin, undefined, s.deps())).source).toBe("download");
    expect(s.fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("E47: repairCompanion keeps an intact cache", async () => {
    const s = setup();
    const r = ready(await provisionCompanion(s.jpin, undefined, s.deps()));
    expect(await repairCompanion(r, s.deps())).toBe(false);
    expect(fs.existsSync(path.join(r.dir, "jolteon"))).toBe(true);
  });
});

// ── E48: overrides ──────────────────────────────────────────────────────────

describe("executable overrides", () => {
  it("E48(a): JOLTEON_BIN = local executable → source override, nothing fetched, never hashed or deleted", async () => {
    const s = setup();
    const bin = makeExecutable(path.join(tmp(), exe("jolteon")), "#!/bin/sh\necho local\n");
    const hashSpy = vi.fn<(file: string) => Promise<string>>(async () => "0".repeat(64));
    const d = s.deps({ ...hostPlatform, env: { JOLTEON_HOME: s.jolteonHome, JOLTEON_BIN: bin }, hashFile: hashSpy });
    const r = ready(await prepareCompanionLaunch(s.jpin, undefined, d));
    expect(r.source).toBe("override");
    expect(r.executables.jolteon).toBe(bin);
    expect(r.launch.jolteon).toEqual({ command: bin, args: [] });
    expect(await repairCompanion(r, d)).toBe(false);
    expect(s.fetchSpy).not.toHaveBeenCalled();
    expect(hashSpy).not.toHaveBeenCalled();
    expect(fs.readFileSync(bin, "utf8")).toBe("#!/bin/sh\necho local\n");
  });

  it("E48(a): JOLTEON_BIN resolves even when the pin has no asset for the host", async () => {
    const s = setup();
    const bin = makeExecutable(path.join(tmp(), exe("jolteon")), "#!/bin/sh\n");
    const r = ready(await provisionCompanion({ ...s.jpin, assets: {} }, undefined, s.deps({ ...hostPlatform, env: { JOLTEON_BIN: bin } })));
    expect(r.source).toBe("override");
  });

  it("E48(b): SCULTA_BIN dir with sculta-mcp but no sculta → override-invalid naming the missing sculta path", async () => {
    const s = setup();
    const dir = tmp();
    makeExecutable(path.join(dir, "sculta-mcp"), "#!/bin/sh\n");
    const err = await rejectsWith(provisionCompanion(s.pin, undefined, s.deps({ env: { SCULTA_BIN: dir } })), "override-invalid");
    expect(err.message).toContain(path.join(dir, "sculta"));
    expect(s.fetchSpy).not.toHaveBeenCalled();
  });

  it.skipIf(process.platform === "win32")("E48(c): SCULTA_BIN files without execute bit → override-invalid naming the path", async () => {
    const s = setup();
    const dir = tmp();
    makeExecutable(path.join(dir, "sculta"), "#!/bin/sh\n", 0o644);
    makeExecutable(path.join(dir, "sculta-mcp"), "#!/bin/sh\n", 0o644);
    const err = await rejectsWith(provisionCompanion(s.pin, undefined, s.deps({ env: { SCULTA_BIN: dir } })), "override-invalid");
    expect(err.message).toContain(path.join(dir, "sculta"));
  });

  it("E48(d): JOLTEON_BIN missing file → override-invalid naming the path", async () => {
    const s = setup();
    const missing = path.join(tmp(), "nope", "jolteon");
    const err = await rejectsWith(provisionCompanion(s.jpin, undefined, s.deps({ env: { JOLTEON_BIN: missing } })), "override-invalid");
    expect(err.message).toContain(missing);
    expect(s.fetchSpy).not.toHaveBeenCalled();
  });
});

// ── E49: licences ───────────────────────────────────────────────────────────

describe("licences travel with the runtime", () => {
  it("E49(a): Sculta native archive with LICENSE → GPL-3.0-or-later, LICENSE kept", async () => {
    const s = setup();
    const r = ready(await provisionCompanion(s.pin, "native", s.deps()));
    expect(r.licence).toBe(GPL);
    expect(r.licenceFile).toBe(path.join(s.nativeDir, "LICENSE"));
    expect(fs.existsSync(path.join(s.nativeDir, "LICENSE"))).toBe(true);
  });

  it("E49(b): Sculta wasm package → GPL-3.0-or-later", async () => {
    const s = setup();
    const r = ready(await provisionCompanion(s.pin, "wasm", s.deps()));
    expect(r.licence).toBe(GPL);
    expect(fs.existsSync(path.join(s.wasmDir, "LICENSE"))).toBe(true);
    expect(fs.existsSync(path.join(s.wasmDir, "lib", "nested", "deep.mjs"))).toBe(true);
    expect(fs.existsSync(path.join(s.wasmDir, "README.md"))).toBe(false);
  });

  it("E49(c): Jolteon archive without a licence file → MIT with the pin's licenceUrl", async () => {
    const s = setup();
    const r = ready(await provisionCompanion(s.jpin, undefined, s.deps()));
    expect(r.licence).toBe("MIT");
    expect(r.licenceUrl).toBe(JOLTEON_LICENCE_URL);
    expect(r.licenceFile).toBeUndefined();
  });
});

// ── Committed pins (task 2.1, Jolteon placeholder) ──────────────────────────

describe("committed companion pins", () => {
  it("E41: SCULTA_PIN is native on macOS/Linux, wasm on Windows; wasm integrity equals the npm dist.integrity", () => {
    const host = (platform: NodeJS.Platform, arch: string) => ({ env: {}, platform, arch, homedir: os.tmpdir() });
    for (const [p, a] of [["darwin", "arm64"], ["darwin", "x64"], ["linux", "x64"], ["linux", "arm64"]] as const) {
      expect(resolveAsset(SCULTA_PIN, host(p, a))).toMatchObject({ kind: "asset", flavour: "native" });
    }
    expect(resolveAsset(SCULTA_PIN, host("win32", "x64"))).toMatchObject({ kind: "asset", flavour: "wasm" });
    expect(SCULTA_PIN.assets.wasm?.integrity).toBe("sha512-oeWFnEh7Hopje/6h5GTnkAQCjExSiFHFs/9YKz3mlsMg93T00QEtr/w9lucLIJvlmY+zWeDGt5iK+vtElJ0lOg==");
    expect(SCULTA_PIN.licence).toBe(GPL);
  });

  it("E48: JOLTEON_PIN has no assets yet → unsupported-platform unless JOLTEON_BIN is set", () => {
    expect(resolveAsset(JOLTEON_PIN, { env: {}, platform: "linux", arch: "x64", homedir: os.tmpdir() })).toMatchObject({ kind: "unsupported-platform" });
    expect(resolveAsset(JOLTEON_PIN, { env: { JOLTEON_BIN: "/x/jolteon" }, platform: "linux", arch: "x64", homedir: os.tmpdir() })).toMatchObject({ kind: "override" });
    expect(JOLTEON_PIN.licence).toBe("MIT");
  });
});
