/**
 * Install directory + version of the pi the server uses, taken from the tool
 * registry's `pi-coding-agent` module resolution (honours the selected import
 * pi / override) instead of a bare-name resolve.
 *
 * See change: package-registered-provider-loading (design D3).
 */
import fs from "node:fs";
import path from "node:path";
import { getDefaultRegistry, type ToolRegistry } from "@blackbelt-technology/pi-dashboard-shared/tool-registry/index.js";

/** Package dir (`<pkg>/` for `<pkg>/dist/index.js`) of the resolved pi module, or `null`. */
export function resolvePiPackageDir(registry: ToolRegistry = getDefaultRegistry()): string | null {
  try {
    const res = registry.resolve("pi-coding-agent");
    if (!res.ok || !res.path) return null;
    const dir = path.dirname(path.dirname(fs.realpathSync(res.path)));
    return fs.existsSync(path.join(dir, "package.json")) ? dir : null;
  } catch {
    return null;
  }
}

/** `version` from the resolved pi package's `package.json`, or `undefined`. */
export function readPiPackageVersion(registry: ToolRegistry = getDefaultRegistry()): string | undefined {
  const dir = resolvePiPackageDir(registry);
  if (!dir) return undefined;
  try {
    const v = (JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")) as { version?: unknown }).version;
    return typeof v === "string" && v ? v : undefined;
  } catch {
    return undefined;
  }
}
