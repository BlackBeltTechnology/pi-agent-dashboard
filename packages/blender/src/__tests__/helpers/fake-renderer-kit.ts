/**
 * Fake renderer kit for render tests: a `#!/bin/sh` wrapper around `fake-renderer.mjs` usable as
 * `JOLTEON_BIN` / `BLENDER_BIN` (POSIX), a fixture Jolteon pin whose native archive carries that wrapper
 * (plus a fetch spy, optional delay), the fake's start/end log, and GLB builders.
 *
 * See change: add-sculta-modelling (tasks 3.5–3.35).
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { vi } from "vitest";
import type { CompanionAsset, CompanionPin } from "../../companion/pin.js";
import type { RenderDeps } from "../../render/render.js";
import { tmpDir } from "./fake-host-kit.js";
import { gzipTar, sha512Integrity, tarFile } from "./tar-fixtures.js";

export const FAKE_RENDERER = fileURLToPath(new URL("./fake-renderer.mjs", import.meta.url));
/** Entry of the E57 shutdown child (spawned via tsx, never read as text). */
export const LIFECYCLE_SERVER_CHILD = fileURLToPath(new URL("./lifecycle-server-child.ts", import.meta.url));
export const JOLTEON_KIT_VERSION = "0.0.1-gtest";
const JOLTEON_URL = "https://example.test/jolteon.tar.gz";

export interface RendererStep {
  delayMs?: number;
  never?: true;
  grandchild?: true;
  lines?: number;
  lastLine?: string;
  partialBytes?: number;
  bytes?: number;
  exit?: number;
}

export interface RendererLog {
  type: "start" | "end";
  n: number;
  pid: number;
  t: number;
  argv?: string[];
  cwd?: string;
  env?: string[];
  grandchild?: number;
}

export interface RendererKitOptions {
  steps?: RendererStep[];
  fetchDelayMs?: number;
  /** Corrupt the fixture archive so its sha512 differs from the pin. */
  badIntegrity?: boolean;
}

export function wrapperScript(): string {
  return `#!/bin/sh\nexec "${process.execPath}" "${FAKE_RENDERER}" "$@"\n`;
}

export function rendererKit(opts: RendererKitOptions = {}) {
  const dir = tmpDir("renderer-kit-");
  const home = path.join(dir, "home");
  const jolteonHome = path.join(dir, "jolteon-cache");
  fs.mkdirSync(home);
  const cfgPath = path.join(dir, "fake-renderer.json");
  const logPath = path.join(dir, "fake-renderer.log");
  const bin = path.join(dir, "jolteon");
  fs.writeFileSync(bin, wrapperScript(), { mode: 0o755 });
  const setSteps = (steps: RendererStep[]): void => fs.writeFileSync(cfgPath, JSON.stringify({ log: logPath, steps }));
  setSteps(opts.steps ?? []);

  const tgz = gzipTar([tarFile("jolteon", wrapperScript())]);
  const served = opts.badIntegrity ? Buffer.concat([tgz.subarray(0, tgz.length - 1), Buffer.from([tgz[tgz.length - 1] ^ 0xff])]) : tgz;
  const asset: CompanionAsset = {
    url: JOLTEON_URL,
    bytes: tgz.length,
    integrity: sha512Integrity(tgz),
    allowlist: ["jolteon", "LICENSE"],
    executables: ["jolteon"],
    required: ["jolteon"],
  };
  const pin: CompanionPin = {
    runtime: "jolteon",
    version: JOLTEON_KIT_VERSION,
    licence: "MIT",
    assets: { [`${process.platform}-${process.arch}`]: asset } as CompanionPin["assets"],
  };
  const fetchSpy = vi.fn<typeof fetch>(async (input) => {
    if (opts.fetchDelayMs) await new Promise((r) => setTimeout(r, opts.fetchDelayMs));
    return String(input) === JOLTEON_URL ? new Response(new Uint8Array(served)) : new Response("nope", { status: 404 });
  });

  const baseEnv: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(JOLTEON_|BLENDER_BIN$)/i.test(k)) baseEnv[k] = v;
  /** Env with the pinned (fixture) runtime path: no `JOLTEON_BIN`. */
  const pinnedEnv: NodeJS.ProcessEnv = { ...baseEnv, JOLTEON_HOME: jolteonHome, FAKE_RENDERER_CONFIG: cfgPath };
  /** Env with `JOLTEON_BIN` = the wrapper. */
  const env: NodeJS.ProcessEnv = { ...pinnedEnv, JOLTEON_BIN: bin };

  const log = (): RendererLog[] =>
    fs.existsSync(logPath)
      ? fs
          .readFileSync(logPath, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l) as RendererLog)
      : [];

  return {
    dir,
    home,
    jolteonHome,
    versionDir: path.join(jolteonHome, `${JOLTEON_KIT_VERSION}-native`),
    bin,
    pin,
    fetchSpy,
    env,
    pinnedEnv,
    setSteps,
    log,
    starts: () => log().filter((e) => e.type === "start"),
    /** Render deps overrides; `env` defaults to the `JOLTEON_BIN` env. */
    deps: (extra: Partial<RenderDeps> & { envOverride?: NodeJS.ProcessEnv } = {}): Partial<RenderDeps> => {
      const { envOverride, ...rest } = extra;
      const e = envOverride ?? env;
      return {
        env: e,
        jolteonPin: pin,
        companion: { env: e, homedir: () => home, fetch: fetchSpy, log: () => {}, verified: new Set<string>() },
        ...rest,
      };
    },
  };
}

