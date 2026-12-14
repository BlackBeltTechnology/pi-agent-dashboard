/**
 * `<root>/codegraph.json` — read, validate and merge-write (the repo-committed CodeGraph project config).
 *
 * - The wizard edits only `exclude` / `include` / `deprioritize`. Every other key of an existing
 *   file (`extensions`, `webRoot`, `includeIgnored`, any future key) is carried over verbatim.
 * - Only keys a save CHANGES are validated; an untouched key passes through unvalidated, so a
 *   hand-edited file CodeGraph tolerates never blocks a save.
 * - Writes stay inside the project (`within`), refuse a symlinked file, never overwrite without
 *   `overwrite: true` (`exists`, HTTP 409) and replace the file atomically (temp file + rename;
 *   a first write uses `link` so a racing creator is never clobbered).
 * - No `child_process`, no pi imports, no dependency on `packages/extension`.
 *
 * See change: codegraph-project-config-wizard (tasks 1.1, 1.2).
 */
import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { link, lstat, open, realpath, rename, stat, unlink } from "node:fs/promises";
import path from "node:path";

export const CODEGRAPH_CONFIG_FILENAME = "codegraph.json";
const MAX_CONFIG_BYTES = 1024 * 1024;
/** Per-list and per-entry bounds on what a save may write. */
export const MAX_PATTERNS_PER_LIST = 1000;
export const MAX_PATTERN_LENGTH = 500;

export const CONFIG_LIST_KEYS = ["exclude", "include", "deprioritize"] as const;
export type ConfigListKey = (typeof CONFIG_LIST_KEYS)[number];
/** What a save may change. An absent key is left untouched. */
export type ConfigEdit = Partial<Record<ConfigListKey, string[]>>;

export interface ConfigIssue {
  field: string;
  message: string;
}
export type ValidateResult = { ok: true; value: ConfigEdit } | { ok: false; issues: ConfigIssue[] };

const isListKey = (k: string): k is ConfigListKey => (CONFIG_LIST_KEYS as readonly string[]).includes(k);
const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function entryProblem(entry: unknown): string | undefined {
  if (typeof entry !== "string") return "must be a string";
  if (entry.trim() === "") return "must not be empty";
  if (entry.length > MAX_PATTERN_LENGTH) return `must be at most ${MAX_PATTERN_LENGTH} characters`;
  if (entry.includes("\0")) return "must not contain a NUL character";
  return undefined;
}

/** The first problem with one list value, or undefined when it is a valid list. */
function listProblem(list: unknown): string | undefined {
  if (!Array.isArray(list)) return "must be an array of strings";
  if (list.length > MAX_PATTERNS_PER_LIST) return `has more than ${MAX_PATTERNS_PER_LIST} entries`;
  for (let i = 0; i < list.length; i++) {
    const problem = entryProblem(list[i]);
    if (problem) return `entry ${i} ${problem}`;
  }
  return undefined;
}

/** Strict validation of an edit: arrays of non-empty strings, bounded, known keys only. */
export function validateConfigEdit(edit: unknown): ValidateResult {
  if (!isPlainObject(edit)) return { ok: false, issues: [{ field: "(root)", message: "must be an object" }] };
  const issues: ConfigIssue[] = [];
  const value: ConfigEdit = {};
  for (const [key, list] of Object.entries(edit)) {
    const problem = isListKey(key) ? listProblem(list) : "is not an editable field (expected exclude, include or deprioritize)";
    if (problem) issues.push({ field: key, message: problem });
    else if (isListKey(key)) value[key] = list as string[];
  }
  return issues.length ? { ok: false, issues } : { ok: true, value };
}

export type ReadConfigResult =
  | { kind: "missing" }
  | { kind: "ok"; raw: Record<string, unknown>; lists: Record<ConfigListKey, string[]> }
  | { kind: "refused"; reason: "symlink" | "not-file" | "too-large" }
  | { kind: "invalid-json"; message: string }
  | { kind: "error"; message: string };

const errCode = (e: unknown): string | undefined => (e as NodeJS.ErrnoException | undefined)?.code;
const errMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

type FileRead = { kind: "text"; text: string } | Exclude<ReadConfigResult, { kind: "ok" | "invalid-json" }>;

/** Open without following a symlink and read at most 1 MiB. */
async function readCapped(file: string): Promise<FileRead> {
  try {
    const fh = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const st = await fh.stat();
      if (!st.isFile()) return { kind: "refused", reason: "not-file" };
      if (st.size > MAX_CONFIG_BYTES) return { kind: "refused", reason: "too-large" };
      return { kind: "text", text: await fh.readFile("utf8") };
    } finally {
      await fh.close();
    }
  } catch (e) {
    if (errCode(e) === "ELOOP") return { kind: "refused", reason: "symlink" };
    return errCode(e) === "ENOENT" ? { kind: "missing" } : { kind: "error", message: errMessage(e) };
  }
}

function listsOf(raw: Record<string, unknown>): Record<ConfigListKey, string[]> {
  const lists = { exclude: [], include: [], deprioritize: [] } as Record<ConfigListKey, string[]>;
  for (const k of CONFIG_LIST_KEYS) {
    const v = raw[k];
    if (Array.isArray(v)) lists[k] = v.filter((x): x is string => typeof x === "string");
  }
  return lists;
}

