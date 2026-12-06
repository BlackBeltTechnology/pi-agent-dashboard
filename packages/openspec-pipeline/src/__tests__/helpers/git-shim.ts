/**
 * A `git` wrapper placed first on `PATH` for tests: logs every invocation's argv
 * (JSON lines) and can fail named subcommands. Lets a test assert that the code
 * under test made zero (or only specific) git calls, and inject git failures
 * (e.g. `fetch`, `push`) without a network.
 *
 * Usage:
 *   const shim = makeGitShim({ fail: ["fetch"] });
 *   run(cmd, { env: shim.env() });
 *   expect(shim.calls()).toEqual([]);
 *   shim.dispose();
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface GitShim {
  /** Directory holding the wrapper; prepend to `PATH`. */
  binDir: string;
  /** `base` (default `process.env`) with `PATH` prefixed by the shim directory. */
  env(base?: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
  /** Every recorded invocation, argv without the leading `git`. */
  calls(): string[][];
  /** Subcommands of the recorded invocations (`-C <p>` / `-c k=v` skipped). */
  subcommands(): string[];
  dispose(): void;
}

export interface GitShimOptions {
  /** Subcommands to fail with exit 1 and a `git-shim:` stderr line (not executed). */
  fail?: string[];
}

/** First non-option word of a git argv, skipping `-C <path>` and `-c <k=v>`. */
export function gitSubcommand(argv: string[]): string | undefined {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a === "-C" || a === "-c") {
      i++;
      continue;
    }
    if (!a.startsWith("-")) return a;
  }
  return undefined;
}

function realGit(): string {
  return execFileSync("which", ["git"], { encoding: "utf8" }).trim();
}

export function makeGitShim(opts: GitShimOptions = {}): GitShim {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "git-shim-"));
  const log = path.join(dir, "calls.jsonl");
  const script = `#!${process.execPath}
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");
const argv = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(argv) + "\\n");
const FAIL = ${JSON.stringify(opts.fail ?? [])};
let sub;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "-C" || argv[i] === "-c") { i++; continue; }
  if (!argv[i].startsWith("-")) { sub = argv[i]; break; }
}
if (sub && FAIL.includes(sub)) {
  process.stderr.write("git-shim: forced failure of git " + sub + "\\n");
  process.exit(1);
}
const r = spawnSync(${JSON.stringify(realGit())}, argv, { stdio: "inherit" });
process.exit(r.status === null ? 1 : r.status);
`;
  const bin = path.join(dir, "git");
  fs.writeFileSync(bin, script, { mode: 0o755 });

  const calls = (): string[][] =>
    fs.existsSync(log)
      ? fs
          .readFileSync(log, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l) as string[])
      : [];

  return {
    binDir: dir,
    env: (base = process.env) => ({ ...base, PATH: `${dir}${path.delimiter}${base.PATH ?? ""}` }),
    calls,
    subcommands: () => calls().map((c) => gitSubcommand(c) ?? ""),
    dispose: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}
