/** A `git` first on `PATH` that forwards to the real one, and sleeps on a chosen call. */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import type { World } from "./world.js";

export interface ShimOptions {
  /** JavaScript condition over `args` (without `-C <root>`) and `root`: sleep on this call, once. */
  when: string;
  sleepMs: number;
  /** Create `.git/index.lock` before sleeping. */
  leaveIndexLock?: boolean;
}

export interface ShimLog {
  pid: number;
  args: string[];
}

/** Install the shim for every `git` of this world. Returns how to read the call it slept on. */
export function installGitShim(world: World, { when, sleepMs, leaveIndexLock = false }: ShimOptions): () => ShimLog | undefined {
  const real = (process.env.PATH ?? "").split(delimiter).map((d) => join(d, "git")).find(existsSync) as string;
  const directory = join(world.base, "shim");
  const log = join(world.base, "shim.json");
  mkdirSync(directory, { recursive: true });
  const script = `#!${process.execPath}
const { existsSync, writeFileSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const argv = process.argv.slice(2);
const root = argv[0] === "-C" ? argv[1] : process.cwd();
const args = argv[0] === "-C" ? argv.slice(2) : argv;
if (!existsSync(${JSON.stringify(log)}) && (${when})) {
  if (${leaveIndexLock}) writeFileSync(root + "/.git/index.lock", "");
  writeFileSync(${JSON.stringify(log)}, JSON.stringify({ pid: process.pid, args }));
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${sleepMs});
}
const { status } = spawnSync(${JSON.stringify(real)}, argv, { stdio: "inherit" });
process.exit(status ?? 1);
`;
  writeFileSync(join(directory, "git"), script);
  chmodSync(join(directory, "git"), 0o755);
  world.searchPath = `${directory}${delimiter}${world.searchPath}`;
  return () => (existsSync(log) ? (JSON.parse(readFileSync(log, "utf8")) as ShimLog) : undefined);
}
