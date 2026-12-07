// The kernel's lessons scope on a given `<root>` as its OWN process (through tsx), driven over IPC by helpers/lessons-pass-child-rig.ts.
// argv: `<root> [--no-lock]`. Commands (`{ cmd, ... }`): `write <name>` (a lesson file plus the kernel's write event), `search <query>
// <budgetMs>` (answers `{ type: "result", id, outcome, paths, status }`), `park <locked|walked>` (the next pass stops at that hook until
// `continue`), `continue`, `exit`. It forwards the pass hooks as `{ type: "locked" | "walked" | "busy" }`. `--no-lock` exists only here:
// it replaces `tryPassLock` by one that always succeeds (a negative control that shows a rig detects a missing lock),
// through helpers/no-lock-loader.mjs and helpers/lessons-lock-nolock.ts. See change: context-manager-kernel (tasks 13.2–13.5).
import { mkdirSync, writeFileSync } from "node:fs";
import { register } from "node:module";
import { join } from "node:path";

const [root, ...flags] = process.argv.slice(2);
const send = (m: Record<string, unknown>): void => void process.send?.(m);

// `--no-lock` (this helper only): a module-resolution hook points the kernel's `./lessons-lock.js` import at a stub whose `tryPassLock`
// always succeeds; everything else of that module (hooks, sleep) is re-exported from the real one this file uses.
if (flags.includes("--no-lock")) register("./no-lock-loader.mjs", import.meta.url);
const { setPassHooksForTest } = await import("../../lessons-lock.js");
const { lessonsOnToolResult, searchScope } = await import("../../scopes.js");

let parkAt: "locked" | "walked" | undefined;
let open: (() => void) | undefined;
const hit = async (point: "locked" | "walked"): Promise<void> => {
  send({ type: point });
  if (parkAt !== point) return;
  parkAt = undefined;
  await new Promise<void>((r) => (open = r));
  open = undefined;
};
setPassHooksForTest({ onLocked: () => hit("locked"), onWalked: () => hit("walked"), onBusy: () => send({ type: "busy" }) });

const owner = {};
type Cmd = { cmd: "write"; name: string } | { cmd: "search"; id: number; query: string; budgetMs: number } | { cmd: "park"; at: "locked" | "walked" } | { cmd: "continue" } | { cmd: "exit" };
process.on("message", async (m: Cmd) => {
  if (m.cmd === "park") parkAt = m.at;
  else if (m.cmd === "continue") open?.();
  else if (m.cmd === "exit") process.exit(0);
  else if (m.cmd === "write") {
    const dir = join(root, ".pi", "lessons");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, m.name);
    writeFileSync(file, `# ${m.name.replace(/\.md$/, "")}\n${m.name} passquark lesson — a body long enough to stay its own chunk after the minimum-size merge pass of the markdown chunker.\n`);
    await lessonsOnToolResult({ toolName: "write", input: { path: file }, isError: false }, { cwd: root, sessionManager: owner } as never);
    send({ type: "wrote", name: m.name });
  } else if (m.cmd === "search") {
    process.env.KB_FRESHNESS_BUDGET_MS = String(m.budgetMs);
    const r = await searchScope("lessons", { query: m.query }, { cwd: root, owner });
    send({ type: "result", id: m.id, outcome: r.outcome, paths: r.hits.map((h) => h.path), status: r.status });
  }
});
send({ type: "ready" });
