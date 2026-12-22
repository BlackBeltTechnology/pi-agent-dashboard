/**
 * Provision a pinned companion runtime (Sculta native/wasm, Jolteon) on demand.
 *
 * Pipeline (design D5): resolve asset/override (`./pin.ts`) → override validation (never hashed or
 * deleted) → valid-cache check (stamp version + integrity, required files, stamped sizes) → stale-staging
 * sweep → bounded streamed download (exact `asset.bytes` cap, watchdog) → sha512 vs pin → `tar.ts`
 * list-then-extract of the allowlist → required-file check → `0o755` on `executables`, no execute bit
 * elsewhere → stamp (every file's size + sha256) → atomic `commitTree` to `<root>/<version>-<flavour>/`.
 * Single-flight per absolute version dir. Before a process first starts a cached native executable,
 * `prepareCompanionLaunch` re-hashes it against the stamp once per process (mismatch → delete + re-provision).
 *
 * See change: add-sculta-modelling (design D5, task 1.2).
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { ProvisionError, parseSri, readStamp, type Stamp, type StampedFile } from "../pin.js";
import {
  commitTree,
  defaultDeps as defaultBlenderDeps,
  downloadBounded,
  hashFile as hashStamped,
  listFiles,
  type ProvisionDeps,
  singleFlight,
  sweepStaleStaging,
} from "../provision.js";
import { dirBytes } from "../report.js";
import { extractAllowlisted } from "../tar.js";
import {
  type AssetResolution,
  COMPANION_STAMP,
  type CompanionAsset,
  type CompanionFlavour,
  type CompanionPin,
  type CompanionRuntime,
  companionAllow,
  companionCacheRoot,
  resolveAsset,
} from "./pin.js";

export interface CompanionDeps extends Omit<ProvisionDeps, "pin"> {
  platform: NodeJS.Platform;
  arch: string;
  /** Node executable that runs `.mjs` entries of the wasm flavour. */
  execPath: string;
  /** Version dirs whose native executables this process already verified (default: one per process). */
  verified: Set<string>;
  /** sha256 hex of a file (seam: tests count hashes). */
  hashFile: (file: string) => Promise<string>;
}

const processVerified = new Set<string>();

export function defaultCompanionDeps(): CompanionDeps {
  const { pin: _pin, ...base } = defaultBlenderDeps();
  return {
    ...base,
    platform: process.platform,
    arch: process.arch,
    execPath: process.execPath,
    verified: processVerified,
    hashFile: async (file) => (await hashStamped(file)).sha256,
  };
}

export interface CompanionLaunch {
  command: string;
  args: string[];
}

export interface CompanionReport {
  kind: "ready";
  runtime: CompanionRuntime;
  version: string;
  flavour: CompanionFlavour;
  source: "cache" | "download" | "override";
  dir: string;
  /** Launch name → absolute file (native binary, override binary, or wasm `.mjs` entry). */
  executables: Record<string, string>;
  /** Launch name → how to start it (`process.execPath <entry>` for the wasm flavour). */
  launch: Record<string, CompanionLaunch>;
  licence: string;
  licenceUrl?: string;
  /** Absolute path of the archive's `LICENSE`, when it shipped one. */
  licenceFile?: string;
  bytes: number;
  durationMs: number;
}

export interface CompanionUnsupported {
  kind: "unsupported-platform";
  runtime: CompanionRuntime;
  version: string;
  platformKey: string;
}

export type CompanionOutcome = CompanionReport | CompanionUnsupported;

interface CompanionStamp extends Stamp {
  runtime: CompanionRuntime;
  flavour: CompanionFlavour;
  licence: string;
  licenceUrl?: string;
}

// ── Cache validity ──────────────────────────────────────────────────────────

const fileAt = (dir: string, rel: string): string => path.join(dir, ...rel.split("/"));

