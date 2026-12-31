/**
 * OpenSpec tool module — Recipe-based API for the openspec CLI.
 *
 * Replaces the ad-hoc spawnSync/execFile calls in `openspec-poller.ts`
 * with typed Recipes executed through the runner. The higher-level
 * `pollOpenSpec` / `pollOpenSpecAsync` functions remain in
 * `openspec-poller.ts` (they aggregate list + per-change status into
 * the dashboard's OpenSpecData shape) and now use these primitives.
 *
 * See change: platform-command-executor.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseJsonOrNull } from "../openspec-status-all.js";
import { type Recipe, type Result, resolveExecutorArgv, run, runAsync, unwrap } from "./runner.js";

const OPENSPEC_TIMEOUT = 10_000;
/** `openspec status --all` runs the status computation for every change in one process. */
export const OPENSPEC_STATUS_ALL_TIMEOUT = 30_000;
/** `openspec update` regenerates project skill files; allow more headroom. */
const OPENSPEC_UPDATE_TIMEOUT = 30_000;
/** Init copies templates + writes skills; bounded per the init endpoint contract (60s). */
const OPENSPEC_INIT_TIMEOUT = 60_000;

interface WithCwd {
  cwd: string;
}

// Canonical workflow sets live in the browser-safe types module so client
// code can import them without pulling node:fs. Re-exported here for
// server-side call sites. See change: add-openspec-profile-settings.
export { CORE_WORKFLOWS, EXPANDED_WORKFLOWS } from "../types.js";

// ── Recipes ─────────────────────────────────────────────────────────────────

export const OPENSPEC_LIST: Recipe<WithCwd, unknown | null> = {
  argv: () => ["openspec", "list", "--json"],
  parse: parseJsonOrNull,
  timeout: OPENSPEC_TIMEOUT,
};

export const OPENSPEC_STATUS: Recipe<WithCwd & { change: string }, unknown | null> = {
  argv: ({ change }) => ["openspec", "status", "--change", change, "--json"],
  parse: parseJsonOrNull,
  timeout: OPENSPEC_TIMEOUT,
};

/**
 * `openspec status --all --json` — every change's schema-aware status in ONE
 * spawn. Returns the RAW stdout (JSON parsing and envelope classification run
 * in the poll worker). A non-zero exit (e.g. one broken change → exit 1 with
 * the rest of the JSON complete) arrives as `{ kind: "exit", stdout, stderr }`
 * from the failed-execution result, so callers read stdout + stderr regardless
 * of the exit code — this recipe deliberately does NOT use `tolerate`, which
 * would drop stderr. See change: use-openspec-status-all.
 */
export const OPENSPEC_STATUS_ALL: Recipe<WithCwd, string> = {
  argv: () => ["openspec", "status", "--all", "--json"],
  parse: (out) => out,
  timeout: OPENSPEC_STATUS_ALL_TIMEOUT,
};

/**
 * `openspec archive --completed` — bulk-archives all completed changes.
 * Stdout is human-readable (not JSON); callers typically don't parse it,
 * they just await success/failure.
 */
export const OPENSPEC_ARCHIVE_COMPLETED: Recipe<WithCwd, string> = {
  argv: () => ["openspec", "archive", "--completed"],
  parse: (out) => out,
  // Archive operations can be slow when many changes are processed.
  timeout: 30_000,
};

/**
 * `openspec config list --json` — returns the global workflow config
 * (profile / delivery / enabled workflow commands) for the calling user.
 * See change: redesign-session-card-and-composer (config-driven-workflow).
 */
export const OPENSPEC_CONFIG_LIST: Recipe<WithCwd, unknown | null> = {
  argv: () => ["openspec", "config", "list", "--json"],
  parse: parseJsonOrNull,
  timeout: OPENSPEC_TIMEOUT,
};

/**
 * `openspec config profile <preset>` — applies a named CLI profile preset.
 * Only `core` is a valid preset in openspec v1.3.x; `expanded`/`custom`
 * have no preset and are written as JSON instead.
 * See change: add-openspec-profile-settings.
 */
export const OPENSPEC_CONFIG_PROFILE: Recipe<WithCwd & { preset: string }, string> = {
  argv: ({ preset }) => ["openspec", "config", "profile", preset],
  parse: (out) => out,
  timeout: OPENSPEC_TIMEOUT,
};

/**
 * `openspec update` — regenerates a project's OpenSpec instruction / skill
 * files to match the current global config. Run per-cwd.
 * See change: add-openspec-profile-settings.
 */
