/** `bin/tix.mjs` in a process of its own, against the build. */
import { spawn } from "node:child_process"; // ban:child_process-ok (test fixture: the command as users start it)
import { fileURLToPath } from "node:url";
import { childEnvironment } from "../../tix-api/src/api/exec.js";

export const BIN = fileURLToPath(new URL("../bin/tix.mjs", import.meta.url));

export interface Finished {
  code: number | null;
  stdout: string;
  stderr: string;
  ms: number;
}

/** `env` replaces what the caller's environment says about `tix`; `undefined` removes a variable. */
export function start(line: readonly string[], { cwd, env = {}, bin = BIN }: { cwd: string; env?: Record<string, string | undefined>; bin?: string }): Promise<Finished> {
  const inherited = Object.fromEntries(Object.entries(childEnvironment(process.env)).filter(([name]) => !/^(?:TIX_|CI$|PI_SESSION_ID$|npm_)/.test(name)));
  return new Promise((resolve, reject) => {
    const begun = performance.now();
    const child = spawn(process.execPath, [bin, ...line], { cwd, env: { ...inherited, NODE_OPTIONS: "", TIX_NO_UPDATE_CHECK: "1", ...env }, stdio: ["ignore", "pipe", "pipe"] });
    let [stdout, stderr] = ["", ""];
    child.stdout.setEncoding("utf8").on("data", (d) => (stdout += d));
    child.stderr.setEncoding("utf8").on("data", (d) => (stderr += d));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr, ms: performance.now() - begun }));
  });
}
