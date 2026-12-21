/**
 * Companion runtime pins (Sculta, Jolteon): pin shape, platform key + flavour resolution, overrides and the
 * per-flavour cache layout. Pure resolution only; downloading lives in `./provision.ts`.
 *
 * Precedence (design D5): `<RUNTIME>_BIN` override > `SCULTA_FLAVOR` (Sculta only) > platform default
 * (native asset when the pin has one for the host, else `wasm`). A pin with no asset for the host and no
 * override resolves `unsupported-platform` — a result, not a `ProvisionError`.
 *
 * See change: add-sculta-modelling (design D5, task 1.1).
 */
import * as path from "node:path";
import { ProvisionError } from "../pin.js";
import type { AllowFn } from "../tar.js";

export type CompanionRuntime = "sculta" | "jolteon";
export type CompanionFlavour = "native" | "wasm";
export type CompanionPlatformKey = "darwin-arm64" | "darwin-x64" | "linux-x64" | "linux-arm64" | "win32-x64";
export type CompanionAssetKey = CompanionPlatformKey | "wasm";

export interface CompanionAsset {
  readonly url: string;
  /** Exact archive size; a longer body fails the download. */
  readonly bytes: number;
  /** SRI `sha512-<base64>`, computed by `scripts/pin-companion.mjs`. */
  readonly integrity: string;
  /** Archive-path prefix removed on extraction (`package/` for npm tarballs). */
  readonly strip?: string;
  /** Archive-path globs to extract (`*` = no `/`, `**` = anything). Everything else is skipped. */
  readonly allowlist: readonly string[];
  /** Destination-relative files that get `0o755`; every other file has no execute bit. */
  readonly executables: readonly string[];
  /** Destination-relative files that must exist after extraction. */
  readonly required: readonly string[];
  /** WASM flavour: launch name → destination-relative `.mjs` entry run with `process.execPath`. */
  readonly entries?: Readonly<Record<string, string>>;
  readonly licence?: string;
  readonly licenceUrl?: string;
}

export interface CompanionPin {
  readonly runtime: CompanionRuntime;
  readonly version: string;
  /** SPDX id reported for the runtime (asset `licence` wins). */
  readonly licence: string;
  readonly licenceUrl?: string;
  readonly assets: Readonly<Partial<Record<CompanionAssetKey, CompanionAsset>>>;
}

/** Host facts the resolution depends on (injected in tests). */
export interface CompanionHost {
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  arch: string;
  homedir: string | (() => string);
}

interface RuntimeEnv {
  bin: string;
  home: string;
  /** `dir`: the override names a directory holding `names`; `file`: the override is the single executable. */
  binKind: "dir" | "file";
  names: readonly string[];
  flavourEnv?: string;
}

const RUNTIME_ENV: Record<CompanionRuntime, RuntimeEnv> = {
  sculta: { bin: "SCULTA_BIN", home: "SCULTA_HOME", binKind: "dir", names: ["sculta", "sculta-mcp"], flavourEnv: "SCULTA_FLAVOR" },
  jolteon: { bin: "JOLTEON_BIN", home: "JOLTEON_HOME", binKind: "file", names: ["jolteon"] },
};

export const COMPANION_STAMP = ".companion.json";

/** `<platform>-<arch>` when it is one of the pin keys, else `undefined`. */
export function companionPlatformKey(platform: NodeJS.Platform, arch: string): CompanionPlatformKey | undefined {
  const key = `${platform}-${arch}`;
  return (["darwin-arm64", "darwin-x64", "linux-x64", "linux-arm64", "win32-x64"] as const).find((k) => k === key);
}

/** `name.exe` on Windows, `name` elsewhere. */
export const executableName = (name: string, platform: NodeJS.Platform): string => (platform === "win32" ? `${name}.exe` : name);

/** `<RUNTIME>_HOME`, else `<PI_CODING_AGENT_DIR or ~/.pi/agent>/tools/<runtime>` (mirrors `resolveCacheRoot`). */
export function companionCacheRoot(runtime: CompanionRuntime, env: NodeJS.ProcessEnv, homedir: string | (() => string)): string {
  const override = env[RUNTIME_ENV[runtime].home];
  if (override) return path.resolve(override);
  const home = typeof homedir === "function" ? homedir() : homedir;
  const agentDir = env.PI_CODING_AGENT_DIR || path.join(home, ".pi", "agent");
  return path.join(agentDir, "tools", runtime);
}

