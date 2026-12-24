/**
 * `openspec-pipeline config --json [--change <name>]` — the one place that reads
 * `.pi/openspec-pipeline.json`. Validates the shape (unknown keys are errors), validates
 * values before any substitution, applies defaults and `isolation.mode` implications,
 * and prints the resolved object with `configHash` / `commandsHash`. With `--change` it
 * also prints `expanded`: the same object with `{change}` / `{baseRef}` substituted.
 *
 * Exit codes: 0 ok · 1 invalid config (stderr names the key) · 2 usage · 3 missing file
 * (message names the `setup-openspec-pipeline` skill).
 *
 * This module never starts a process on the validation path (a rejected value must not
 * reach git); `git` is only used to read the in-place entry record while expanding.
 * See change: add-portable-openspec-pipeline (design D3/D4).
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CATEGORIES, CONFIG_SCHEMA, type SchemaNode } from "./schema.ts";

export const CONFIG_REL = path.join(".pi", "openspec-pipeline.json");
export const IN_PLACE_BASE_REF_MARKER = "expanded at run time from the entry record";
export const DEFAULT_RUBRIC_SYMBOL = "<default:eng-disciplines/review-code>";
export const ENG_DISCIPLINES_PKG = "@blackbelt-technology/pi-dashboard-eng-disciplines";
const CHANGE_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const PREFIX_RE = /^[A-Za-z0-9._-]*$/;
const MODEL_RE = /^[A-Za-z0-9@][A-Za-z0-9@._:/-]*$/;
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
/** Characters allowed in a ref / path-ish value that may be substituted unquoted into a shell command. */
const SAFE_REF_RE = /^[A-Za-z0-9._/-]+$/;
const SAFE_PATH_RE = /^[A-Za-z0-9._/-]+$/;
const START_REF_RE = /^[0-9a-f]{40,64}$/;

/** Keys whose edit never changes what runs (design D4): excluded from `commandsHash`. */
export const COMMANDS_HASH_ALLOWLIST = [
  "version",
  "review.local.maxRounds",
  "review.local.timeoutMs",
  "forge.deleteBranch",
  "interactive.minBriefChars",
  "defer.legacyKeywords",
  "tasks.tickGuard",
] as const;

export class ConfigError extends Error {
  readonly lines: string[];
  readonly exitCode: 1 | 3;
  constructor(lines: string[], exitCode: 1 | 3 = 1) {
    super(lines.join("\n"));
    this.lines = lines;
    this.exitCode = exitCode;
  }
}

export interface ConflictRecipe {
  glob: string;
  strategy: string;
  then?: string | null;
}
export interface LevelConfig {
  glob: string | null;
  cmd: string | null;
  needsHarness: boolean;
  category: (typeof CATEGORIES)[number];
}
export interface ResolvedConfig {
  version: 1;
  git: {
    remote: string;
    baseBranch: string;
    baseRef: string;
    branchTemplate: string;
    commitTemplate: string;
    integrate: "merge" | "none";
    conflictRecipes: ConflictRecipe[];
    pushInPlace: boolean;
  };
  isolation: { mode: "worktree" | "branch" | "in-place"; worktreeDir: string; worktreePrefix: string };
  openspec: { changesDir: string; archiveDir: string; specsDir: string };
  tests: { framework: string | null; levels: Record<string, LevelConfig> };
  harness: { enabled: boolean; up: string | null; down: string | null; stateFile: string | null; portKey: string | null };
  verify: { test: string | null; build: string | null; failPattern: string };
  gates: {
    enforcers: string[];
    codeql: { enabled: boolean; cmd: string | null; script: string | null; baselineFile: string | null };
    deps: { enabled: boolean };
    specCollateral: string | null;
    staleChangeDirs: boolean;
  };
  review: {
    local: {
      enabled: boolean;
      model: string;
      agent: string;
      /** Absolute path of the installed default, `null` when it is not installed, else the value as written. */
      rubricPath: string | null;
      rubricPathSource: "default" | "config";
      timeoutMs: number;
      maxRounds: 1 | 2;
    };
    planModels: string[];
    remote: { engine: "coderabbit" | "none"; enabled: boolean; botLogins: string[] };
  };
  forge: {
    kind: "github" | "gitlab" | "none";
    cli: string | null;
    pr: boolean;
    mergeStrategy: "squash" | "merge" | "rebase";
    deleteBranch: boolean;
    ciTools: { listRuns: string | null; showFailedRun: string | null };
  };
  mockups: { enabled: boolean; indexFile: string | null; cli: string | null };
  docs: { enabled: boolean; path: string | null };
  dashboard: { url: string | null };
  interactive: { minBriefChars: number };
  defer: { legacyKeywords: string[] };
  postShip: { faqMine: { envFlag: string | null } };
  tasks: { tickGuard: "block" | "warn" | "off" };
}

