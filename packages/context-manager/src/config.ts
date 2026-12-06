// Layered `enabled` flag of the context manager kernel.
// Precedence: env PI_CONTEXT_MANAGER (`1` on, `0` off, anything else ignored) →
// `<cwd>/.pi/dashboard/context_manager.json` → `~/.pi/dashboard/context_manager.json` → off.
// Problems (an ignored env value, a malformed layer) warn once per process.
// See change: context-manager-kernel (task 3.6).
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const FLAG_ENV = "PI_CONTEXT_MANAGER";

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
