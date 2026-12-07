/**
 * Env → gate-args mapping for the plugin-boundary real-tree wrapper
 * (`scripts/__tests__/plugin-boundary-real-tree.test.mjs`). CI sets the env; the
 * wrapper passes the args to `scripts/check-plugin-boundary.mjs`.
 *
 *   PLUGIN_BOUNDARY_STRICT=1      → `--strict` (push to develop, nightly)
 *   PLUGIN_BOUNDARY_BASE=<ref>    → `--debt-base <tmp>` holding `<ref>:scripts/plugin-boundary-allowlist.json`
 *                                   (pull requests). A failed read THROWS — fail closed, never skip.
 *
 * See change: enforce-plugin-boundary-in-ci (design D1, D3).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const ALLOWLIST_REL = "scripts/plugin-boundary-allowlist.json";

/** `git show <spec>` in `cwd` → file content (throws on any git failure). */
export function gitShow(spec, cwd = process.cwd()) {
  return execFileSync("git", ["show", spec], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
}

/**
 * @param {Record<string, string | undefined>} env
 * @param {(spec: string) => string} show  reads `<ref>:<path>` (injected for tests)
 * @returns {string[]} extra gate arguments
 */
export function gateArgsFromEnv(env, show = gitShow) {
  const args = [];
  if (env.PLUGIN_BOUNDARY_STRICT === "1") args.push("--strict");
  const ref = env.PLUGIN_BOUNDARY_BASE;
  if (ref) {
    let body;
    try {
      body = show(`${ref}:${ALLOWLIST_REL}`);
    } catch (e) {
      throw new Error(`PLUGIN_BOUNDARY_BASE=${ref}: cannot read ${ALLOWLIST_REL} at ${ref} (${String(e?.message ?? e).split("\n")[0]})`);
    }
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "plugin-boundary-base-")), "allowlist.json");
    fs.writeFileSync(file, body);
    args.push("--debt-base", file);
  }
  return args;
}
