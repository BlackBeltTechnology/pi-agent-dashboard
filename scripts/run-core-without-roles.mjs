#!/usr/bin/env node
/**
 * Core without roles (test-plan #A11): run core seam vitest files with the roles
 * plugin NOT in the tree, so nothing can build or load it. Moves
 * `packages/roles-plugin` and its `node_modules` workspace link aside, runs vitest
 * with `PI_DASHBOARD_CORE_WITHOUT_ROLES=1` (the A11 test then proves the package is
 * absent), and restores both — always, also on SIGINT/SIGTERM. The boundary gate
 * proves the static half (no core import / literal); this run proves the runtime half:
 * literals resolve, `@x` gives the generic error.
 *
 *   node scripts/run-core-without-roles.mjs [vitest file ...]
 *
 * Exit: vitest's exit code. See change: extract-roles-from-core (task 8.2 / 8.7).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HIDE = ["packages/roles-plugin", "node_modules/@blackbelt-technology/pi-dashboard-roles-plugin"];

/** Core seam files that must pass without the plugin (none imports it; integration-keep tests are excluded). */
export const CORE_FILES = [
  "packages/extension/src/__tests__/model-resolve-core-without-roles.test.ts",
  "packages/extension/src/__tests__/model-resolve.golden.test.ts",
  "packages/extension/src/__tests__/model-resolve-no-provider.test.ts",
  "packages/extension/src/__tests__/model-resolve.test.ts",
  "packages/shared/src/__tests__/model-alias-resolve.test.ts",
  "packages/shared/src/__tests__/model-ref.test.ts",
  "packages/dashboard-plugin-runtime/src/__tests__/alias-provider-seam.test.ts",
  "packages/server/src/__tests__/spawn-alias-seam.test.ts",
];

function main(argv) {
  const files = argv.length ? argv : CORE_FILES;
  const stash = fs.mkdtempSync(path.join(os.tmpdir(), "core-without-roles-"));
  const moved = [];
  const restore = () => {
    for (const { from, to } of moved.splice(0).reverse()) fs.renameSync(to, from);
    fs.rmSync(stash, { recursive: true, force: true });
  };
  const onSignal = (sig) => {
    restore();
    process.exit(sig === "SIGINT" ? 130 : 143);
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  try {
    for (const [i, rel] of HIDE.entries()) {
      const from = path.join(ROOT, rel);
      // lstat: the node_modules entry is a symlink; a dangling one still counts.
      if (!fs.lstatSync(from, { throwIfNoEntry: false })) continue;
      const to = path.join(stash, String(i));
      fs.renameSync(from, to);
      moved.push({ from, to });
      console.log(`[core-without-roles] hid ${rel}`);
    }
    if (!moved.some((m) => m.from.endsWith(path.join("packages", "roles-plugin")))) {
      console.error("[core-without-roles] packages/roles-plugin not found — nothing to hide");
      return 2;
    }
    // Same isolation as `npm run test:parallel`: an ephemeral HOME (the vitest
    // global setup refuses the real one) and a throwaway localStorage file.
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "pi-test-cwr-"));
    const lsFile = path.join(stash, "localstorage");
    const res = spawnSync("npx", ["vitest", "run", ...files], {
      cwd: ROOT,
      stdio: "inherit",
      env: {
        ...process.env,
        HOME: home,
        NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --no-experimental-webstorage --localstorage-file=${lsFile}`.trim(),
        PI_DASHBOARD_CORE_WITHOUT_ROLES: "1",
      },
    });
    fs.rmSync(home, { recursive: true, force: true });
    return res.status ?? 1;
  } finally {
    restore();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
