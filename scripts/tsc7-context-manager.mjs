#!/usr/bin/env node
/**
 * Type-check `packages/context-manager` (kernel + forked blackhole sources, tests included) against pi's
 * REAL types. The root program cannot: `packages/extension/src/pi-env.d.ts` shadows
 * `@earendil-works/pi-coding-agent` / `@earendil-works/pi-ai` with a minimal ambient copy, so the root
 * `tsconfig.json` excludes this package (`packages/context-manager/tsconfig.check.json` is the check config).
 * Files the package pulls in from other packages (e.g. kb-extension) are checked by the root run under the
 * ambient types; their diagnostics under the real types are not this package's, so only diagnostics located
 * under `packages/context-manager/` fail this check.
 * Fails closed: the filter must never hide a compiler that did not do its job. Diagnostics go to stdout and
 * everything abnormal (missing alias, panic, killed compiler) to stderr, so any stderr output fails, and so
 * does a diagnostic without a file location or an error exit without any diagnostic.
 * See change: context-manager-blackhole-fork, upgrade-typescript-7.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const r = spawnSync(
  process.execPath,
  [path.join(root, "scripts/tsc7.mjs"), "--noEmit", "--pretty", "false", "-p", "packages/context-manager/tsconfig.check.json"],
  { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
);
const stdout = r.stdout ?? "";
const stderr = r.stderr ?? "";
const lines = stdout.split("\n");
const located = lines.filter((line) => /^\S.*\(\d+,\d+\): error TS/.test(line));
const ranCleanly =
  !r.error &&
  !r.signal &&
  stderr.trim() === "" &&
  !lines.some((line) => /^error TS/.test(line)) &&
  (r.status === 0 || located.length > 0);
if (!ranCleanly) {
  console.error(`${stdout}${stderr}`.trimEnd());
  const cause = r.error?.message ?? r.signal ?? `exit ${r.status}`;
  console.error(`tsc7-context-manager: the type-check did not complete cleanly (${cause})`);
  process.exit(1);
}
const own = located.filter((line) => line.startsWith("packages/context-manager/"));
if (own.length > 0) {
  console.error(own.join("\n"));
  console.error(`tsc7-context-manager: ${own.length} error(s) in packages/context-manager`);
  process.exit(1);
}
console.log("tsc7-context-manager: ok");