/** `<cache root>/<version>-<flavour>` — flavours never share a directory. */
export function companionVersionDir(pin: CompanionPin, flavour: CompanionFlavour, env: NodeJS.ProcessEnv, homedir: string | (() => string)): string {
  return path.join(companionCacheRoot(pin.runtime, env, homedir), `${pin.version}-${flavour}`);
}

export type AssetResolution =
  | { kind: "override"; runtime: CompanionRuntime; envVar: string; value: string; binKind: "dir" | "file"; executables: Record<string, string> }
  | { kind: "asset"; runtime: CompanionRuntime; flavour: CompanionFlavour; key: CompanionAssetKey; asset: CompanionAsset }
  | { kind: "unsupported-platform"; runtime: CompanionRuntime; platformKey: string };

const invalid = (message: string): ProvisionError => new ProvisionError("override-invalid", message);

/**
 * Resolve which pinned asset (or override) to use. `flavour` (explicit request) replaces `SCULTA_FLAVOR`;
 * the `<RUNTIME>_BIN` override wins over both. Override paths are only named here; `./provision.ts`
 * validates them. Throws `override-invalid` for an unknown flavour or `native` without a native asset.
 */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: the precedence chain SCULTA_BIN/JOLTEON_BIN > SCULTA_FLAVOR > platform default, each with its own refusal.
export function resolveAsset(pin: CompanionPin, host: CompanionHost, flavour?: CompanionFlavour): AssetResolution {
  const re = RUNTIME_ENV[pin.runtime];
  const bin = host.env[re.bin];
  if (bin) {
    const value = path.resolve(bin);
    const executables: Record<string, string> = {};
    if (re.binKind === "file") executables[re.names[0]] = value;
    else for (const n of re.names) executables[n] = path.join(value, executableName(n, host.platform));
    return { kind: "override", runtime: pin.runtime, envVar: re.bin, value, binKind: re.binKind, executables };
  }
  const key = companionPlatformKey(host.platform, host.arch);
  const native = key ? pin.assets[key] : undefined;
  const requested = flavour ?? (re.flavourEnv ? host.env[re.flavourEnv] || undefined : undefined);
  if (requested !== undefined && requested !== "native" && requested !== "wasm") {
    throw invalid(`${re.flavourEnv}=${requested} is not a ${pin.runtime} flavour (expected native or wasm)`);
  }
  const hostKey = key ?? `${host.platform}-${host.arch}`;
  if (requested === "native" && !native) {
    throw invalid(`${re.flavourEnv ?? "flavour"}=native: ${pin.runtime} ${pin.version} has no native build for ${hostKey}`);
  }
  if (requested === "wasm" && !pin.assets.wasm) {
    throw invalid(`${re.flavourEnv ?? "flavour"}=wasm: ${pin.runtime} ${pin.version} has no wasm build`);
  }
  if (requested !== "wasm" && native && key) return { kind: "asset", runtime: pin.runtime, flavour: "native", key, asset: native };
  if (pin.assets.wasm) return { kind: "asset", runtime: pin.runtime, flavour: "wasm", key: "wasm", asset: pin.assets.wasm };
  return { kind: "unsupported-platform", runtime: pin.runtime, platformKey: hostKey };
}

// ── Allowlist ───────────────────────────────────────────────────────────────

function globRe(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      re += ".*";
      i++;
    } else if (c === "*") re += "[^/]*";
    else re += c.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

/** Glob match: `**` matches anything (including `/`), `*` anything but `/`. */
export const matchGlob = (glob: string, archivePath: string): boolean => globRe(glob).test(archivePath);

/** `tar.ts` allow function for an asset: allowlisted members, `strip` removed, else skipped. */
export function companionAllow(asset: CompanionAsset): AllowFn {
  const res = asset.allowlist.map(globRe);
  const strip = asset.strip ?? "";
  return (archivePath) => {
    if (!archivePath.startsWith(strip) || !res.some((r) => r.test(archivePath))) return undefined;
    const rel = archivePath.slice(strip.length);
    return rel === "" ? undefined : rel;
  };
}
