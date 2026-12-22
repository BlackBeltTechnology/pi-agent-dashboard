/**
 * Fake Sculta runtime for MCP-stdio tests: a fixture Sculta pin whose archives carry `fake-sculta.mjs`
 * (WASM flavour: run with `process.execPath`; optional native flavour: a `#!/bin/sh` wrapper, POSIX only),
 * a fetch spy serving them (optional delay), and readers for the fake child's request log.
 *
 * See change: add-sculta-modelling (tasks 2.7–2.35).
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { vi } from "vitest";
import type { CompanionAsset, CompanionPin } from "../../companion/pin.js";
import type { ScultaSessionDeps } from "../../sculta/session.js";
import { tmpDir } from "./fake-host-kit.js";
import { gzipTar, sha512Integrity, tarFile } from "./tar-fixtures.js";

export const FAKE_SCULTA = fileURLToPath(new URL("./fake-sculta.mjs", import.meta.url));
export const KIT_VERSION = "0.4.7";
const WASM_URL = "https://example.test/sculta-3d.tgz";
const NATIVE_URL = "https://example.test/sculta-native.tar.gz";

export interface FakeReply {
  delayMs?: number;
  never?: true;
  crash?: true;
  rpcError?: { code: number; message: string };
  content?: ({ type: "text"; text: string } | { type: "image"; data: string; mimeType: string })[];
  isError?: true;
  writes?: { slot: number; name?: string; size?: number; text?: string; kind?: "file" | "symlink" | "dir" }[];
}
export interface FakeScultaConfig {
  banner?: string;
  initDelayMs?: number;
  tools?: unknown[];
  replies?: Record<string, FakeReply | FakeReply[]>;
}

export interface LogEntry {
  pid: number;
  t: number;
  type: "start" | "initialize" | "initialized" | "call";
  argv?: string[];
  cwd?: string;
  env?: { SCULTA_MCP_ROOT: string | null };
  name?: string;
  args?: Record<string, unknown>;
}

/** Native wrapper script (exactly `bytes` long when given, padded with a comment). */
export function nativeScript(bytes?: number, marker = ""): string {
  const base = `#!/bin/sh\n# ${marker}\nexec "${process.execPath}" "${FAKE_SCULTA}" "$@"\n`;
  if (bytes === undefined) return base;
  if (bytes < base.length + 2) throw new Error("script size too small");
  return `${base}#${"x".repeat(bytes - base.length - 2)}\n`;
}

export interface KitOptions {
  cfg?: FakeScultaConfig;
  /** Add a native asset for this host (POSIX), so it is the default flavour. */
  native?: boolean;
  nativeScriptBytes?: number;
  fetchDelayMs?: number;
  /** Extra server/child env (e.g. `SCULTA_FLAVOR`, `SCULTA_BIN`, `SCULTA_MCP_ROOT`). */
  env?: Record<string, string>;
}

export function scultaKit(opts: KitOptions = {}) {
  const dir = tmpDir("sculta-kit-");
  const home = path.join(dir, "home");
  const scultaHome = path.join(dir, "sculta-cache");
  const cfgPath = path.join(dir, "fake-sculta.json");
  const logPath = path.join(dir, "fake-sculta.log");
  fs.mkdirSync(home);
  const setCfg = (cfg: FakeScultaConfig): void => fs.writeFileSync(cfgPath, JSON.stringify({ ...cfg, log: logPath }));
  setCfg(opts.cfg ?? {});

  const fake = fs.readFileSync(FAKE_SCULTA, "utf8");
  const wasmTgz = gzipTar([
    tarFile("package/bin/sculta.mjs", fake),
    tarFile("package/bin/sculta-mcp.mjs", fake),
    tarFile("package/wasm/sculta.wasm", "\0asm"),
    tarFile("package/package.json", JSON.stringify({ name: "sculta-3d", version: KIT_VERSION })),
    tarFile("package/LICENSE", "GPL\n"),
  ]);
  const wasm: CompanionAsset = {
    url: WASM_URL,
    bytes: wasmTgz.length,
    integrity: sha512Integrity(wasmTgz),
    strip: "package/",
    allowlist: ["package/bin/*.mjs", "package/lib/**", "package/wasm/sculta.wasm", "package/package.json", "package/LICENSE"],
    executables: [],
    required: ["bin/sculta.mjs", "bin/sculta-mcp.mjs", "wasm/sculta.wasm", "package.json"],
    entries: { sculta: "bin/sculta.mjs", "sculta-mcp": "bin/sculta-mcp.mjs" },
  };
  const script = nativeScript(opts.nativeScriptBytes, "pinned");
  const nativeTgz = gzipTar([tarFile("sculta", script), tarFile("sculta-mcp", script)]);
  const native: CompanionAsset = {
    url: NATIVE_URL,
    bytes: nativeTgz.length,
    integrity: sha512Integrity(nativeTgz),
    allowlist: ["sculta", "sculta-mcp", "LICENSE"],
    executables: ["sculta", "sculta-mcp"],
    required: ["sculta", "sculta-mcp"],
  };
  const hostKey = `${process.platform}-${process.arch}`;
  const pin: CompanionPin = {
    runtime: "sculta",
    version: KIT_VERSION,
    licence: "GPL-3.0-or-later",
    assets: { wasm, ...(opts.native ? { [hostKey]: native } : {}) },
  };
  const bodies = new Map<string, Buffer>([
    [WASM_URL, wasmTgz],
    [NATIVE_URL, nativeTgz],
  ]);
  const fetchSpy = vi.fn<typeof fetch>(async (input) => {
    if (opts.fetchDelayMs) await new Promise((r) => setTimeout(r, opts.fetchDelayMs));
    const body = bodies.get(String(input));
    return body ? new Response(new Uint8Array(body)) : new Response("nope", { status: 404 });
  });

  const baseEnv: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^SCULTA_/i.test(k)) baseEnv[k] = v;
  const env: NodeJS.ProcessEnv = { ...baseEnv, SCULTA_HOME: scultaHome, FAKE_SCULTA_CONFIG: cfgPath, ...opts.env };

  const log = (): LogEntry[] =>
    fs.existsSync(logPath)
      ? fs
          .readFileSync(logPath, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l) as LogEntry)
      : [];

  return {
    dir,
    home,
    scultaHome,
    cfgPath,
    pin,
    fetchSpy,
    env,
    setCfg,
    log,
    starts: () => log().filter((e) => e.type === "start"),
    calls: () => log().filter((e) => e.type === "call"),
    wasmDir: path.join(scultaHome, `${KIT_VERSION}-wasm`),
    nativeDir: path.join(scultaHome, `${KIT_VERSION}-native`),
    /** Sculta session overrides for `startMcp(..., { sculta: kit.deps() })`. */
    deps: (extra: Partial<ScultaSessionDeps> = {}): Partial<ScultaSessionDeps> => ({
      pin,
      env,
      companion: { env, homedir: () => home, fetch: fetchSpy, log: () => {}, verified: new Set<string>() },
      ...extra,
    }),
  };
}

export type ScultaKit = ReturnType<typeof scultaKit>;