export interface Resolved extends ResolvedConfig {
  configHash: string;
  commandsHash: string;
  /** Directory holding `.pi/openspec-pipeline.json`. */
  projectRoot: string;
  /** Present with `--change`: the config with `{change}` / `{baseRef}` substituted. */
  change?: string;
  expanded?: ResolvedConfig;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

// ---------------------------------------------------------------- shape validation

function describe(v: unknown): string {
  return v === null ? "null" : Array.isArray(v) ? "array" : typeof v;
}

/** Validate `value` against the schema tree; appends `path: message` lines to `errors`. */
export function validateShape(node: SchemaNode, value: unknown, at: string, errors: string[]): void {
  const here = at || "config";
  switch (node.kind) {
    case "object": {
      if (!isObj(value)) return void errors.push(`${here}: expected an object, got ${describe(value)}`);
      for (const key of Object.keys(value)) {
        if (!Object.hasOwn(node.props, key)) errors.push(`${at ? `${at}.` : ""}${key}: unknown key '${key}'`);
      }
      for (const req of node.required ?? []) {
        if (!Object.hasOwn(value, req)) errors.push(`${at ? `${at}.` : ""}${req}: required key is missing`);
      }
      for (const [key, sub] of Object.entries(node.props)) {
        if (Object.hasOwn(value, key)) validateShape(sub, value[key], at ? `${at}.${key}` : key, errors);
      }
      return;
    }
    case "map": {
      if (!isObj(value)) return void errors.push(`${here}: expected an object, got ${describe(value)}`);
      for (const key of Object.keys(value)) {
        if (!new RegExp(node.nameRe).test(key)) errors.push(`${at}.${key}: invalid name (allowed: ${node.nameRe})`);
        else validateShape(node.value, value[key], `${at}.${key}`, errors);
      }
      return;
    }
    case "string":
      if (typeof value !== "string" && !(node.nullable && value === null)) {
        errors.push(`${here}: expected ${node.nullable ? "a string or null" : "a string"}, got ${describe(value)}`);
      }
      return;
    case "boolean":
      if (typeof value !== "boolean") errors.push(`${here}: expected a boolean, got ${describe(value)}`);
      return;
    case "integer":
      if (typeof value !== "number" || !Number.isInteger(value) || (node.min !== undefined && value < node.min)) {
        errors.push(`${here}: expected an integer${node.min !== undefined ? ` >= ${node.min}` : ""}, got ${JSON.stringify(value)}`);
      }
      return;
    case "enum":
      if (!node.values.includes(value as string | number)) {
        errors.push(`${here}: must be one of ${node.values.join(" | ")} (got ${JSON.stringify(value)})`);
      }
      return;
    case "const":
      if (value !== node.value) errors.push(`${here}: must be ${node.value} (got ${JSON.stringify(value)})`);
      return;
    case "array": {
      if (!Array.isArray(value)) return void errors.push(`${here}: expected an array, got ${describe(value)}`);
      value.forEach((item, i) => validateShape(node.item, item, `${at}.${i}`, errors));
      return;
    }
  }
}

// ---------------------------------------------------------------- value validation

/** Stricter-than-`git check-ref-format` ref rules: nothing here needs quoting in a shell command. */
function refProblem(value: string): string | null {
  if (value === "") return "must not be empty";
  if (value.startsWith("-")) return "must not start with '-'";
  if (!SAFE_REF_RE.test(value)) return "may contain only letters, digits and . _ / -";
  if (value.includes("..")) return "must not contain '..'";
  if (value.includes("//") || value.startsWith("/") || value.endsWith("/")) return "has an empty path component";
  if (value.endsWith(".")) return "must not end with '.'";
  for (const part of value.split("/")) {
    if (part.startsWith(".")) return "a path component must not start with '.'";
    if (part.endsWith(".lock")) return "a path component must not end with '.lock'";
  }
  return null;
}

/** Relative in-repo path (no absolute, no `..`, safe characters) used by openspec/harness keys. */
function relPathProblem(value: string): string | null {
  if (value === "") return "must not be empty";
  if (!SAFE_PATH_RE.test(value)) return "may contain only letters, digits and . _ / -";
  if (value.startsWith("/") || value.startsWith("-")) return "must be a relative path not starting with '-'";
  if (value.split("/").includes("..")) return "must not contain '..'";
  return null;
}

/** `worktreeDir` must resolve inside the repository root or its parent directory. */
function worktreeDirProblem(value: string): string | null {
  if (value === "") return "must not be empty";
  if (value.includes("\0") || value.includes("\\")) return "must use '/' separators and no NUL";
  if (path.posix.isAbsolute(value) || /^[A-Za-z]:/.test(value)) return "must be a relative path";
  if (value.startsWith("-")) return "must not start with '-'";
  const norm = path.posix.normalize(value);
  if (norm === "../.." || norm.startsWith("../../")) return "must resolve inside the repository root or its parent directory";
  return null;
}

function validateValues(raw: Obj, errors: string[]): void {
  const g = (pathKey: string): unknown => pathKey.split(".").reduce<unknown>((o, k) => (isObj(o) ? o[k] : undefined), raw);
  const check = (key: string, problem: (v: string) => string | null): void => {
    const v = g(key);
    if (typeof v !== "string") return;
    const p = problem(v);
    if (p) errors.push(`${key}: ${p}`);
  };
  check("git.remote", refProblem);
  check("git.baseBranch", refProblem);
  check("git.baseRef", refProblem);
  check("git.branchTemplate", (v) => {
    if (!v.includes("{change}")) return "must contain {change}";
    return refProblem(v.replaceAll("{change}", "a"));
  });
  check("isolation.worktreeDir", worktreeDirProblem);
  check("isolation.worktreePrefix", (v) => (PREFIX_RE.test(v) ? null : "must match ^[A-Za-z0-9._-]*$"));
  check("review.local.model", (v) => (MODEL_RE.test(v) ? null : "must match ^[A-Za-z0-9@][A-Za-z0-9@._:/-]*$"));
  check("review.local.agent", (v) => (NAME_RE.test(v) ? null : "must match ^[A-Za-z0-9][A-Za-z0-9._-]*$"));
  check("openspec.changesDir", relPathProblem);
  check("openspec.archiveDir", relPathProblem);
  check("openspec.specsDir", relPathProblem);
  check("harness.stateFile", relPathProblem);
}

// ---------------------------------------------------------------- defaults + implications

const CATEGORY_ALIASES: Record<string, (typeof CATEGORIES)[number]> = { unit: "L1", smoke: "L2", e2e: "L3" };
const CODERABBIT_BOTS = ["coderabbitai", "coderabbit[bot]", "coderabbitai[bot]"];
export const LEGACY_KEYWORDS = ["qa", "manual", "verify", "smoke", "e2e", "acceptance", "test by hand"];

/** Find the user-scope / project-scope / node_modules install of eng-disciplines' `review-code` skill. */
export function findDefaultRubric(projectRoot: string, home: string): string | null {
  const rel = path.join(".pi", "skills", "review-code", "SKILL.md");
  const candidates = [
    path.join(home, ".pi", "agent", "npm", "node_modules", ENG_DISCIPLINES_PKG),
    path.join(projectRoot, ".pi", "npm", "node_modules", ENG_DISCIPLINES_PKG),
  ];
  for (let dir = projectRoot; ; dir = path.dirname(dir)) {
    candidates.push(path.join(dir, "node_modules", ENG_DISCIPLINES_PKG));
    if (path.dirname(dir) === dir) break;
  }
  for (const c of candidates) {
    const f = path.join(c, rel);
    if (fs.existsSync(f)) return f;
  }
  return null;
}

function applyDefaults(raw: Obj, projectRoot: string, home: string, errors: string[]): ResolvedConfig {
  const sec = (k: string): Obj => (isObj(raw[k]) ? (raw[k] as Obj) : {});
  const sub = (o: Obj, k: string): Obj => (isObj(o[k]) ? (o[k] as Obj) : {});
  const git = sec("git");
  const iso = sec("isolation");
  const ope = sec("openspec");
  const tests = sec("tests");
  const har = sec("harness");
  const ver = sec("verify");
  const gates = sec("gates");
  const review = sec("review");
  const rl = sub(review, "local");
  const rr = sub(review, "remote");
  const forge = sec("forge");
  const mock = sec("mockups");
  const docs = sec("docs");
  const dflt = <T>(v: unknown, d: T): T => (v === undefined ? d : (v as T));

  const mode = dflt<ResolvedConfig["isolation"]["mode"]>(iso.mode, "worktree");
  const inPlace = mode === "in-place";

  // In-place implications: an unset key is filled, an explicit opposite is an error.
  const contradict = (key: string, shown: string): void => {
    errors.push(`${key}: isolation.mode is in-place, which forbids ${key}: ${shown}`);
  };
  const forgePr = (() => {
    if (inPlace && forge.pr === true) contradict("forge.pr", "true");
    return inPlace ? false : dflt(forge.pr, dflt<string>(forge.kind, "github") !== "none");
  })();
  const engine = (() => {
    if (inPlace && rr.engine !== undefined && rr.engine !== "none") contradict("review.remote.engine", JSON.stringify(rr.engine));
    return inPlace ? "none" : dflt<"coderabbit" | "none">(rr.engine, "none");
  })();
  const integrate = (() => {
    if (inPlace && git.integrate !== undefined && git.integrate !== "none") contradict("git.integrate", JSON.stringify(git.integrate));
    return inPlace ? "none" : dflt<"merge" | "none">(git.integrate, "merge");
  })();
  const staleDirs = (() => {
    if (inPlace && gates.staleChangeDirs === true) contradict("gates.staleChangeDirs", "true");
    return inPlace ? false : dflt(gates.staleChangeDirs, true);
  })();

  const remote = dflt(git.remote, "origin");
  const baseBranch = dflt(git.baseBranch, "main");
  const baseRef = dflt<string>(git.baseRef, inPlace ? IN_PLACE_BASE_REF_MARKER : `${remote}/${baseBranch}`);

  const levels: Record<string, LevelConfig> = Object.create(null) as Record<string, LevelConfig>;
  for (const [name, lv] of Object.entries(isObj(tests.levels) ? (tests.levels as Obj) : {})) {
    const l = lv as Obj;
    let category = l.category as LevelConfig["category"] | undefined;
    if (category === undefined) {
      if ((CATEGORIES as readonly string[]).includes(name)) category = name as LevelConfig["category"];
      else if (Object.hasOwn(CATEGORY_ALIASES, name)) category = CATEGORY_ALIASES[name];
      else {
        errors.push(
          `tests.levels.${name}.category: level '${name}' has no default category; set tests.levels.${name}.category to one of ${CATEGORIES.join("|")}`,
        );
        category = "L1";
      }
    }
    levels[name] = {
      glob: dflt<string | null>(l.glob, null),
      cmd: dflt<string | null>(l.cmd, null),
      needsHarness: dflt(l.needsHarness, false),
      category: category as LevelConfig["category"],
    };
  }

  const forgeKind = dflt<ResolvedConfig["forge"]["kind"]>(forge.kind, "github");
  const codeql = sub(gates, "codeql");
  const rubricGiven = typeof rl.rubricPath === "string";
  const ci = sub(forge, "ciTools");

  return {
    version: 1,
    git: {
      remote,
      baseBranch,
      baseRef,
      branchTemplate: dflt(git.branchTemplate, "os/{change}"),
      commitTemplate: dflt(git.commitTemplate, "feat({change}): {summary}"),
      integrate,
      conflictRecipes: dflt(git.conflictRecipes, []),
      pushInPlace: dflt(git.pushInPlace, false),
    },
    isolation: {
      mode,
      worktreeDir: dflt(iso.worktreeDir, ".worktrees"),
      worktreePrefix: dflt(iso.worktreePrefix, "os-"),
    },
    openspec: {
      changesDir: dflt(ope.changesDir, "openspec/changes"),
      archiveDir: dflt(ope.archiveDir, "openspec/changes/archive"),
      specsDir: dflt(ope.specsDir, "openspec/specs"),
    },
    tests: { framework: dflt<string | null>(tests.framework, null), levels },
    harness: {
      enabled: dflt(har.enabled, false),
      up: dflt<string | null>(har.up, null),
      down: dflt<string | null>(har.down, null),
      stateFile: dflt<string | null>(har.stateFile, null),
      portKey: dflt<string | null>(har.portKey, null),
    },
    verify: {
      test: dflt<string | null>(ver.test, null),
      build: dflt<string | null>(ver.build, null),
      failPattern: dflt(ver.failPattern, "FAIL|Error|✗|✘"),
    },
    gates: {
      enforcers: dflt(gates.enforcers, []),
      codeql: {
        enabled: dflt(codeql.enabled, false),
        cmd: dflt<string | null>(codeql.cmd, null),
        script: dflt<string | null>(codeql.script, null),
        baselineFile: dflt<string | null>(codeql.baselineFile, null),
      },
      deps: { enabled: dflt(sub(gates, "deps").enabled, true) },
      specCollateral: dflt<string | null>(gates.specCollateral, null),
      staleChangeDirs: staleDirs,
    },
    review: {
      local: {
        enabled: dflt(rl.enabled, true),
        model: dflt(rl.model, "@review"),
        agent: dflt(rl.agent, "CodeReviewer"),
        rubricPath: rubricGiven ? (rl.rubricPath as string) : findDefaultRubric(projectRoot, home),
        rubricPathSource: rubricGiven ? "config" : "default",
        timeoutMs: dflt(rl.timeoutMs, 300000),
        maxRounds: dflt<1 | 2>(rl.maxRounds, 2),
      },
      planModels: dflt(review.planModels, []),
      remote: {
        engine,
        enabled: dflt(rr.enabled, engine === "coderabbit"),
        botLogins: dflt(rr.botLogins, engine === "coderabbit" ? CODERABBIT_BOTS : []),
      },
    },
    forge: {
      kind: forgeKind,
      cli: dflt<string | null>(forge.cli, forgeKind === "github" ? "gh" : forgeKind === "gitlab" ? "glab" : null),
      pr: forgePr,
      mergeStrategy: dflt(forge.mergeStrategy, "squash"),
      deleteBranch: dflt(forge.deleteBranch, true),
      ciTools: { listRuns: dflt<string | null>(ci.listRuns, null), showFailedRun: dflt<string | null>(ci.showFailedRun, null) },
    },
    mockups: {
      enabled: dflt(mock.enabled, false),
      indexFile: dflt<string | null>(mock.indexFile, null),
      cli: dflt<string | null>(mock.cli, null),
    },
    docs: { enabled: dflt(docs.enabled, false), path: dflt<string | null>(docs.path, null) },
    dashboard: { url: dflt<string | null>(sec("dashboard").url, null) },
    interactive: { minBriefChars: dflt(sec("interactive").minBriefChars, 240) },
    defer: { legacyKeywords: dflt(sec("defer").legacyKeywords, LEGACY_KEYWORDS) },
    postShip: { faqMine: { envFlag: dflt<string | null>(sub(sec("postShip"), "faqMine").envFlag, null) } },
    tasks: { tickGuard: dflt<ResolvedConfig["tasks"]["tickGuard"]>(sec("tasks").tickGuard, "block") },
  };
}

// ---------------------------------------------------------------- hashing

/** JSON with object keys sorted recursively (arrays keep their order). */
export function canonicalJson(v: unknown): string {
  const norm = (x: unknown): unknown =>
    Array.isArray(x)
      ? x.map(norm)
      : isObj(x)
        ? Object.fromEntries(
            Object.keys(x)
              .sort()
              .map((k) => [k, norm(x[k])]),
          )
        : x;
  return JSON.stringify(norm(v));
}

const sha256 = (s: string): string => createHash("sha256").update(s).digest("hex");

/** Copy of `resolved` as hashed: portable (default rubric symbolic), no derived/checkout-specific fields. */
function hashView(resolved: Obj): Obj {
  const copy = JSON.parse(JSON.stringify(resolved)) as Obj;
  for (const k of ["configHash", "commandsHash", "projectRoot", "change", "expanded"]) delete copy[k];
  const local = (copy.review as { local?: Obj } | undefined)?.local;
  if (local) {
    if (local.rubricPathSource === "default") local.rubricPath = DEFAULT_RUBRIC_SYMBOL;
    delete local.rubricPathSource;
  }
  return copy;
}

function deleteKey(o: Obj, dotted: string): void {
  const parts = dotted.split(".");
  let cur: unknown = o;
  for (const p of parts.slice(0, -1)) cur = isObj(cur) ? cur[p] : undefined;
  if (isObj(cur)) delete cur[parts[parts.length - 1] as string];
}

/** The exact object `commandsHash` covers: the hashed view minus the non-executable allowlist. */
export function commandsHashInput(resolved: Obj): Obj {
  const view = hashView(resolved);
  for (const k of COMMANDS_HASH_ALLOWLIST) deleteKey(view, k);
  // An empty section left behind would change every hash granted before `tasks` existed.
  if (isObj(view.tasks) && Object.keys(view.tasks).length === 0) delete view.tasks;
  return view;
}

export function commandsHashOf(resolved: Obj): string {
  return sha256(canonicalJson(commandsHashInput(resolved)));
}
export function configHashOf(resolved: Obj): string {
  return sha256(canonicalJson(hashView(resolved)));
}

// ---------------------------------------------------------------- expansion

export function validateChangeName(change: string): string | null {
  return CHANGE_RE.test(change) ? null : `invalid change name ${JSON.stringify(change)}: must match ^[a-z0-9]+(-[a-z0-9]+)*$`;
}

/** Substitute `{change}` / `{baseRef}` (values must already be validated). */
export function expandString(s: string, ctx: { change?: string; baseRef?: string }): string {
  let out = s;
  if (ctx.change !== undefined) out = out.replaceAll("{change}", ctx.change);
  if (ctx.baseRef !== undefined) out = out.replaceAll("{baseRef}", ctx.baseRef);
  return out;
}

function mapStrings<T>(v: T, fn: (s: string) => string): T {
  if (typeof v === "string") return fn(v) as T;
  if (Array.isArray(v)) return v.map((x) => mapStrings(x, fn)) as T;
  if (isObj(v)) {
    const out: Obj = Object.create(null) as Obj;
    for (const [k, x] of Object.entries(v)) out[k] = mapStrings(x, fn);
    return out as T;
  }
  return v;
}

/** The recorded `startRef` of an in-place run (`<git-dir>/ship-it/<change>/entry.json`), or null. */
export function readEntryStartRef(change: string, cwd: string): string | null {
  const r = spawnSync("git", ["rev-parse", "--absolute-git-dir"], { cwd, encoding: "utf8" });
  if (r.status !== 0) return null;
  try {
    const entry = JSON.parse(fs.readFileSync(path.join(r.stdout.trim(), "ship-it", change, "entry.json"), "utf8")) as Obj;
    return typeof entry.startRef === "string" && START_REF_RE.test(entry.startRef) ? entry.startRef : null;
  } catch {
    return null;
  }
}

/** Expand every string in `config` for `change`; throws `ConfigError` on a bad change name / expanded ref. */
export function expandConfig(config: ResolvedConfig, change: string, cwd: string): ResolvedConfig {
  const bad = validateChangeName(change);
  if (bad) throw new ConfigError([`--change: ${bad}`]);
  let baseRef: string | undefined = config.git.baseRef;
  if (config.isolation.mode === "in-place") {
    baseRef = readEntryStartRef(change, cwd) ?? (baseRef === IN_PLACE_BASE_REF_MARKER ? undefined : baseRef);
  }
  const errors: string[] = [];
  const branch = expandString(config.git.branchTemplate, { change });
  const bp = refProblem(branch);
  if (bp) errors.push(`git.branchTemplate (expanded): ${bp}`);
  if (errors.length) throw new ConfigError(errors);
  return mapStrings(config, (s) => expandString(s, { change, baseRef }));
}

// ---------------------------------------------------------------- resolve

/** Nearest ancestor of `cwd` holding the config; stops at a repository root (`.git`). */
export function findProjectRoot(cwd: string): string | null {
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, CONFIG_REL))) return dir;
    if (fs.existsSync(path.join(dir, ".git")) || path.dirname(dir) === dir) return null;
  }
}

