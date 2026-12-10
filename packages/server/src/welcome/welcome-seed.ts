/**
 * Welcome tutorial: boot copy, first-party trust tier, Initialize exemption.
 *
 * The server package ships a built tutorial directory (`packages/server/welcome/`,
 * produced by `build:welcome`) holding `version.json`, `.pi/home.json`, one
 * `{lang}/index.html` per language and `shots/**`. At boot `syncWelcome` copies it
 * into `~/.pi/dashboard/welcome` when the installed `version.json` is absent or
 * differs. The swap is tmp-sibling + rename so a crash never leaves a half-written
 * directory; user-refreshed `shots/` survive unless `shotManifestVersion` changed.
 *
 * Trust: a directory is first-party only when it IS the welcome dir AND every
 * non-`shots/` file of the SHIPPED copy exists there byte-identical (copy-manifest
 * hash). Extra files (auto-seeded defaults, user notes) do not break trust.
 *
 * A missing shipped dir (dev checkout before `build:welcome`) is a silent no-op.
 *
 * See change: add-welcome-tutorial (welcome-tutorial, pinned-directories specs).
 */
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getDashboardConfigDir } from "@blackbelt-technology/pi-dashboard-shared/dashboard-paths.js";
import type { WelcomeVersionFile } from "@blackbelt-technology/pi-dashboard-shared/home-marker.js";
import { samePath } from "@blackbelt-technology/pi-dashboard-shared/platform/paths.js";
import { safeRealpathSync } from "../resolve-path.js";

/** `~/.pi/dashboard/welcome` — resolved at call time so a HOME change (tests) is followed. */
export function getWelcomeDir(): string {
  return path.join(getDashboardConfigDir(), "welcome");
}

/** Directory the build ships inside the server package: `packages/server/welcome/`. */
export function resolveShippedWelcomeDir(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "welcome");
}

/** Read + validate a `version.json`. `null` when absent, unreadable or invalid. */
export function readWelcomeVersion(dir: string): WelcomeVersionFile | null {
  try {
    const raw = JSON.parse(readFileSync(path.join(dir, "version.json"), "utf8")) as unknown;
    if (typeof raw !== "object" || raw === null) return null;
    const { version, shotManifestVersion } = raw as Record<string, unknown>;
    if (typeof version !== "string" || version.length === 0) return null;
    if (shotManifestVersion !== undefined && typeof shotManifestVersion !== "string" && typeof shotManifestVersion !== "number") {
      return null;
    }
    return shotManifestVersion === undefined ? { version } : { version, shotManifestVersion };
  } catch {
    return null;
  }
}

export interface SyncWelcomeOptions {
  shippedDir: string;
  targetDir: string;
  log?: (msg: string) => void;
}

export type SyncWelcomeResult =
  | { action: "created" | "upgraded"; version: string; shotsPreserved: boolean }
  | { action: "noop"; version: string }
  | { action: "skipped"; reason: "shipped-missing" | "copy-failed" };

const sameShotManifest = (a: WelcomeVersionFile, b: WelcomeVersionFile): boolean =>
  String(a.shotManifestVersion) === String(b.shotManifestVersion);

/** Remove leftovers of a crashed earlier swap (any pid): never valid state. */
function removeSwapLeftovers(parent: string, base: string): void {
  for (const name of readdirSync(parent)) {
    if (name.startsWith(`${base}.tmp-`) || name.startsWith(`${base}.old-`)) {
      rmSync(path.join(parent, name), { recursive: true, force: true });
    }
  }
}

/** Put `tmp` at `target`; an existing `target` is parked at `old` first and restored if the rename fails. Also used by `shot-refresh.ts` (reset). */
export function swapIn(tmp: string, target: string, old: string): void {
  if (!existsSync(target)) {
    renameSync(tmp, target);
    return;
  }
  renameSync(target, old);
  try {
    renameSync(tmp, target);
  } catch (err) {
    renameSync(old, target);
    throw err;
  }
  rmSync(old, { recursive: true, force: true });
}

/**
 * Copy the shipped tutorial into `targetDir` when its version differs. Never throws:
 * a failure leaves the previous installed copy untouched and reports `copy-failed`.
 */
