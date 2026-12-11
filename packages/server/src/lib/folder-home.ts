/**
 * Folder home marker: validation + opaque `dirId` registry.
 *
 * A directory declares a custom home page in `<dir>/.pi/home.json`. `readHomeMarker`
 * validates it (shape, entry confinement incl. symlink-out, at least one entry file) and
 * fails open: any rejection is `invalid`, never a throw. The registry hands out an opaque
 * `dirId` for known folders (pinned ∪ workspace) and maps it back for the file route.
 *
 * `dirId` = base64url(HMAC-SHA256(per-process secret, known folder path)). Stateless: nothing
 * to grow or prune, an unpinned folder's id stops resolving at once, and ids never leak paths.
 * A server restart invalidates ids; the client refetches the marker.
 *
 * See change: add-welcome-tutorial (folder-home-marker spec).
 */
import { createHmac, randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  type FolderHomeData,
  HOME_MARKER_LANGS,
  HOME_MARKER_RELPATH,
  type HomeMarker,
  type HomeMarkerInvalidReason,
} from "@blackbelt-technology/pi-dashboard-shared/home-marker.js";
import { samePath } from "@blackbelt-technology/pi-dashboard-shared/platform/paths.js";
import { isDashboardStatePath } from "./dashboard-state-guard.js";
import { safeRealpath, within } from "./path-containment.js";

const MARKER_MAX_BYTES = 8 * 1024;
const ENTRY_MAX_CHARS = 256;
const FALLBACK_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,15}$/;

export type MarkerResult =
  | { state: "none" }
  | { state: "ok"; marker: HomeMarker }
  | { state: "invalid"; reason: HomeMarkerInvalidReason };

const invalid = (reason: HomeMarkerInvalidReason): MarkerResult => ({ state: "invalid", reason });

/** Lexical check of an entry template (with `{lang}` replaced). `null` = fine. */
function entryProblem(entry: string): "bad-entry" | "entry-escapes" | null {
  if (entry.length === 0 || entry.length > ENTRY_MAX_CHARS) return "bad-entry";
  if (entry.includes("\0") || entry.includes("\\")) return "bad-entry";
  const probe = entry.replaceAll("{lang}", "en");
  if (path.posix.isAbsolute(probe) || /^[A-Za-z]:/.test(probe)) return "entry-escapes";
  const segments = probe.split("/");
  if (segments.some((seg) => seg === "..")) return "entry-escapes";
  // The file route never serves dot segments or `node_modules` (`isHomeAssetServed`): such an entry could not load.
  if (segments.some((seg) => seg.startsWith(".") || seg === "node_modules")) return "bad-entry";
  return null;
}

/** Shape + lexical validation of the parsed marker JSON. */
function parseMarkerShape(raw: unknown): MarkerResult {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return invalid("bad-shape");
  const { v, entry, fallback, showPrompt } = raw as Record<string, unknown>;
  if (typeof v !== "number") return invalid("bad-shape");
  if (v !== 1) return invalid("unsupported-version");
  if (typeof entry !== "string") return invalid("bad-shape");
  if (fallback !== undefined && typeof fallback !== "string") return invalid("bad-shape");
  if (showPrompt !== undefined && typeof showPrompt !== "boolean") return invalid("bad-shape");
  const problem = entryProblem(entry);
  if (problem) return invalid(problem);
  if (fallback !== undefined && !FALLBACK_RE.test(fallback)) return invalid("bad-fallback");
  return { state: "ok", marker: { v: 1, entry, fallback: fallback ?? null, showPrompt: showPrompt === true } };
}

/** Entry files the marker can resolve to: every probed language, or the literal entry. */
export function entryCandidates(marker: HomeMarker): string[] {
  if (!marker.entry.includes("{lang}")) return [marker.entry];
  const langs = new Set([...(marker.fallback !== null ? [marker.fallback] : []), ...HOME_MARKER_LANGS]);
  return [...langs].map((l) => marker.entry.replaceAll("{lang}", l));
}

