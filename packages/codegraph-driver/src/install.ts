/**
 * `npm install -g @colbymchenry/codegraph@<pin>` fallback (ladder rung 3).
 *
 * Distinguishes the real failure modes and NEVER reports success on a binary the ladder
 * cannot then resolve. Inside a packaged Electron app it targets a writable user-scoped
 * prefix and never writes into the signed bundle.
 *
 * See change: add-codegraph-code-plane (task 2.8).
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { CODEGRAPH_NPM_PACKAGE, CODEGRAPH_PIN, isPackagedElectron, resolveBinary, userInstallPrefix } from "./resolve-binary.js";
import { run } from "./spawn.js";
import type { ResolvedBinary } from "./types.js";

const INSTALL_TIMEOUT_MS = 10 * 60_000;

export type InstallFailure = "npm-absent" | "prefix-not-writable" | "binary-not-found-after-install" | "install-failed";

export type InstallResult =
  | { ok: true; binary: ResolvedBinary }
  | { ok: false; reason: InstallFailure; detail: string };

export interface InstallOptions {
  pin?: string;
  /** Override the npm invocation (tests). Default: `npm` on PATH; on Windows `npm-cli.js` beside node. */
  npm?: { command: string; prefixArgs: string[] };
  /** Force a prefix (default: the user-scoped prefix when packaged, else npm's global prefix). */
  prefix?: string;
  /** Test seam: treat the process as packaged Electron. */
  packaged?: boolean;
  env?: NodeJS.ProcessEnv;
  /** Test seam: the npm global prefix handed to the re-probe. */
  npmPrefix?: () => Promise<string | undefined>;
}

function defaultNpm(): { command: string; prefixArgs: string[] } {
  if (process.platform !== "win32") return { command: "npm", prefixArgs: [] }; // platform-branch-ok: standalone package (no shared dependency edge); Windows cannot spawn npm.cmd without a shell, so run npm-cli.js with node
  const cli = path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
  return existsSync(cli) ? { command: process.execPath, prefixArgs: [cli] } : { command: "npm.cmd", prefixArgs: [] };
}

export async function installViaNpm(options: InstallOptions = {}): Promise<InstallResult> {
  const pin = options.pin ?? CODEGRAPH_PIN;
  const packaged = options.packaged ?? isPackagedElectron();
  const prefix = options.prefix ?? (packaged ? userInstallPrefix() : undefined);
  const npm = options.npm ?? defaultNpm();
  const args = ["install", "-g", ...(prefix ? ["--prefix", prefix] : []), `${CODEGRAPH_NPM_PACKAGE}@${pin}`];
  const out = await run(npm, args, { idle: { timeoutMs: INSTALL_TIMEOUT_MS }, env: options.env });
  if (out.kind === "spawn-error") return { ok: false, reason: "npm-absent", detail: out.message };
  if (out.kind !== "done") return { ok: false, reason: "install-failed", detail: `npm install ${out.kind}` };
  if (out.exitCode !== 0) {
    const text = `${out.stderr}\n${out.stdout}`;
    const reason: InstallFailure = /EACCES|EPERM|permission denied/i.test(text) ? "prefix-not-writable" : "install-failed";
    return { ok: false, reason, detail: text.trim().slice(-500) };
  }
  const probe = await resolveBinary({
    env: options.env,
    extraPrefixes: prefix ? [prefix] : [userInstallPrefix()],
    npmPrefix: options.npmPrefix,
  });
  if (probe.kind !== "ok") {
    return { ok: false, reason: "binary-not-found-after-install", detail: "npm reported success but the ladder cannot resolve a codegraph binary" };
  }
  return { ok: true, binary: probe.binary };
}