/**
 * Bounded variant of {@link findProjectRoot} for callers that take `cwd` from a requester (the
 * dashboard's trust requests): the config must sit in `cwd` itself or in the nearest enclosing git
 * checkout root. A config above a non-git folder — or in a directory between `cwd` and the checkout
 * root — is not found. See change: dashboard-grant-pipeline-trust (D2).
 */
export function findCheckoutProjectRoot(cwd: string): string | null {
  const start = path.resolve(cwd);
  if (fs.existsSync(path.join(start, CONFIG_REL))) return start;
  for (let dir = start; ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, ".git"))) return fs.existsSync(path.join(dir, CONFIG_REL)) ? dir : null;
    if (path.dirname(dir) === dir) return null;
  }
}

export interface ResolveOptions {
  cwd?: string;
  /** Look for the config only in `cwd` or its enclosing git checkout root (see `findCheckoutProjectRoot`). */
  bounded?: boolean;
  /** HOME for the user-scope eng-disciplines lookup (default `$HOME`). */
  home?: string;
  change?: string;
}

export function resolveConfig(opts: ResolveOptions = {}): Resolved {
  const cwd = opts.cwd ?? process.cwd();
  const home = opts.home ?? process.env.HOME ?? os.homedir();
  const root = opts.bounded ? findCheckoutProjectRoot(cwd) : findProjectRoot(cwd);
  if (!root) {
    throw new ConfigError([`${CONFIG_REL} not found (searched from ${cwd}) — run the setup-openspec-pipeline skill to create it`], 3);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(path.join(root, CONFIG_REL), "utf8"));
  } catch (e) {
    throw new ConfigError([`${CONFIG_REL}: cannot read or parse JSON — ${(e as Error).message}`]);
  }
  const errors: string[] = [];
  validateShape(CONFIG_SCHEMA, raw, "", errors);
  if (errors.length) throw new ConfigError(errors);
  validateValues(raw as Obj, errors);
  const resolved = applyDefaults(raw as Obj, root, home, errors);
  if (errors.length) throw new ConfigError(errors);

  const out: Resolved = {
    ...resolved,
    configHash: configHashOf(resolved as unknown as Obj),
    commandsHash: commandsHashOf(resolved as unknown as Obj),
    projectRoot: root,
  };
  if (opts.change !== undefined) {
    out.change = opts.change;
    out.expanded = expandConfig(resolved, opts.change, cwd);
  }
  return out;
}