export const OPENSPEC_UPDATE: Recipe<WithCwd, string> = {
  argv: () => ["openspec", "update"],
  parse: (out) => out,
  timeout: OPENSPEC_UPDATE_TIMEOUT,
};

/**
 * Where `openspec init` writes the generated `openspec-*` skills:
 *  - `project`: `<cwd>/.agents/skills/` (CLI with `--scope`, 2.1 and newer);
 *  - `global`: `~/.agents/skills/`, for a project whose config sets
 *    `skillsScope: global`. No `--force`: it would discard the user's edits to
 *    skills shared by all projects, so the CLI refuses instead;
 *  - `unscoped`: `<cwd>/.pi/skills/`, for a CLI without `--scope` (commander is
 *    strict, so an unregistered flag is an error).
 * Never run a CLI that has `--scope` without it: it then writes to the user's
 * home. See change: upgrade-openspec-cli-2 (D1).
 */
export type OpenSpecInitSkills = "project" | "global" | "unscoped";

const INIT_SKILL_FLAGS: Record<OpenSpecInitSkills, readonly string[]> = {
  project: ["--force", "--scope", "project"],
  global: [],
  unscoped: ["--force"],
};

/**
 * `openspec init <cwd> --tools pi …` — the exact argv the init endpoint runs.
 * `--profile` is deliberately absent — the CLI validates it to `core|custom`
 * only, while the dashboard's profile may be the alias `expanded`; the endpoint
 * heals the global config instead and lets init read it. `--tools pi` is what
 * writes the skills; omitting it reproduces the dead-buttons defect. Argv is an
 * array, never a shell string.
 * See change: add-openspec-init-affordances.
 */
export const OPENSPEC_INIT: Recipe<WithCwd & { skills: OpenSpecInitSkills }, string> = {
  argv: ({ cwd, skills }) => ["openspec", "init", cwd, "--tools", "pi", ...INIT_SKILL_FLAGS[skills]],
  parse: (out) => out,
  timeout: OPENSPEC_INIT_TIMEOUT,
};

/**
 * `openspec init --help` — support probe. The endpoint runs it once per
 * process, refuses to spawn init when the resolved CLI does not register
 * `--tools`, and passes `--scope` only when it is registered. See change: add-openspec-init-affordances.
 */
export const OPENSPEC_INIT_HELP: Recipe<WithCwd, string> = {
  argv: () => ["openspec", "init", "--help"],
  parse: (out) => out,
};

/**
 * `openspec --version` — the resolved CLI's version, trimmed. Callers that need
 * hermetic output (workflow-schema generation) pass a scratch `cwd`.
 * See change: add-pi-spec-driven-schema.
 */
export const OPENSPEC_VERSION: Recipe<WithCwd, string> = {
  argv: () => ["openspec", "--version"],
  parse: (out) => out.trim(),
  timeout: OPENSPEC_TIMEOUT,
};

/**
 * `openspec schema which <name> --json` — raw stdout (callers parse it; on
 * "not found" the CLI exits 1 with JSON on stdout, which arrives through the
 * failed-execution result). Callers pass `ctx.env.XDG_DATA_HOME` to hide
 * user-level schemas. See change: add-pi-spec-driven-schema.
 */
export const OPENSPEC_SCHEMA_WHICH: Recipe<WithCwd & { name: string }, string> = {
  argv: ({ name }) => ["openspec", "schema", "which", name, "--json"],
  parse: (out) => out,
  timeout: OPENSPEC_TIMEOUT,
};

/**
 * `openspec schema fork <source> <name> --force` — copies a schema into
 * `<cwd>/openspec/schemas/<name>`. See change: add-pi-spec-driven-schema.
 */
export const OPENSPEC_SCHEMA_FORK: Recipe<WithCwd & { source: string; name: string }, string> = {
  argv: ({ source, name }) => ["openspec", "schema", "fork", source, name, "--force"],
  parse: (out) => out,
  timeout: OPENSPEC_TIMEOUT,
};

/**
 * `openspec schema validate <name> --json` — raw stdout; an invalid schema
 * exits non-zero. See change: add-pi-spec-driven-schema.
 */
export const OPENSPEC_SCHEMA_VALIDATE: Recipe<WithCwd & { name: string }, string> = {
  argv: ({ name }) => ["openspec", "schema", "validate", name, "--json"],
  parse: (out) => out,
  timeout: OPENSPEC_TIMEOUT,
};