export type RendererKit = ReturnType<typeof rendererKit>;

// ── GLB builders ───────────────────────────────────────────────────────────

const pad4 = (b: Buffer, fill: number): Buffer => (b.length % 4 === 0 ? b : Buffer.concat([b, Buffer.alloc(4 - (b.length % 4), fill)]));

/** A GLB with `json` (object or raw text) as its JSON chunk and an optional BIN chunk; `length` overrides the header. */
export function makeGlb(json: unknown, opts: { bin?: Buffer; length?: number; magic?: string; padTo?: number } = {}): Buffer {
  const jsonBuf = pad4(Buffer.from(typeof json === "string" ? json : JSON.stringify(json), "utf8"), 0x20);
  const chunks = [Buffer.alloc(8), jsonBuf];
  chunks[0].writeUInt32LE(jsonBuf.length, 0);
  chunks[0].writeUInt32LE(0x4e4f534a, 4);
  if (opts.bin) {
    const bin = pad4(opts.bin, 0);
    const h = Buffer.alloc(8);
    h.writeUInt32LE(bin.length, 0);
    h.writeUInt32LE(0x004e4942, 4);
    chunks.push(h, bin);
  }
  let body = Buffer.concat(chunks);
  if (opts.padTo !== undefined) {
    // Grow the JSON chunk with trailing spaces so the whole file is exactly `padTo` bytes.
    const extra = opts.padTo - 12 - body.length;
    if (extra < 0 || opts.bin) throw new Error("padTo too small / with bin");
    const grown = Buffer.concat([jsonBuf, Buffer.alloc(extra, 0x20)]);
    body = Buffer.concat([Buffer.alloc(8), grown]);
    body.writeUInt32LE(grown.length, 0);
    body.writeUInt32LE(0x4e4f534a, 4);
  }
  const header = Buffer.alloc(12);
  header.write(opts.magic ?? "glTF", 0, "latin1");
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(opts.length ?? 12 + body.length, 8);
  return Buffer.concat([header, body]);
}

/** A minimal valid self-contained GLB (one triangle buffer in the BIN chunk). */
export function validGlb(): Buffer {
  return makeGlb({ asset: { version: "2.0" }, buffers: [{ byteLength: 36 }], scenes: [{ nodes: [] }] }, { bin: Buffer.alloc(36) });
}

/** PNG IHDR width/height. */
export function pngSize(b: Buffer): { width: number; height: number } {
  if (b.subarray(1, 4).toString("latin1") !== "PNG") throw new Error("not a PNG");
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}