/** Confinement of the entry files (symlink-out → `entry-escapes`) and at least one present (`entry-missing`). */
async function checkEntryFiles(realDir: string, marker: HomeMarker): Promise<HomeMarkerInvalidReason | null> {
  let found = 0;
  for (const rel of entryCandidates(marker)) {
    const resolved = path.resolve(realDir, rel);
    if (!within(resolved, realDir)) return "entry-escapes";
    let real: string;
    try {
      real = await fs.realpath(resolved);
    } catch {
      continue;
    }
    if (!within(real, realDir)) return "entry-escapes";
    if ((await fs.stat(real)).isFile()) found++;
  }
  return found === 0 ? "entry-missing" : null;
}

/** Read and validate `<dir>/.pi/home.json`. Never throws. */
export async function readHomeMarker(dir: string): Promise<MarkerResult> {
  try {
    const realDir = await safeRealpath(dir);
    let realMarker: string;
    try {
      realMarker = await fs.realpath(path.join(realDir, HOME_MARKER_RELPATH));
    } catch {
      return { state: "none" };
    }
    if (!within(realMarker, realDir) || (await isDashboardStatePath(realMarker)) === "always") {
      return invalid("marker-escapes");
    }
    const stat = await fs.stat(realMarker);
    if (!stat.isFile()) return { state: "none" };
    if (stat.size > MARKER_MAX_BYTES) return invalid("too-large");

    let raw: unknown;
    try {
      raw = JSON.parse(await fs.readFile(realMarker, "utf8"));
    } catch (err) {
      return invalid(err instanceof SyntaxError ? "malformed-json" : "unreadable");
    }
    const parsed = parseMarkerShape(raw);
    if (parsed.state !== "ok") return parsed;
    const problem = await checkEntryFiles(realDir, parsed.marker);
    return problem ? invalid(problem) : parsed;
  } catch {
    return invalid("unreadable");
  }
}

export interface FolderHomeRegistryDeps {
  /** Pinned directories ∪ workspace folders, read per call. */
  knownCwds: () => string[];
  /** First-party trust tier for a known folder path. */
  isFirstParty?: (cwd: string) => boolean;
  /** Called ONCE per (dir, reason) when a marker is rejected (fail-open log). */
  onReject?: (dir: string, reason: HomeMarkerInvalidReason) => void;
}

export interface FolderHomeRegistry {
  /** `null` = `cwd` is not a known folder (refused). Otherwise the wire result. */
  lookup(cwd: string): Promise<FolderHomeData | null>;
  /** Folder for an issued id whose marker is still valid now; else `null`. */
  resolveDir(dirId: string): Promise<{ cwd: string; marker: HomeMarker } | null>;
}

export function createFolderHomeRegistry(deps: FolderHomeRegistryDeps): FolderHomeRegistry {
  const secret = randomBytes(32);
  const idFor = (known: string): string => createHmac("sha256", secret).update(known).digest("base64url").slice(0, 22);
  const reported = new Set<string>();
  const report = (dir: string, reason: HomeMarkerInvalidReason): void => {
    const key = `${dir}\0${reason}`;
    if (reported.has(key)) return;
    reported.add(key);
    deps.onReject?.(dir, reason);
  };

  async function findKnown(cwd: string): Promise<string | null> {
    const known = deps.knownCwds();
    const direct = known.find((k) => samePath(k, cwd));
    if (direct !== undefined) return direct;
    const real = await safeRealpath(cwd);
    for (const k of known) if (samePath(await safeRealpath(k), real)) return k;
    return null;
  }

  return {
    async lookup(cwd) {
      const known = await findKnown(cwd);
      if (known === null) return null;
      const result = await readHomeMarker(known);
      if (result.state === "none") return { state: "none" };
      if (result.state === "invalid") {
        report(known, result.reason);
        return { state: "invalid", reason: result.reason };
      }
      return { state: "ok", dirId: idFor(known), marker: result.marker, firstParty: deps.isFirstParty?.(known) === true };
    },
    async resolveDir(dirId) {
      const known = deps.knownCwds().find((k) => idFor(k) === dirId);
      if (known === undefined) return null;
      const result = await readHomeMarker(known);
      if (result.state === "invalid") report(known, result.reason);
      return result.state === "ok" ? { cwd: known, marker: result.marker } : null;
    },
  };
}
