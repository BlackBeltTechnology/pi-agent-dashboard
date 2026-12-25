/**
 * Split packed workspace tarballs for scripts/test-standalone-npm-install.sh.
 *
 * - `closure`:  the root package's dependency closure (what `npm i -g` pulls).
 * - `optional`: every other non-private package. `siblings` are the tarballs of
 *   its own workspace dependencies outside the closure. The release publishes
 *   them in the same run, so the registry does not have this version yet: the
 *   smoke must install them from the packed tarballs, not from npm.
 *
 * CLI: node split-publish-tarballs.mjs <tgz...>
 * Prints `closure\t<file>` or `optional\t<file>[\t<sibling>...]` lines.
 */
import { execFileSync } from "node:child_process";

const ROOT = "@blackbelt-technology/pi-agent-dashboard";

/** Names reachable from `start` over npm's install edges, limited to packed packages. */
function reach(start, packed) {
  const seen = new Set();
  const queue = [start];
  while (queue.length) {
    const name = queue.pop();
    if (seen.has(name) || !packed.has(name)) continue;
    seen.add(name);
    const { manifest } = packed.get(name);
    for (const key of ["dependencies", "optionalDependencies"]) queue.push(...Object.keys(manifest[key] ?? {}));
  }
  return seen;
}

/** @param {{ file: string, manifest: Record<string, any> }[]} tarballs */
export function splitTarballs(tarballs) {
  const packed = new Map(tarballs.map((t) => [t.manifest.name, t]));
  const closure = reach(ROOT, packed);
  const fileOf = (name) => packed.get(name).file;
  const optional = [...packed.keys()]
    .filter((name) => !closure.has(name) && packed.get(name).manifest.private !== true)
    .sort()
    .map((name) => ({
      file: fileOf(name),
      // A private sibling is never published, so leave it to fail on the registry.
      siblings: [...reach(name, packed)]
        .filter((n) => n !== name && !closure.has(n) && packed.get(n).manifest.private !== true)
        .sort()
        .map(fileOf),
    }));
  return { closure: [...closure].sort().map(fileOf), optional };
}

if (import.meta.main) {
  const tarballs = process.argv.slice(2).map((file) => ({
    file,
    manifest: JSON.parse(execFileSync("tar", ["-xzOf", file, "package/package.json"], { encoding: "utf8" })),
  }));
  const { closure, optional } = splitTarballs(tarballs);
  for (const file of closure) console.log(`closure\t${file}`);
  for (const { file, siblings } of optional) console.log(["optional", file, ...siblings].join("\t"));
}
