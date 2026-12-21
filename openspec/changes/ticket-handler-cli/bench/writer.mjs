// Simulated `tix` write command (one process = one CLI invocation), per design D3/D4.
// Usage: node writer.mjs <treeRoot> <KEY> <timeoutMs> <variant: simple|ajv|full>
// Prints one JSON line: {ok, code, waitMs, holdMs, wallMs}.
import { openSync, writeSync, closeSync, unlinkSync, readFileSync, appendFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { join } from "node:path";
import { hostname } from "node:os";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import YAML from "yaml";
import Ajv from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const wall0 = performance.now();
const [root, key, timeoutStr, variant = "full"] = process.argv.slice(2);
const timeoutMs = Number(timeoutStr);
const tickets = join(root, "tickets");
const lockPath = join(tickets, ".lock");
const token = randomBytes(8).toString("hex");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// D4: poll every 100 ms up to TIX_LOCK_TIMEOUT_MS, measured from the first attempt; attempt at the deadline counts.
async function acquire() {
  const t0 = performance.now();
  for (;;) {
    try {
      const fd = openSync(lockPath, "wx");
      writeSync(fd, JSON.stringify({ pid: process.pid, host: hostname(), started: new Date().toISOString(), token }));
      closeSync(fd);
      return performance.now() - t0;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      const waited = performance.now() - t0;
      if (waited >= timeoutMs) return -waited;
      await sleep(Math.min(100, Math.max(0, timeoutMs - waited)));
    }
  }
}

function splitFm(text) {
  const end = text.indexOf("\n---\n", 4);
  return { fm: YAML.parse(text.slice(4, end)), body: text.slice(end + 5) };
}

const wait = await acquire();
if (wait < 0) {
  console.log(JSON.stringify({ ok: false, code: "lock-busy", waitMs: -wait, holdMs: 0, wallMs: performance.now() - wall0 }));
  process.exit(3);
}
const h0 = performance.now();
try {
  // Step 3: re-read config.yaml and folders, check preconditions.
  const config = YAML.parse(readFileSync(join(tickets, "config.yaml"), "utf8"));
  if (variant !== "simple") {
    // Repo schemas compiled + config validated (worst case: compile inside the lock).
    const ajv = new Ajv({ strict: true, allErrors: true, allowUnionTypes: true });
    addFormats(ajv);
    for (const kind of ["config", "ticket", "event"]) {
      const v = ajv.compile(JSON.parse(readFileSync(join(tickets, ".schema", `${kind}.json`), "utf8")));
      if (kind === "config" && !v(config)) throw new Error("config invalid");
    }
  }
  const dir = join(tickets, key);
  const { fm, body } = splitFm(readFileSync(join(dir, "ticket.md"), "utf8"));
  const evText = readFileSync(join(dir, "events.jsonl"), "utf8");
  if (!evText.endsWith("\n")) throw new Error("torn");
  let status = config.workflow.initial, newest = 0;
  for (const line of evText.split("\n")) {
    if (!line) continue;
    const ev = JSON.parse(line);
    if (ev.op === "move") status = ev.to;
    newest = Math.max(newest, Date.parse(ev.ts));
  }
  if (existsSync(join(dir, "relations.md"))) splitFm(readFileSync(join(dir, "relations.md"), "utf8"));
  if (variant === "full") {
    // Claims registry + worktree check (D4) via git, as claim/next do.
    const claimsPath = join(root, ".git", "tix", "claims");
    if (existsSync(claimsPath)) JSON.parse(readFileSync(claimsPath, "utf8"));
    execFileSync("git", ["-C", root, "worktree", "list", "--porcelain"], { stdio: ["ignore", "pipe", "ignore"] });
  }
  // Step 4: compute.
  const states = config.workflow.states.filter((s) => s !== status);
  const to = states[Math.floor(Math.random() * states.length)];
  const ts = new Date(Math.max(Date.now(), newest + 1)).toISOString();
  const ev = { id: `e-${randomBytes(4).toString("hex")}`, ts, op: "move", from: status, to, actor: "bench" };
  fm.status = to;
  const rendered = `---\n${YAML.stringify(fm)}---\n${body}`;
  // Step 6: fencing re-check, append, tmp + rename.
  if (JSON.parse(readFileSync(lockPath, "utf8")).token !== token) throw new Error("fenced");
  appendFileSync(join(dir, "events.jsonl"), JSON.stringify(ev) + "\n");
  const tmp = join(dir, ".ticket.md.tix-tmp");
  writeFileSync(tmp, rendered);
  renameSync(tmp, join(dir, "ticket.md"));
} finally {
  unlinkSync(lockPath); // Step 7: unlock.
}
const hold = performance.now() - h0;
console.log(JSON.stringify({ ok: true, code: "ok", waitMs: wait, holdMs: hold, wallMs: performance.now() - wall0 }));