/** Read `<root>/codegraph.json`. Refuses a symlink (also if swapped in mid-read), a non-file and a file over 1 MiB. */
export async function readConfig(root: string): Promise<ReadConfigResult> {
  const file = path.join(root, CODEGRAPH_CONFIG_FILENAME);
  try {
    const l = await lstat(file);
    if (l.isSymbolicLink()) return { kind: "refused", reason: "symlink" };
    if (!l.isFile()) return { kind: "refused", reason: "not-file" };
  } catch (e) {
    return errCode(e) === "ENOENT" ? { kind: "missing" } : { kind: "error", message: errMessage(e) };
  }
  const read = await readCapped(file);
  if (read.kind !== "text") return read;
  let raw: unknown;
  try {
    raw = JSON.parse(read.text);
  } catch (e) {
    return { kind: "invalid-json", message: errMessage(e) };
  }
  if (!isPlainObject(raw)) return { kind: "invalid-json", message: "codegraph.json must contain a JSON object" };
  return { kind: "ok", raw, lists: listsOf(raw) };
}

export interface WriteConfigOptions {
  /** Replace an existing file. Without it an existing file answers `exists` (409). */
  overwrite?: boolean;
  /** The project directory the target root must stay inside (compared after symlink resolution). Defaults to `root`. */
  within?: string;
}

export type WriteConfigResult =
  | { ok: true; path: string; created: boolean; config: Record<string, unknown> }
  | { ok: false; code: "invalid"; issues: ConfigIssue[] }
  | { ok: false; code: "exists"; status: 409; message: string }
  | { ok: false; code: "path-escape" | "bad-root" | "symlink" | "refused" | "invalid-json" | "io"; message: string };

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

async function resolveRoot(root: string, within: string | undefined): Promise<{ ok: true; real: string } | { ok: false; code: "path-escape" | "bad-root"; message: string }> {
  let real: string;
  let realWithin: string;
  try {
    real = await realpath(root);
    if (!(await stat(real)).isDirectory()) return { ok: false, code: "bad-root", message: "root is not a directory" };
    realWithin = within === undefined ? real : await realpath(within);
  } catch {
    return { ok: false, code: "bad-root", message: "root does not exist" };
  }
  if (real !== realWithin && !real.startsWith(realWithin.endsWith(path.sep) ? realWithin : realWithin + path.sep)) {
    return { ok: false, code: "path-escape", message: "root resolves outside the project directory" };
  }
  return { ok: true, real };
}

type WriteFailure = Extract<WriteConfigResult, { ok: false }>;

/** Map what is on disk to a refusal, or undefined when the save may proceed (missing, or ok + overwrite). */
function refuseExisting(existing: ReadConfigResult, overwrite: boolean | undefined): WriteFailure | undefined {
  if (existing.kind === "refused" && existing.reason === "symlink") return { ok: false, code: "symlink", message: "codegraph.json is a symlink; refusing to read or replace it" };
  if (existing.kind !== "missing" && !overwrite) return { ok: false, code: "exists", status: 409, message: "codegraph.json already exists; pass overwrite to replace it" };
  if (existing.kind === "refused") return { ok: false, code: "refused", message: `codegraph.json cannot be used (${existing.reason})` };
  if (existing.kind === "invalid-json") return { ok: false, code: "invalid-json", message: `existing codegraph.json is not a valid config (${existing.message}); fix or remove it first` };
  if (existing.kind === "error") return { ok: false, code: "io", message: existing.message };
  return undefined;
}

/** The part of `edit` this save changes (unknown keys included, so validation names them). */
function changedPart(edit: unknown, base: Record<string, unknown>): unknown {
  if (!isPlainObject(edit)) return edit;
  const changed: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(edit)) if (!isListKey(k) || !(k in base) || !sameJson(base[k], v)) changed[k] = v;
  return changed;
}

/** Temp file + `link` (first write, never clobbers a racing creator) or `rename` (replace). */
async function commitAtomically(dir: string, target: string, body: string, replacing: boolean): Promise<{ ok: true; created: boolean } | WriteFailure> {
  const tmpFile = path.join(dir, `.${CODEGRAPH_CONFIG_FILENAME}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`);
  try {
    const mode = replacing ? (await stat(target)).mode & 0o777 : 0o644;
    const fh = await open(tmpFile, "wx", mode);
    try {
      await fh.writeFile(body, "utf8");
      await fh.chmod(mode);
      await fh.sync();
    } finally {
      await fh.close();
    }
    if (replacing) {
      await rename(tmpFile, target);
      return { ok: true, created: false };
    }
    await link(tmpFile, target);
    return { ok: true, created: true };
  } catch (e) {
    if (!replacing && errCode(e) === "EEXIST") return { ok: false, code: "exists", status: 409, message: "codegraph.json already exists; pass overwrite to replace it" };
    return { ok: false, code: "io", message: errMessage(e) };
  } finally {
    await unlink(tmpFile).catch(() => undefined);
  }
}

/**
 * Merge `edit` into `<root>/codegraph.json` and write it. Keys absent from `edit`, and keys whose value
 * is unchanged, are carried over verbatim without validation.
 */
export async function writeConfig(root: string, edit: ConfigEdit, opts: WriteConfigOptions = {}): Promise<WriteConfigResult> {
  const resolved = await resolveRoot(root, opts.within);
  if (!resolved.ok) return resolved;
  const target = path.join(resolved.real, CODEGRAPH_CONFIG_FILENAME);

  const existing = await readConfig(resolved.real);
  const refusal = refuseExisting(existing, opts.overwrite);
  if (refusal) return refusal;
  const base = existing.kind === "ok" ? existing.raw : {};

  // Validate only what this save changes (plus anything not editable at all).
  const checked = validateConfigEdit(changedPart(edit, base));
  if (!checked.ok) return { ok: false, code: "invalid", issues: checked.issues };

  const merged: Record<string, unknown> = { ...base, ...checked.value };
  const done = await commitAtomically(resolved.real, target, `${JSON.stringify(merged, null, 2)}\n`, existing.kind === "ok");
  return done.ok ? { ok: true, path: target, created: done.created, config: merged } : done;
}