export const OPENSPEC_RECIPES = {
  OPENSPEC_LIST,
  OPENSPEC_STATUS,
  OPENSPEC_STATUS_ALL,
  OPENSPEC_ARCHIVE_COMPLETED,
  OPENSPEC_CONFIG_LIST,
  OPENSPEC_CONFIG_PROFILE,
  OPENSPEC_UPDATE,
  OPENSPEC_INIT,
  OPENSPEC_INIT_HELP,
  OPENSPEC_VERSION,
  OPENSPEC_SCHEMA_WHICH,
  OPENSPEC_SCHEMA_FORK,
  OPENSPEC_SCHEMA_VALIDATE,
} as const;

// ── Public API ──────────────────────────────────────────────────────────────

/** Run `openspec list --json` and return the parsed JSON, or null on failure. */
export function list(input: WithCwd): Result<unknown | null> {
  return run(OPENSPEC_LIST, input, { cwd: input.cwd });
}

/** Run `openspec status --change <name> --json` and return parsed JSON or null. */
export function status(input: WithCwd & { change: string }): Result<unknown | null> {
  return run(OPENSPEC_STATUS, input, { cwd: input.cwd });
}

/** Run `openspec archive --completed`. Returns raw stdout on success. */
export function archiveCompleted(input: WithCwd): Result<string> {
  return run(OPENSPEC_ARCHIVE_COMPLETED, input, { cwd: input.cwd });
}

/** Run `openspec config list --json`. Returns parsed JSON or null. */
export function configList(input: WithCwd): Result<unknown | null> {
  return run(OPENSPEC_CONFIG_LIST, input, { cwd: input.cwd });
}

export function configListOr(input: WithCwd, fallback: unknown | null = null): unknown | null {
  return unwrap(configList(input), fallback);
}

/**
 * Async sibling of `configList`. Runs `openspec config list --json` via the
 * non-blocking spawn path so a cold read (the CLI takes ~1s) does not block
 * the event loop and stall concurrent HTTP requests.
 * See change: fix-openspec-profile-load-race.
 */
export function configListAsync(input: WithCwd): Promise<Result<unknown | null>> {
  return runAsync(OPENSPEC_CONFIG_LIST, input, { cwd: input.cwd });
}

export async function configListOrAsync(
  input: WithCwd,
  fallback: unknown | null = null,
): Promise<unknown | null> {
  return unwrap(await configListAsync(input), fallback);
}

/**
 * Run `openspec init <cwd> --tools pi …` (60s-bounded). Binary resolves
 * through the tool-registry — never a bare `openspec` from PATH. See change:
 * add-openspec-init-affordances.
 */
export function initAsync(input: WithCwd & { skills: OpenSpecInitSkills }): Promise<Result<string>> {
  return runAsync(OPENSPEC_INIT, input, { cwd: input.cwd });
}

/**
 * Run `openspec init --help` — support probe for the init endpoint. The help
 * output is cwd-independent; runs from the server cwd.
 */
export function initHelpAsync(): Promise<Result<string>> {
  return runAsync(OPENSPEC_INIT_HELP, { cwd: process.cwd() }, {});
}

/** Run `openspec config profile <preset>`. Returns raw stdout on success. */
export function configProfile(input: WithCwd & { preset: string }): Result<string> {
  return run(OPENSPEC_CONFIG_PROFILE, input, { cwd: input.cwd });
}

export function configProfileOr(input: WithCwd & { preset: string }, fallback = ""): string {
  return unwrap(configProfile(input), fallback);
}

/** Run `openspec update` in a project cwd. Returns raw stdout on success. */
export function update(input: WithCwd): Result<string> {
  return run(OPENSPEC_UPDATE, input, { cwd: input.cwd });
}

export function updateOr(input: WithCwd, fallback = ""): string {
  return unwrap(update(input), fallback);
}

// ── Installed-CLI version (status --all support cache key) ──────────────────

const OPENSPEC_PACKAGE_NAME = "@fission-ai/openspec";

/**
 * Install dir + `version` of the `@fission-ai/openspec` package the resolved CLI
 * belongs to: `realpath` of the resolved script, then the nearest ancestor
 * `package.json` with that name. `null` when nothing resolves. The
 * `bin/openspec.js` shim's mtime is NOT a key — upgrades do not touch it.
 * See change: use-openspec-status-all.
 */
