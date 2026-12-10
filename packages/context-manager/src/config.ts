// Layered `enabled` flag of the context manager kernel.
// Precedence: env PI_CONTEXT_MANAGER (`1` on, `0` off, anything else ignored) →
// `<cwd>/.pi/dashboard/context_manager.json` → `~/.pi/dashboard/context_manager.json` → off.
// Problems (an ignored env value, a malformed layer) warn once per process.
// `resolveFloor` reads `retrieval.floor.<scope>` from the same two layers (project first; default `{value: 0}`).
// See change: context-manager-kernel (tasks 3.6, 10.4).
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type Floor, NO_FLOOR, parseFloor } from "./floor.js";

const FLAG_ENV = "PI_CONTEXT_MANAGER";

const warned = new Set<string>();

/** `console.warn` at most once per distinct message per process. */
function warnOnce(message: string): void {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(`[context-manager] ${message}`);
}

/** Forget what was warned about (tests only). */
export function resetConfigWarnings(): void {
  warned.clear();
}

const configPath = (dir: string): string => join(dir, ".pi", "dashboard", "context_manager.json");

/** A layer's `enabled`: undefined when the file is absent, malformed (warned) or does not set a boolean. */
function readLayer(file: string): boolean | undefined {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    const enabled = (parsed as { enabled?: unknown } | null)?.enabled;
    return typeof enabled === "boolean" ? enabled : undefined;
  } catch {
    warnOnce(`ignoring malformed config ${file}`);
    return undefined;
  }
}

/** A layer's parsed JSON object: undefined when the file is absent or malformed (warned). */
function readLayerJson(file: string): Record<string, unknown> | undefined {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed !== null && typeof parsed === "object" ? (parsed as Record<string, unknown>) : undefined;
  } catch {
    warnOnce(`ignoring malformed config ${file}`);
    return undefined;
  }
}

/** The scope's floor for `cwd`: the first layer (project, then global) with a well-formed `retrieval.floor.<scope>`; a malformed entry is warned and skipped; default `{ value: 0 }` (never abstain). */
export function resolveFloor(cwd: string, scope: string): Floor {
  for (const dir of [cwd, homedir()]) {
    const file = configPath(dir);
    const entry = (readLayerJson(file)?.retrieval as { floor?: Record<string, unknown> } | undefined)?.floor?.[scope];
    if (entry === undefined) continue;
    const floor = parseFloor(entry);
    if (floor) return floor;
    warnOnce(`ignoring malformed retrieval.floor.${scope} in ${file}`);
  }
  return NO_FLOOR;
}

/** Resolve the flag for `cwd`. Reads the environment and both files each call (so every malformed layer is reported); flag edits apply at the next call. */
export function resolveEnabled(cwd: string): boolean {
  const env = process.env[FLAG_ENV];
  if (env !== undefined && env !== "1" && env !== "0") warnOnce(`ignoring ${FLAG_ENV}=${JSON.stringify(env)} (expected 1 or 0)`);
  const project = readLayer(configPath(cwd));
  const global = readLayer(configPath(homedir()));
  if (env === "1") return true;
  if (env === "0") return false;
  return project ?? global ?? false;
}

const SKILLS_ENV = "PI_CONTEXT_MANAGER_SKILLS";

/** Built-in pinned skills (design D7); skills absent from a project are skipped at render time. */
export const DEFAULT_PINNED: readonly string[] = ["plan-proposal", "ship-it", "ship-change", "doubt-driven-review", "scenario-design", "review-code", "systematic-debugging", "pi-dashboard", "browser"];

export type SkillsSource = "env" | "project" | "global" | "default";

export interface SkillsConfig {
  enabled: boolean;
  pinned: readonly string[];
  hint: boolean;
  sources: { enabled: SkillsSource; pinned: SkillsSource; hint: SkillsSource };
}

const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

/** One layer's valid `skills.<key>`: undefined when absent; a wrong type is treated as absent and warned once (names file and key). */
function skillsKey<T>(layer: Record<string, unknown> | undefined, file: string, key: string, valid: (v: unknown) => v is T): T | undefined {
  const skills = layer?.skills;
  if (skills === undefined) return undefined;
  if (skills === null || typeof skills !== "object" || Array.isArray(skills)) {
    warnOnce(`ignoring skills in ${file} (expected an object)`);
    return undefined;
  }
  const value = (skills as Record<string, unknown>)[key];
  if (value === undefined) return undefined;
  if (valid(value)) return value;
  warnOnce(`ignoring skills.${key}=${JSON.stringify(value)} in ${file} (wrong type)`);
  return undefined;
}

const isBool = (v: unknown): v is boolean => typeof v === "boolean";

/** Resolve the skill-search settings for `cwd`, per key: env (`enabled` only) → project → global → default. Wrong types are absent (warned once); invalid-JSON layers are absent. Read each call; edits apply at the next call. */
export function resolveSkills(cwd: string): SkillsConfig {
  const files = [
    ["project", configPath(cwd)],
    ["global", configPath(homedir())],
  ] as const;
  const layers = files.map(([source, file]) => ({ source, file, json: readLayerJson(file) }));
  const pick = <T>(key: string, valid: (v: unknown) => v is T, fallback: T): { value: T; source: SkillsSource } => {
    for (const l of layers) {
      const value = skillsKey(l.json, l.file, key, valid);
      if (value !== undefined) return { value, source: l.source };
    }
    return { value: fallback, source: "default" };
  };
  const enabled = pick("enabled", isBool, false);
  const pinned = pick("pinned", isStringArray, [...DEFAULT_PINNED]);
  const hint = pick("hint", isBool, true);
  const env = process.env[SKILLS_ENV];
  const envOn = env === "1" || env === "true";
  const envOff = env === "0" || env === "false";
  if (env !== undefined && !envOn && !envOff) warnOnce(`ignoring ${SKILLS_ENV}=${JSON.stringify(env)} (expected 1/true or 0/false)`);
  return {
    enabled: envOn || envOff ? envOn : enabled.value,
    pinned: pinned.value,
    hint: hint.value,
    sources: { enabled: envOn || envOff ? "env" : enabled.source, pinned: pinned.source, hint: hint.source },
  };
}
