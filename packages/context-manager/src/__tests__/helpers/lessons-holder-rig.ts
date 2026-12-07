// Spawns helpers/lessons-frozen-holder.ts (a former claim holder, its own process through tsx) for the two-process lessons
// suites: `paused` resolves once it holds the claim and is frozen, `resume` lets it go on, `paused2`/`resume2` are its second
// freeze point (a comma-listed `freezeAt`). See change: context-manager-kernel (task 8.4c–8.4e, round 6 B1/B3).
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { type LessonsRig, sleep } from "./lessons-rig.js";

const TSX = createRequire(import.meta.url).resolve("tsx");
const HOLDER = new URL("./lessons-frozen-holder.ts", import.meta.url).pathname;

export interface Holder {
  paused: Promise<void>;
  resume: () => void;
  /** The second freeze point of a comma-listed `freezeAt` (`restore`, `sweeprestore`). */
  paused2: Promise<void>;
  resume2: () => void;
  result: Promise<{ code: number | null; out: string; err: string }>;
  pid: number;
}

/** Start the holder in `children` (the caller kills them in its `afterEach`). */
export function startHolder(rig: LessonsRig, children: ChildProcess[], mode: "build" | "purge", freezeAt?: string, extraEnv: Record<string, string> = {}): Holder {
  const barrier = join(rig.home, `barrier-${mode}`);
  const child = spawn(process.execPath, ["--import", TSX, HOLDER, mode, rig.root, barrier], {
    cwd: rig.root,
    env: { ...process.env, HOME: rig.home, PI_CONTEXT_MANAGER: "1", KB_FRESHNESS_BUDGET_MS: "60000", NODE_OPTIONS: "", ...(freezeAt ? { FREEZE_AT: freezeAt } : {}), ...extraEnv },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  let out = "";
  let err = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (err += d));
  const result = new Promise<{ code: number | null; out: string; err: string }>((r) => child.once("exit", (code) => r({ code, out, err })));
  const reached = async (sfx: string): Promise<void> => {
    for (let t = 0; !existsSync(`${barrier}.paused${sfx}`); t += 25) {
      if (t > 40_000) throw new Error(`holder never froze: ${err}`);
      await sleep(25);
    }
  };
  return { paused: reached(""), paused2: reached("2"), resume: () => writeFileSync(`${barrier}.go`, ""), resume2: () => writeFileSync(`${barrier}.go2`, ""), result, pid: child.pid as number };
}
