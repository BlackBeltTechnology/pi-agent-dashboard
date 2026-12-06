/**
 * Scope, harness-arm and era derivation for the step table (add-session-step-table).
 *
 * - Scope: only sessions whose recorded `cwd` is the repo root or below (incl. `.worktrees/*`).
 * - harnessArm: derived from EVERY `scripts/ab-context/arms*.json` by EXACT repo-relative cwd
 *   equality (never `startsWith`: arm B's path is a subpath of arm A's). `.worktrees/ab-*` that
 *   no manifest names is `unknown-arm`. A missing `arms.json` / unparsable `arms*.json` aborts.
 * - Eras: constant boundaries covered by `extractorVersion`, never read from live `git log`.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { ContextEra, DoctrineEra } from "./types.js";

/**
 * `AGENTS.md` pipefail test-doctrine fix: d165ca79b "fix(agents): make test verdicts observable
 * with pipefail + summary pattern" (committer date 2026-08-06T08:17:09+02:00).
 */
export const DOCTRINE_ERA_BOUNDARY = "2026-08-06T06:17:09.000Z";
/**
 * Commit landing `context-manager-plugin-cutover`. UNSET until that change lands: every row is
 * `pre-context-manager`. Setting it changes `extractorVersion` (forces a full re-extract).
 */
export const CONTEXT_ERA_BOUNDARY: string | null = null;

export interface EraConfig {
  doctrineBoundary: string;
  contextBoundary: string | null;
}
export const DEFAULT_ERAS: EraConfig = { doctrineBoundary: DOCTRINE_ERA_BOUNDARY, contextBoundary: CONTEXT_ERA_BOUNDARY };

export function doctrineEraOf(startedAt: string, e: EraConfig = DEFAULT_ERAS): DoctrineEra {
  return Date.parse(startedAt) >= Date.parse(e.doctrineBoundary) ? "post-pipefail-fix" : "pre-pipefail-fix";
}

export function contextEraOf(startedAt: string, e: EraConfig = DEFAULT_ERAS): ContextEra {
  if (e.contextBoundary === null) return "pre-context-manager";
  return Date.parse(startedAt) >= Date.parse(e.contextBoundary) ? "post-context-manager" : "pre-context-manager";
}

/** The main repo root for a checkout path (a `.worktrees/<name>` checkout folds into its repo). */
export function resolveRepoRoot(cwd: string): string {
  const i = cwd.indexOf("/.worktrees/");
  return path.posix.resolve(i >= 0 ? cwd.slice(0, i) : cwd);
}

export type ScopeState = "in" | "foreign" | "missing";

/** Repo-relative form of a session cwd: "" = repo root; null = outside the repo / missing. */
export function repoRelative(cwd: string | undefined, repoRoot: string): { state: ScopeState; rel: string | null } {
  if (!cwd) return { state: "missing", rel: null };
  const c = cwd.replace(/\/+$/, "") || "/";
  const r = repoRoot.replace(/\/+$/, "");
  if (c === r) return { state: "in", rel: "" };
  if (c.startsWith(`${r}/`)) return { state: "in", rel: c.slice(r.length + 1) };
  return { state: "foreign", rel: null };
}

export interface ArmDef {
  /** `<manifest stem>:<arm key>` */
  label: string;
  /** repo-relative path; "" = repo root */
  rel: string;
}

export interface Manifests {
  arms: ArmDef[];
  /** arms that contribute no cwd matcher (non-path value, or a path outside this repo) */
  notMatchable: string[];
  files: string[];
}

/** Repo-relative suffix of a manifest arm path — machine independent (design Decision 8/11). */
export function armRelative(armPath: string, repoRoot: string): string | null {
  const p = armPath.replace(/\/+$/, "");
  const r = repoRoot.replace(/\/+$/, "");
  if (p === r) return "";
  if (p.startsWith(`${r}/`)) return p.slice(r.length + 1);
  const i = p.indexOf("/.worktrees/");
  if (i >= 0) return p.slice(i + 1);
  if (path.posix.basename(p) === path.posix.basename(r)) return "";
  return null;
}

export function loadManifests(armsDir: string, repoRoot: string): Manifests {
  const main = path.join(armsDir, "arms.json");
  if (!existsSync(main)) throw new Error(`step-table: harness manifest not found: ${main} (refusing to treat the corpus as arm-free)`);
  const files = readdirSync(armsDir)
    .filter((f) => /^arms(\..+)?\.json$/.test(f))
    .sort();
  const arms: ArmDef[] = [];
  const notMatchable: string[] = [];
  for (const f of files) {
    let doc: unknown;
    try {
      doc = JSON.parse(readFileSync(path.join(armsDir, f), "utf8"));
    } catch (e) {
      throw new Error(`step-table: unparsable harness manifest ${f}: ${(e as Error).message}`);
    }
    if (!doc || typeof doc !== "object" || Array.isArray(doc)) throw new Error(`step-table: harness manifest ${f} is not an object`);
    const stem = f.replace(/\.json$/, "");
    for (const [key, v] of Object.entries(doc as Record<string, unknown>)) {
      const label = `${stem}:${key}`;
      const rel = typeof v === "string" ? armRelative(v, repoRoot) : null;
      if (rel === null) notMatchable.push(label);
      else arms.push({ label, rel });
    }
  }
  return { arms, notMatchable, files };
}

export interface HarnessTag {
  /** null = not a harness session */
  arm: string | null;
  /** excluded from the default report: non-root arm or `unknown-arm` */
  excluded: boolean;
  /** matched arms all sit at the repo root (baseline arm) */
  rootArm: boolean;
}

const AB_WORKTREE = /^\.worktrees\/ab-[^/]+(\/|$)/;

/** Deterministic, text-free project id: the repo root's basename restricted to the guard's token alphabet. */
export function projectNameOf(repoRoot: string): string {
  const id = (path.posix.basename(repoRoot.replace(/\/+$/, "")) || "repo").replace(/[^A-Za-z0-9_.:@+-]/g, "-").slice(0, 48);
  return id || "repo";
}

export function harnessTagOf(rel: string, m: Manifests): HarnessTag {
  if (rel === "") {
    // the repo root: only root arms (the baseline) match, by exact equality — a prefix would tag everything
    const root = m.arms.filter((a) => a.rel === "").map((a) => a.label).sort();
    if (root.length > 0) return { arm: root.join("+"), excluded: false, rootArm: true };
  } else {
    // a session AT or BELOW a non-root arm's path belongs to the most specific such arm
    const under = m.arms.filter((a) => a.rel !== "" && (rel === a.rel || rel.startsWith(`${a.rel}/`)));
    if (under.length > 0) {
      const deepest = Math.max(...under.map((a) => a.rel.length));
      const hit = under.filter((a) => a.rel.length === deepest).map((a) => a.label).sort();
      return { arm: hit.join("+"), excluded: true, rootArm: false };
    }
  }
  if (AB_WORKTREE.test(rel)) return { arm: "unknown-arm", excluded: true, rootArm: false };
  return { arm: null, excluded: false, rootArm: false };
}