function isFile(p: string): boolean {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

/** Stamp matches pin version + asset integrity, required files exist, every stamped size matches. */
function isValidCompanionCache(dir: string, version: string, asset: CompanionAsset): boolean {
  const stamp = readStamp(dir, COMPANION_STAMP);
  if (!stamp || stamp.version !== version || stamp.integrity !== asset.integrity) return false;
  if (asset.required.some((rel) => !isFile(fileAt(dir, rel)))) return false;
  for (const [rel, want] of Object.entries(stamp.files)) {
    try {
      const st = fs.statSync(fileAt(dir, rel));
      if (!st.isFile() || st.size !== want.bytes) return false;
    } catch {
      return false;
    }
  }
  return true;
}

// ── Build ───────────────────────────────────────────────────────────────────

async function buildTree(deps: CompanionDeps, pin: CompanionPin, flavour: CompanionFlavour, asset: CompanionAsset, staging: string): Promise<string> {
  const archive = path.join(staging, "archive.tgz");
  const digest = await downloadBounded(deps, asset.url, asset.bytes, archive);
  if (digest !== parseSri(asset.integrity).digestHex) {
    throw new ProvisionError("integrity-mismatch", `${pin.runtime} ${pin.version} (${flavour}): downloaded bytes do not match the pinned sha512 integrity`);
  }
  const tree = path.join(staging, "tree");
  fs.mkdirSync(tree, { recursive: true });
  await extractAllowlisted(archive, tree, companionAllow(asset));
  fs.rmSync(archive, { force: true });
  const missing = asset.required.find((rel) => !isFile(fileAt(tree, rel)));
  if (missing) throw new ProvisionError("provision-failed", `the pinned ${pin.runtime} archive lacks required file ${missing}`);

  const files: Record<string, StampedFile> = {};
  for (const rel of listFiles(tree).sort()) {
    const file = fileAt(tree, rel);
    fs.chmodSync(file, asset.executables.includes(rel) ? 0o755 : 0o644);
    files[rel] = await hashStamped(file);
  }
  const { licence, licenceUrl } = licenceOf(pin, asset);
  const stamp: CompanionStamp = { version: pin.version, integrity: asset.integrity, files, runtime: pin.runtime, flavour, licence, licenceUrl };
  fs.writeFileSync(path.join(tree, COMPANION_STAMP), `${JSON.stringify(stamp, null, 2)}\n`);
  return tree;
}

function licenceOf(pin: CompanionPin, asset: CompanionAsset): { licence: string; licenceUrl?: string } {
  return { licence: asset.licence ?? pin.licence, licenceUrl: asset.licenceUrl ?? pin.licenceUrl };
}

// ── Reports ─────────────────────────────────────────────────────────────────

function cacheReport(
  deps: CompanionDeps,
  pin: CompanionPin,
  flavour: CompanionFlavour,
  asset: CompanionAsset,
  dir: string,
  source: "cache" | "download",
  started: number,
): CompanionReport {
  const executables: Record<string, string> = {};
  const launch: Record<string, CompanionLaunch> = {};
  if (flavour === "wasm") {
    for (const [name, rel] of Object.entries(asset.entries ?? {})) {
      executables[name] = fileAt(dir, rel);
      launch[name] = { command: deps.execPath, args: [executables[name]] };
    }
  } else {
    for (const rel of asset.executables) {
      const name = path.posix.basename(rel).replace(/\.exe$/i, "");
      executables[name] = fileAt(dir, rel);
      launch[name] = { command: executables[name], args: [] };
    }
  }
  const licenceFile = isFile(path.join(dir, "LICENSE")) ? path.join(dir, "LICENSE") : undefined;
  return {
    kind: "ready",
    runtime: pin.runtime,
    version: pin.version,
    flavour,
    source,
    dir,
    executables,
    launch,
    ...licenceOf(pin, asset),
    ...(licenceFile ? { licenceFile } : {}),
    bytes: dirBytes(dir),
    durationMs: deps.now() - started,
  };
}

function overrideReport(deps: CompanionDeps, pin: CompanionPin, res: Extract<AssetResolution, { kind: "override" }>, started: number): CompanionReport {
  for (const file of Object.values(res.executables)) {
    let st: fs.Stats;
    try {
      st = fs.statSync(file);
    } catch {
      throw new ProvisionError("override-invalid", `${res.envVar}=${res.value}: ${file} does not exist`);
    }
    if (!st.isFile()) throw new ProvisionError("override-invalid", `${res.envVar}=${res.value}: ${file} is not a file`);
    if (deps.platform !== "win32" && (st.mode & 0o111) === 0) {
      throw new ProvisionError("override-invalid", `${res.envVar}=${res.value}: ${file} is not executable`);
    }
  }
  deps.log(`[pi-blender] using ${res.envVar} override ${res.value}`);
  const launch: Record<string, CompanionLaunch> = {};
  for (const [name, file] of Object.entries(res.executables)) launch[name] = { command: file, args: [] };
  return {
    kind: "ready",
    runtime: pin.runtime,
    version: pin.version,
    flavour: "native",
    source: "override",
    dir: res.binKind === "dir" ? res.value : path.dirname(res.value),
    executables: res.executables,
    launch,
    licence: pin.licence,
    ...(pin.licenceUrl ? { licenceUrl: pin.licenceUrl } : {}),
    bytes: 0,
    durationMs: deps.now() - started,
  };
}

// ── provisionCompanion ──────────────────────────────────────────────────────

async function provisionManaged(
  deps: CompanionDeps,
  pin: CompanionPin,
  flavour: CompanionFlavour,
  asset: CompanionAsset,
  root: string,
  versionDir: string,
  started: number,
): Promise<CompanionReport> {
  fs.mkdirSync(root, { recursive: true });
  sweepStaleStaging(root, deps.now());
  if (isValidCompanionCache(versionDir, pin.version, asset)) return cacheReport(deps, pin, flavour, asset, versionDir, "cache", started);
  if (fs.existsSync(versionDir)) {
    deps.log(`[pi-blender] cache entry ${versionDir} is damaged; re-provisioning`);
    fs.rmSync(versionDir, { recursive: true, force: true });
  }
  const staging = path.join(root, `.staging-${deps.pid}-${deps.randomId()}`);
  fs.mkdirSync(staging, { recursive: true });
  try {
    deps.log(`[pi-blender] downloading ${pin.runtime} ${pin.version} (${flavour}, ${(asset.bytes / 1048576).toFixed(1)} MB)`);
    const tree = await buildTree(deps, pin, flavour, asset, staging);
    const raced = commitTree(tree, versionDir, (dir) => isValidCompanionCache(dir, pin.version, asset));
    // A tree this process just hashed and committed is verified for its first start.
    if (!raced) deps.verified.add(versionDir);
    return cacheReport(deps, pin, flavour, asset, versionDir, raced ? "cache" : "download", started);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

/**
 * Provision `pin`: override, valid cache, or a verified download. `flavour` is an explicit request that
 * replaces `SCULTA_FLAVOR` (the `<RUNTIME>_BIN` override still wins). Resolves `unsupported-platform`
 * (not an error) when the pin has no asset for the host and no override is set.
 */
export async function provisionCompanion(pin: CompanionPin, flavour?: CompanionFlavour, partial: Partial<CompanionDeps> = {}): Promise<CompanionOutcome> {
  const deps: CompanionDeps = { ...defaultCompanionDeps(), ...partial };
  const started = deps.now();
  const res = resolveAsset(pin, { env: deps.env, platform: deps.platform, arch: deps.arch, homedir: deps.homedir }, flavour);
  if (res.kind === "unsupported-platform") return { kind: "unsupported-platform", runtime: pin.runtime, version: pin.version, platformKey: res.platformKey };
  if (res.kind === "override") return overrideReport(deps, pin, res, started);

  const root = companionCacheRoot(pin.runtime, deps.env, deps.homedir);
  const versionDir = path.join(root, `${pin.version}-${res.flavour}`);
  if (isValidCompanionCache(versionDir, pin.version, res.asset)) return cacheReport(deps, pin, res.flavour, res.asset, versionDir, "cache", started);
  try {
    return await singleFlight(`companion:${versionDir}`, () => provisionManaged(deps, pin, res.flavour, res.asset, root, versionDir, started));
  } catch (e) {
    if (e instanceof ProvisionError) throw e;
    throw new ProvisionError("provision-failed", `provisioning ${pin.runtime} ${pin.version} failed: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
  }
}

// ── Verification before first start ────────────────────────────────────────

/**
 * Hash each stamped native executable of a cached `report` against its stamp, at most once per process
 * per version dir. `true` when verified (or nothing to verify: override, wasm); `false` on mismatch.
 */
export async function verifyExecutablesOnce(report: CompanionReport, partial: Partial<CompanionDeps> = {}): Promise<boolean> {
  const deps: CompanionDeps = { ...defaultCompanionDeps(), ...partial };
  if (report.source === "override" || report.flavour !== "native" || deps.verified.has(report.dir)) return true;
  const stamp = readStamp(report.dir, COMPANION_STAMP);
  if (!stamp) return false;
  for (const file of Object.values(report.executables)) {
    const rel = path.relative(report.dir, file).split(path.sep).join("/");
    const want = stamp.files[rel];
    if (!want) return false;
    try {
      if ((await deps.hashFile(file)) !== want.sha256) return false;
    } catch {
      return false;
    }
  }
  deps.verified.add(report.dir);
  return true;
}

/**
 * Provision, then verify native executables before the first start in this process: on mismatch the
 * version dir is deleted and re-provisioned. Spawn code calls this, not `provisionCompanion`.
 */
export async function prepareCompanionLaunch(pin: CompanionPin, flavour?: CompanionFlavour, partial: Partial<CompanionDeps> = {}): Promise<CompanionOutcome> {
  const deps: CompanionDeps = { ...defaultCompanionDeps(), ...partial };
  const first = await provisionCompanion(pin, flavour, deps);
  if (first.kind !== "ready") return first;
  // One verify → delete → re-provision per dir at a time: a concurrent caller must not delete a fresh tree.
  return singleFlight(`companion-verify:${first.dir}`, async () => {
    if (await verifyExecutablesOnce(first, deps)) return first;
    deps.log(`[pi-blender] cached ${pin.runtime} executable in ${first.dir} does not match its stamp; re-provisioning`);
    fs.rmSync(first.dir, { recursive: true, force: true });
    return provisionCompanion(pin, flavour, deps);
  });
}

// ── Repair ──────────────────────────────────────────────────────────────────

/**
 * After a start failure: re-hash every stamped file of a cached runtime; delete the version dir on any
 * mismatch (the next call re-provisions). No-op (`false`) for overrides and dirs without a companion stamp.
 */
export async function repairCompanion(target: CompanionReport | string, partial: Partial<CompanionDeps> = {}): Promise<boolean> {
  const deps: CompanionDeps = { ...defaultCompanionDeps(), ...partial };
  if (typeof target !== "string" && target.source === "override") return false;
  const dir = typeof target === "string" ? target : target.dir;
  if (!fs.existsSync(path.join(dir, COMPANION_STAMP))) return false;
  const stamp = readStamp(dir, COMPANION_STAMP);
  let intact = stamp !== undefined;
  for (const [rel, want] of Object.entries(stamp?.files ?? {})) {
    if (!intact) break;
    try {
      const file = fileAt(dir, rel);
      intact = fs.statSync(file).size === want.bytes && (await deps.hashFile(file)) === want.sha256;
    } catch {
      intact = false;
    }
  }
  deps.verified.delete(dir);
  if (intact) return false;
  deps.log(`[pi-blender] cached runtime ${dir} failed verification; removing it`);
  fs.rmSync(dir, { recursive: true, force: true });
  return true;
}
