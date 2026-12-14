/**
 * Test helper: a scriptable fake `codegraph` for the heal seam. Unlike `fake-codegraph.ts` it has a notion
 * of the folder's database FILES: `init` fails when `codegraph.db` already exists (CodeGraph's foreign-database
 * check) and otherwise creates a new db (+ `-wal`/`-shm`); `status` answers `before` until an `init` ran, then
 * `after`. Every call is logged with a snapshot of the CodeGraph directory listing and the failure record
 * (so a test can assert what existed AT THAT MOMENT: backup present during verify, record landed before init).
 * POSIX only.
 */
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

export interface StatusReply {
  exit?: number;
  stdout?: string;
  stderr?: string;
  /** Sleep before answering (to trip the driver's query timeout). */
  sleepMs?: number;
}

export interface HealFakeConfig {
  before: StatusReply;
  after?: StatusReply;
  /** `init` creates `codegraph.db` (default true) and, when `initWal`, `-wal` + `-shm` too. */
  initCreates?: boolean;
  initWal?: boolean;
  initExit?: number;
  initStderr?: string;
  indexExit?: number;
  indexStderr?: string;
  logFile: string;
}

const SCRIPT = `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, "heal.config.json"), "utf8"));
const args = process.argv.slice(2);
const dir = path.join(process.cwd(), ".codegraph");
const ls = () => { try { return fs.readdirSync(dir).sort(); } catch { return []; } };
const rec = () => { try { return fs.readFileSync(path.join(dir, "failure-record.jsonl"), "utf8"); } catch { return ""; } };
fs.appendFileSync(cfg.logFile, JSON.stringify({ args, ls: ls(), record: rec() }) + "\\n");
const flag = path.join(__dirname, "init-ran");
const reply = (r) => new Promise((res) => setTimeout(() => {
  if (r.stdout) console.log(r.stdout);
  if (r.stderr) console.error(r.stderr);
  process.exit(r.exit ?? 0);
}, r.sleepMs ?? 0));
(async () => {
  const cmd = args[0];
  if (cmd === "version") { console.log("1.6.7"); process.exit(0); }
  if (cmd === "status") return reply(fs.existsSync(flag) && cfg.after ? cfg.after : cfg.before);
  if (cmd === "init") {
    fs.writeFileSync(flag, "1");
    if (fs.existsSync(path.join(dir, "codegraph.db"))) { console.error("Error: existing codegraph.db is not a CodeGraph database"); process.exit(1); }
    fs.mkdirSync(dir, { recursive: true });
    if (cfg.initCreates !== false) fs.writeFileSync(path.join(dir, "codegraph.db"), "NEW");
    if (cfg.initWal) { fs.writeFileSync(path.join(dir, "codegraph.db-wal"), "NEW-WAL"); fs.writeFileSync(path.join(dir, "codegraph.db-shm"), "NEW-SHM"); }
    if (cfg.initStderr) console.error(cfg.initStderr);
    process.exit(cfg.initExit ?? 0);
  }
  if (cmd === "index" || cmd === "sync") {
    if (cfg.indexStderr) console.error(cfg.indexStderr);
    process.exit(cfg.indexExit ?? 0);
  }
  if (cmd === "unlock") process.exit(0);
  console.error("unknown command " + cmd);
  process.exit(2);
})();
`;

/** Create `<dir>/codegraph` as a heal fake. Returns its absolute path. */
export function makeHealFake(dir: string, config: HealFakeConfig): string {
  mkdirSync(dir, { recursive: true });
  const bin = path.join(dir, "codegraph");
  writeFileSync(bin, SCRIPT);
  chmodSync(bin, 0o755);
  writeFileSync(path.join(dir, "heal.config.json"), JSON.stringify(config));
  return bin;
}
