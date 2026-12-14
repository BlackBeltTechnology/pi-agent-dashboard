/**
 * Test helper: locate the INSTALLED CodeGraph CLI (the driver's own resolve ladder) and read facts from it.
 * Tests that need it use `it.skipIf(!real, REAL_SKIP_REASON)`; they never fail just because it is absent.
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { type ResolvedBinary, resolveBinary } from "../index.js";

export const REAL_SKIP_REASON = "installed codegraph CLI not resolvable via resolveBinary (skipped, not failed)";

export async function findRealCodegraph(): Promise<ResolvedBinary | undefined> {
  if (process.platform === "win32") return undefined;
  const out = await resolveBinary();
  return out.kind === "ok" ? out.binary : undefined;
}

/** The bundled `dist/extraction/index.js` of the installed package, when the layout is the npm one. */
function extractionIndexOf(binary: ResolvedBinary): string | undefined {
  let real: string;
  try {
    real = realpathSync(binary.prefixArgs[0] ?? binary.command);
  } catch {
    return undefined;
  }
  const pkgDir = path.dirname(real);
  const direct = path.join(pkgDir, "dist", "extraction", "index.js");
  if (existsSync(direct)) return direct;
  const scope = path.join(pkgDir, "node_modules", "@colbymchenry");
  try {
    for (const name of readdirSync(scope)) {
      const p = path.join(scope, name, "lib", "dist", "extraction", "index.js");
      if (existsSync(p)) return p;
    }
  } catch {
    /* not the npm layout */
  }
  return undefined;
}

/** The installed CodeGraph's `DEFAULT_IGNORE_DIRS`, parsed from its bundled source; undefined when not locatable. */
export function installedSkipDirs(binary: ResolvedBinary): string[] | undefined {
  const file = extractionIndexOf(binary);
  if (!file) return undefined;
  const m = /const DEFAULT_IGNORE_DIRS = new Set\(\[([\s\S]*?)\]\);/.exec(readFileSync(file, "utf8"));
  if (!m) return undefined;
  const dirs = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  return dirs.length ? dirs : undefined;
}
