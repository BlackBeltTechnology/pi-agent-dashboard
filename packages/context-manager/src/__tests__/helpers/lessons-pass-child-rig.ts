// Parent side of helpers/lessons-pass-child.ts: a real process with the kernel's lessons scope on `<root>`, driven by IPC commands.
// Waits are on its messages (`locked`, `walked`, `busy`, `result`, …), never on clocks. See change: context-manager-kernel (tasks 13.2–13.5).
import { type ChildProcess, fork } from "node:child_process";
import { createRequire } from "node:module";

const TSX = createRequire(import.meta.url).resolve("tsx");
const CHILD = new URL("./lessons-pass-child.ts", import.meta.url).pathname;
const live = new Set<ChildProcess>();

interface PassMessage {
  type: string;
  [k: string]: unknown;
}
interface SearchAnswer {
  outcome: string;
  paths: string[];
  status?: string;
}
export interface PassChild {
  pid: number;
  /** Every message received, in order. */
  log: PassMessage[];
  /** How many messages of `type` arrived so far. */
  count(type: string): number;
  /** Resolves with the `n`-th message of `type` (immediately when it already arrived). */
  waitFor(type: string, n?: number): Promise<PassMessage>;
  write(name: string): Promise<void>;
  search(query: string, budgetMs: number): Promise<SearchAnswer>;
  park(at: "locked" | "walked"): void;
  cont(): void;
  /** `exit` command; resolves on the `exit` event. */
  exit(): Promise<void>;
  kill(): Promise<void>;
  exited: Promise<void>;
}

/** Fork the child on `<root>`; `env` is added to the environment (HOME, PI_CONTEXT_MANAGER are the caller's). */
export async function startPassChild(root: string, env: Record<string, string>, opts: { noLock?: boolean } = {}): Promise<PassChild> {
  const child = fork(CHILD, [root, ...(opts.noLock ? ["--no-lock"] : [])], {
    cwd: root,
    execArgv: ["--import", TSX],
    env: { ...process.env, PI_CONTEXT_MANAGER: "1", NODE_OPTIONS: "", ...env },
    stdio: ["ignore", "ignore", "pipe", "ipc"],
  });
  live.add(child);
  child.on("error", () => {});
  let stderr = "";
  child.stderr?.on("data", (d) => (stderr += d));
  const log: PassMessage[] = [];
  const waiters: { type: string; n: number; resolve: (m: PassMessage) => void }[] = [];
  const count = (type: string): number => log.filter((m) => m.type === type).length;
  const exited = new Promise<void>((r) => child.once("exit", () => (live.delete(child), r())));
  child.on("message", (m: PassMessage) => {
    log.push(m);
    for (const w of [...waiters]) {
      if (count(w.type) >= w.n) {
        waiters.splice(waiters.indexOf(w), 1);
        w.resolve(log.filter((x) => x.type === w.type)[w.n - 1]);
      }
    }
  });
  const waitFor = (type: string, n = 1): Promise<PassMessage> =>
    count(type) >= n
      ? Promise.resolve(log.filter((m) => m.type === type)[n - 1])
      : new Promise((resolve, reject) => {
          waiters.push({ type, n, resolve });
          child.once("exit", (code) => reject(new Error(`pass child exited (${code}) before "${type}": ${stderr}`)));
        });
  let nextId = 1;
  const out: PassChild = {
    pid: child.pid as number,
    log,
    count,
    waitFor,
    async write(name) {
      const n = count("wrote") + 1;
      child.send({ cmd: "write", name });
      await waitFor("wrote", n);
    },
    async search(query, budgetMs) {
      const id = nextId++;
      child.send({ cmd: "search", id, query, budgetMs });
      for (;;) {
        const hit = log.find((m) => m.type === "result" && m.id === id);
        if (hit) return { outcome: String(hit.outcome), paths: hit.paths as string[], status: hit.status as string | undefined };
        await waitFor("result", count("result") + 1);
      }
    },
    park: (at) => void child.send({ cmd: "park", at }),
    cont: () => void child.send({ cmd: "continue" }),
    exit() {
      child.send({ cmd: "exit" });
      return exited;
    },
    kill() {
      child.kill("SIGKILL");
      return exited;
    },
    exited,
  };
  await waitFor("ready");
  return out;
}

/** Kill every child a test left behind (call from `afterEach`). */
export async function killPassChildren(): Promise<void> {
  await Promise.all([...live].map((c) => new Promise<void>((r) => (c.exitCode !== null ? r() : (c.once("exit", () => r()), c.kill("SIGKILL"))))));
}
