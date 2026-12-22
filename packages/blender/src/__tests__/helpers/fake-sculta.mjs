#!/usr/bin/env node
// Scriptable stand-in for `sculta-mcp` (stdio MCP server). Config: JSON file named by FAKE_SCULTA_CONFIG,
// re-read on every request so a test can change it between calls. Every request, plus argv/env/cwd/pid at
// start, is appended as one JSON line to `config.log`.
//
// config = {
//   log: string,
//   banner?: string,                 // non-JSON stdout line printed before the first reply
//   initDelayMs?: number,            // delay of the `initialize` reply
//   tools?: object[],                // `tools/list` reply
//   replies?: { [tool]: Reply | Reply[] }   // array = one per call of that tool (last repeats)
// }
// Reply = { delayMs?, never?: true, crash?: true, rpcError?: {code, message},
//           content?: block[], isError?: true,        // `{{targets}}` in text = staged target paths
//           writes?: Write[] }                         // default: write "FAKE" to every target
// Write = { slot: number, name?: string /* sibling in the slot dir */, size?: number, text?: string,
//           kind?: "file" | "symlink" | "dir" }
//
// See change: add-sculta-modelling (task 2.4, design D1).
import * as fs from "node:fs";
import * as path from "node:path";
import * as readline from "node:readline";

const cfgPath = process.env.FAKE_SCULTA_CONFIG;
const cfg = () => (cfgPath ? JSON.parse(fs.readFileSync(cfgPath, "utf8")) : {});
const log = (entry) => {
  const c = cfg();
  if (c.log) fs.appendFileSync(c.log, `${JSON.stringify({ pid: process.pid, t: Date.now(), ...entry })}\n`);
};

log({ type: "start", argv: process.argv.slice(2), cwd: process.cwd(), env: { SCULTA_MCP_ROOT: process.env.SCULTA_MCP_ROOT ?? null } });

const counts = {};
let bannerShown = false;
const send = (msg) => {
  const c = cfg();
  if (c.banner && !bannerShown) {
    bannerShown = true;
    process.stdout.write(`${c.banner}\n`);
  }
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...msg })}\n`);
};

function targetsOf(args) {
  const t = [];
  if (Array.isArray(args.out)) t.push(...args.out);
  if (typeof args.path === "string") t.push(args.path);
  if (Array.isArray(args.paths)) t.push(...args.paths);
  return t;
}

function doWrites(targets, writes) {
  const list = writes ?? targets.map((_, slot) => ({ slot }));
  for (const w of list) {
    const target = targets[w.slot];
    if (!target) continue;
    const file = w.name ? path.join(path.dirname(target), w.name) : target;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (w.kind === "dir") fs.mkdirSync(file, { recursive: true });
    else if (w.kind === "symlink") fs.symlinkSync("/nonexistent-fake-sculta-target", file);
    else fs.writeFileSync(file, w.size !== undefined ? Buffer.alloc(w.size, 0x61) : (w.text ?? "FAKE"));
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: test double: one branch per scripted JSON-RPC method / reply kind.
async function handle(msg) {
  if (msg.method === "initialize") {
    log({ type: "initialize" });
    const d = cfg().initDelayMs;
    if (d) await sleep(d);
    send({ id: msg.id, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "fake-sculta", version: "0.0.0" } } });
    return;
  }
  if (msg.method === "notifications/initialized") {
    log({ type: "initialized" });
    return;
  }
  if (msg.method === "tools/list") {
    send({ id: msg.id, result: { tools: cfg().tools ?? [] } });
    return;
  }
  if (msg.method === "tools/call") {
    const name = msg.params?.name;
    const args = msg.params?.arguments ?? {};
    log({ type: "call", name, args });
    const all = cfg().replies?.[name];
    const n = counts[name] ?? 0;
    counts[name] = n + 1;
    const reply = (Array.isArray(all) ? all[Math.min(n, all.length - 1)] : all) ?? {};
    if (reply.delayMs) await sleep(reply.delayMs);
    if (reply.never) return;
    if (reply.crash) process.exit(3);
    if (reply.rpcError) {
      send({ id: msg.id, error: reply.rpcError });
      return;
    }
    const targets = targetsOf(args);
    doWrites(targets, reply.writes);
    const content = (reply.content ?? [{ type: "text", text: "ok" }]).map((b) =>
      b.type === "text" ? { ...b, text: b.text.replaceAll("{{targets}}", targets.join(" ")) } : b,
    );
    send({ id: msg.id, result: { content, ...(reply.isError ? { isError: true } : {}) } });
    return;
  }
  if (msg.id !== undefined) send({ id: msg.id, error: { code: -32601, message: "method not found" } });
}

const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  void handle(JSON.parse(line));
});
rl.on("close", () => process.exit(0));