/** `resolveConfig` bounded to the checkout of `cwd` (the trust core's entry; throws `ConfigError`). */
export function resolveConfigIn(cwd: string, opts: Omit<ResolveOptions, "cwd" | "bounded"> = {}): Resolved {
  return resolveConfig({ ...opts, cwd, bounded: true });
}

// ---------------------------------------------------------------- CLI

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** The `config` subcommand without process side effects (the CLI and the tests share it). */
export function runConfig(argv: string[], ctx: { cwd?: string; home?: string } = {}): RunResult {
  let change: string | undefined;
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a === "--json") json = true;
    else if (a === "--change") {
      change = argv[++i];
      if (change === undefined) return { code: 2, stdout: "", stderr: "openspec-pipeline config: --change needs a value\n" };
    } else return { code: 2, stdout: "", stderr: `openspec-pipeline config: unknown argument '${a}'\nusage: openspec-pipeline config --json [--change <name>]\n` };
  }
  if (!json) return { code: 2, stdout: "", stderr: "usage: openspec-pipeline config --json [--change <name>]\n" };
  try {
    const resolved = resolveConfig({ ...ctx, change });
    return { code: 0, stdout: `${JSON.stringify(resolved, null, 2)}\n`, stderr: "" };
  } catch (e) {
    if (!(e instanceof ConfigError)) throw e;
    return { code: e.exitCode, stdout: "", stderr: `${e.lines.map((l) => `openspec-pipeline config: ${l}`).join("\n")}\n` };
  }
}

export function main(argv: string[]): number {
  const r = runConfig(argv);
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  return r.code;
}
