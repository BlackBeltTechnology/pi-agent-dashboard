/**
 * skill-search-settings · the global context manager file.
 *
 * Reads and writes ONLY `~/.pi/dashboard/context_manager.json`; the path never comes from request input or a
 * setting. A write replaces only the `skills` object (every other top-level key, including the kernel's
 * `enabled`, is preserved), atomically via a pid-plus-random temp file and rename. A file that is not a JSON
 * object is never overwritten.
 *
 * See change: add-context-manager-skill-search (design D9; tasks 9.2-9.8, 9.13).
 */
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { DEFAULT_PINNED, type SkillsBody } from "../shared/skills-settings.js";

export const configPath = (): string => join(homedir(), ".pi", "dashboard", "context_manager.json");

export type FileState = { state: "missing" } | { state: "ok"; json: Record<string, unknown> } | { state: "corrupt" };

export function readFileState(file: string): FileState {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT" ? { state: "missing" } : { state: "corrupt" };
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? { state: "ok", json: parsed as Record<string, unknown> } : { state: "corrupt" };
  } catch {
    return { state: "corrupt" };
  }
}

export interface Effective {
  enabled: boolean;
  pinned: string[];
  hint: boolean;
  /** Per key: true when the file does not set it (the DEFAULT badge). */
  isDefault: { enabled: boolean; pinned: boolean; hint: boolean };
}

const isBool = (v: unknown): v is boolean => typeof v === "boolean";
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

/** Effective global values; a wrong-typed key counts as unset, like the context manager does. */
export function effectiveOf(file: FileState): Effective {
  const skills = file.state === "ok" && file.json.skills !== null && typeof file.json.skills === "object" && !Array.isArray(file.json.skills) ? (file.json.skills as Record<string, unknown>) : {};
  const enabled = isBool(skills.enabled) ? skills.enabled : undefined;
  const pinned = isStrings(skills.pinned) ? skills.pinned : undefined;
  const hint = isBool(skills.hint) ? skills.hint : undefined;
  return {
    enabled: enabled ?? false,
    pinned: pinned ?? [...DEFAULT_PINNED],
    hint: hint ?? true,
    isDefault: { enabled: enabled === undefined, pinned: pinned === undefined, hint: hint === undefined },
  };
}

export class ConflictError extends Error {
  readonly file: string;
  constructor(file: string) {
    super("conflict");
    this.file = file;
  }
}

/** Replace the `skills` object with the provided keys (an omitted key is removed, restoring its default). Throws {@link ConflictError} when the file exists but is not a JSON object. */
export function writeSkills(file: string, body: SkillsBody): void {
  const current = readFileState(file);
  if (current.state === "corrupt") throw new ConflictError(file);
  const next: Record<string, unknown> = current.state === "ok" ? { ...current.json } : {};
  next.skills = { ...body };
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`);
    renameSync(tmp, file);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}