export async function resolveOpenSpecPackageInfo(): Promise<{ dir: string; version: string | null } | null> {
  try {
    const argv = resolveExecutorArgv("openspec", []);
    if (!argv) return null;
    // Executor topology: `[node, <script>.js, ...]`. A bare PATH binary (no
    // registry yet) is tried as-is — an npm `.bin` symlink realpaths into the package.
    const script = argv.find((a) => /\.(?:[cm]?js)$/i.test(a)) ?? argv[0];
    let dir = path.dirname(await fs.promises.realpath(script));
    for (let i = 0; i < 12; i++) {
      try {
        const pkg = JSON.parse(await fs.promises.readFile(path.join(dir, "package.json"), "utf8"));
        if (pkg?.name === OPENSPEC_PACKAGE_NAME) {
          return { dir, version: typeof pkg.version === "string" ? pkg.version : null };
        }
      } catch {
        // no package.json at this level (or unreadable) — keep walking up
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  } catch {
    // unresolvable CLI — caller treats null as "version unknown"
  }
  return null;
}

/** `version` of the resolved `@fission-ai/openspec` package, or `null`. See change: use-openspec-status-all. */
export async function resolveOpenSpecPackageVersion(): Promise<string | null> {
  return (await resolveOpenSpecPackageInfo())?.version ?? null;
}

/** `<package>/schemas` of the resolved CLI (the package built-in schemas), or `null`. See change: add-pi-spec-driven-schema. */
export async function resolveOpenSpecPackageSchemasDir(): Promise<string | null> {
  const info = await resolveOpenSpecPackageInfo();
  return info ? path.join(info.dir, "schemas") : null;
}

/** `$XDG_DATA_HOME/openspec/schemas` (else the OS default), mirroring OpenSpec's `getUserSchemasDir`. */
export function userSchemasDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.XDG_DATA_HOME) return path.join(env.XDG_DATA_HOME, "openspec", "schemas");
  if (process.platform === "win32") {
    return path.join(env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "openspec", "schemas");
  }
  return path.join(os.homedir(), ".local", "share", "openspec", "schemas");
}

// ── Global config file write (expanded/custom path) ─────────────────────────

/** Resolve the global OpenSpec config file path (`~/.config/openspec/config.json`). */
export function openSpecConfigFilePath(): string {
  return path.join(os.homedir(), ".config", "openspec", "config.json");
}

export interface WriteOpenSpecConfigResult {
  success: boolean;
  error?: string;
}

/**
 * Atomically merge `{ profile, workflows }` into the global config file,
 * preserving all other keys (delivery, telemetry, featureFlags). Writes to a
 * temp file in the same directory then `rename()`s over the target so a
 * concurrent reader never observes a partial file; a failed write leaves the
 * original intact. See change: add-openspec-profile-settings.
 */
export function writeOpenSpecConfigFile(partial: {
  profile: string;
  workflows: string[];
}): WriteOpenSpecConfigResult {
  const file = openSpecConfigFilePath();
  const dir = path.dirname(file);
  try {
    let existing: Record<string, unknown> = {};
    try {
      const raw = fs.readFileSync(file, "utf-8");
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") existing = parsed as Record<string, unknown>;
    } catch {
      // No existing file / unreadable — start from empty, preserve nothing.
    }

    const merged = {
      ...existing,
      profile: partial.profile,
      workflows: [...partial.workflows],
    };

    fs.mkdirSync(dir, { recursive: true });
    const tmp = path.join(dir, `.config.json.tmp-${process.pid}-${Date.now()}`);
    fs.writeFileSync(tmp, JSON.stringify(merged, null, 2) + "\n");
    try {
      fs.renameSync(tmp, file);
    } catch (err) {
      try { fs.unlinkSync(tmp); } catch { /* best effort */ }
      throw err;
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message ?? "write failed" };
  }
}

/**
 * Stable, order-independent signature of a workflow set. Used to detect
 * per-cwd staleness: a project is up-to-date when its recorded signature
 * equals the current global config's signature.
 * See change: add-openspec-profile-settings.
 */
export function workflowSetSignature(workflows: string[]): string {
  const normalized = Array.from(new Set(workflows.map((w) => w.trim()).filter(Boolean))).sort();
  return crypto.createHash("sha256").update(normalized.join("\n")).digest("hex").slice(0, 16);
}

// ── Best-effort variants (mirror the pattern established in git.ts) ─────────

export function listOr(input: WithCwd, fallback: unknown | null = null): unknown | null {
  return unwrap(list(input), fallback);
}

export function statusOr(
  input: WithCwd & { change: string },
  fallback: unknown | null = null,
): unknown | null {
  return unwrap(status(input), fallback);
}