export function syncWelcome(opts: SyncWelcomeOptions): SyncWelcomeResult {
  const { shippedDir, targetDir } = opts;
  const log = opts.log ?? ((m: string) => console.log(`[welcome] ${m}`));
  const shipped = readWelcomeVersion(shippedDir);
  if (!shipped) return { action: "skipped", reason: "shipped-missing" };

  const installed = readWelcomeVersion(targetDir);
  if (installed && installed.version === shipped.version) return { action: "noop", version: shipped.version };

  const parent = path.dirname(targetDir);
  const base = path.basename(targetDir);
  const tmp = path.join(parent, `${base}.tmp-${process.pid}`);
  try {
    mkdirSync(parent, { recursive: true });
    removeSwapLeftovers(parent, base);
    cpSync(shippedDir, tmp, { recursive: true });
    const userShots = path.join(targetDir, "shots");
    const keepShots = installed !== null && sameShotManifest(installed, shipped) && existsSync(userShots);
    if (keepShots) cpSync(userShots, path.join(tmp, "shots"), { recursive: true, force: true });
    swapIn(tmp, targetDir, path.join(parent, `${base}.old-${process.pid}`));
    log(`${installed ? "upgraded" : "installed"} tutorial ${shipped.version} → ${targetDir}`);
    return { action: installed ? "upgraded" : "created", version: shipped.version, shotsPreserved: keepShots };
  } catch (err) {
    rmSync(tmp, { recursive: true, force: true });
    log(`copy failed, keeping previous tutorial: ${(err as Error).message}`);
    return { action: "skipped", reason: "copy-failed" };
  }
}

/** Boot entry: copy with the production paths. */
export function syncShippedWelcome(log?: (msg: string) => void): SyncWelcomeResult {
  return syncWelcome({ shippedDir: resolveShippedWelcomeDir(), targetDir: getWelcomeDir(), ...(log ? { log } : {}) });
}

/** Is `cwd` the welcome directory (real-path compare)? Sync (one realpath per side): used on readiness / init-status paths. */
export function isWelcomeDir(cwd: string, welcomeDir: string = getWelcomeDir()): boolean {
  if (!cwd) return false;
  if (samePath(cwd, welcomeDir)) return true;
  return samePath(safeRealpathSync(cwd), safeRealpathSync(welcomeDir));
}

/** Files that make up the copy manifest: everything except `shots/`, as sorted posix relative paths. */
function listManifestFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string, rel: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (!rel && entry.name === "shots") continue;
      if (entry.isDirectory()) walk(path.join(dir, entry.name), childRel);
      else if (entry.isFile()) out.push(childRel);
    }
  };
  walk(root, "");
  return out.sort();
}

/** sha256 over `relpath \0 sha256(content) \n` for each file; `null` when a file is missing/unreadable. */
function hashFiles(root: string, files: readonly string[]): string | null {
  const h = createHash("sha256");
  try {
    for (const rel of files) {
      const content = createHash("sha256").update(readFileSync(path.join(root, rel))).digest("hex");
      h.update(`${rel}\0${content}\n`);
    }
  } catch {
    return null;
  }
  return h.digest("hex");
}

const signature = (root: string, files: readonly string[]): string | null => {
  try {
    return files.map((f) => {
      const s = statSync(path.join(root, f));
      return `${f}:${s.size}:${s.mtimeMs}`;
    }).join("|");
  } catch {
    return null;
  }
};

interface Memo<T> { sig: string; value: T }
let shippedMemo: Memo<{ files: string[]; hash: string }> | null = null;
let installedMemo: Memo<string | null> | null = null;

/** Test seam: drop the stat-signature caches. */
export function resetWelcomeTrustCache(): void {
  shippedMemo = null;
  installedMemo = null;
}

/**
 * First-party trust tier: `cwd` is the welcome dir AND its manifest files match the shipped
 * copy. Anything else — including a missing shipped dir — is "other". Sync; results are
 * cached on the files' (size, mtime) signature so a repeat call costs one stat per file.
 */
export function isFirstPartyWelcome(
  cwd: string,
  opts: { shippedDir?: string; welcomeDir?: string } = {},
): boolean {
  const welcomeDir = opts.welcomeDir ?? getWelcomeDir();
  const shippedDir = opts.shippedDir ?? resolveShippedWelcomeDir();
  if (!isWelcomeDir(cwd, welcomeDir)) return false;
  try {
    if (!existsSync(path.join(shippedDir, "version.json"))) return false;
    const shippedFiles = listManifestFiles(shippedDir);
    const shippedSig = `${shippedDir}#${signature(shippedDir, shippedFiles)}`;
    if (shippedMemo?.sig !== shippedSig) {
      const hash = hashFiles(shippedDir, shippedFiles);
      if (hash === null) return false;
      shippedMemo = { sig: shippedSig, value: { files: shippedFiles, hash } };
    }
    const { files, hash } = shippedMemo.value;
    const installedSig = signature(welcomeDir, files);
    if (installedSig === null) return false;
    const key = `${welcomeDir}#${installedSig}`;
    if (installedMemo?.sig !== key) installedMemo = { sig: key, value: hashFiles(welcomeDir, files) };
    return installedMemo.value === hash;
  } catch {
    return false;
  }
}
