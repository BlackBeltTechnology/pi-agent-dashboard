// Benchmark for the TIX_LOCK_TIMEOUT_MS default (design D4, Open Questions).
// Simulates tix's lock + write transaction (D3) on a synthetic JNG-shaped tree (D17).
// Usage: node run.mjs [workDir]   (default ~/.cache/tix-lock-bench; real disk, not tmpfs)
import { mkdirSync, rmSync, writeFileSync, readFileSync, readdirSync, openSync, writeSync, closeSync, unlinkSync, renameSync } from "node:fs";
import { join, dirname } from "node:path";
import { homedir, hostname, cpus } from "node:os";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

const here = dirname(fileURLToPath(import.meta.url));
const work = process.argv[2] ?? join(homedir(), ".cache", "tix-lock-bench");
const root = join(work, "repo");
const tickets = join(root, "tickets");
const N = 6324;

// Seeded RNG (mulberry32).
let seed = 20261218;
const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
// Draw from piecewise-linear percentile table [[p, value], ...].
const draw = (table) => { const u = rnd(); for (let i = 1; i < table.length; i++) { const [p0, v0] = table[i - 1], [p1, v1] = table[i]; if (u <= p1) return Math.round(v0 + ((u - p0) / (p1 - p0)) * (v1 - v0)); } return table.at(-1)[1]; };
// D17: description p99 11.9 KB, max 32 KB; events p99 42, max 285; relations p99 11; comments max 9.
const DESC = [[0, 0], [0.5, 1500], [0.9, 5000], [0.99, 11900], [1, 32000]];
const EVENTS = [[0, 1], [0.5, 8], [0.9, 20], [0.99, 42], [1, 285]];
const RELS = [[0, 0], [0.5, 1], [0.9, 4], [0.99, 11], [1, 30]];
const COMMENTS = [[0, 0], [0.6, 0], [0.9, 2], [0.99, 5], [1, 9]];
const STATES = ["backlog", "todo", "in-progress", "in-review", "done", "not-planned", "duplicate"];
const text = (n) => { let s = ""; while (s.length < n) s += "Lorem ipsum dolor sit amet, consectetur adipiscing elit. "; return s.slice(0, n); };

function writeTicket(i, { desc, events, rels, comments }) {
  const key = `T-${i}`, dir = join(tickets, key);
  mkdirSync(dir, { recursive: true });
  let status = "backlog", t = Date.parse("2020-01-01T00:00:00Z") + i * 60000;
  const lines = [JSON.stringify({ id: "e-0", ts: new Date(t).toISOString(), op: "create", status, actor: "bench" })];
  for (let e = 1; e < events; e++) {
    t += 3600000;
    const to = e === events - 1 && rnd() < 0.7 ? "done" : STATES[Math.floor(rnd() * STATES.length)];
    if (to === status) continue;
    lines.push(JSON.stringify({ id: `e-${e}`, ts: new Date(t).toISOString(), op: "move", from: status, to, actor: "bench" }));
    status = to;
  }
  writeFileSync(join(dir, "events.jsonl"), lines.join("\n") + "\n");
  const fm = { schema: "ticket", key, title: `Ticket ${i}`, created: "2020-01-01", type: "task", status, priority: "Medium", labels: ["a", "b"], assignee: null };
  writeFileSync(join(dir, "ticket.md"), `---\n${YAML.stringify(fm)}---\n${text(desc)}\n`);
  if (rels) writeFileSync(join(dir, "relations.md"), `---\n${YAML.stringify({ blocks: Array.from({ length: rels }, (_, r) => `T-${(i + r) % N + 1}`) })}---\n`);
  if (comments) writeFileSync(join(dir, "comments.md"), `---\ncount: ${comments}\n---\n${text(comments * 1500)}\n`);
  return status;
}

function genTree() {
  rmSync(work, { recursive: true, force: true });
  mkdirSync(join(tickets, ".schema"), { recursive: true });
  execFileSync("git", ["init", "-q", root]);
  const config = { tix: "1.0.0", prefix: "T", workflow: { states: STATES, initial: "backlog", start: "in-progress", ready: "todo", category: { backlog: "todo", todo: "todo", "in-progress": "in-progress", "in-review": "in-progress", done: "done", "not-planned": "done", duplicate: "done" } }, priorities: ["High", "Medium", "Low"], resolutions: ["Done", "Won't do"] };
  writeFileSync(join(tickets, "config.yaml"), YAML.stringify(config));
  const strArr = { type: "array", items: { type: "string" } };
  writeFileSync(join(tickets, ".schema", "config.json"), JSON.stringify({ $schema: "https://json-schema.org/draft/2020-12/schema", type: "object", additionalProperties: false, required: ["tix", "prefix", "workflow"], properties: { tix: { type: "string" }, prefix: { type: "string" }, priorities: strArr, resolutions: strArr, workflow: { type: "object", additionalProperties: false, required: ["states", "initial", "start", "ready"], properties: { states: strArr, initial: { type: "string" }, start: { type: "string" }, ready: { type: "string" }, category: { type: "object", additionalProperties: { enum: ["todo", "in-progress", "done"] } } } } } }));
  writeFileSync(join(tickets, ".schema", "ticket.json"), JSON.stringify({ $schema: "https://json-schema.org/draft/2020-12/schema", type: "object", additionalProperties: false, properties: Object.fromEntries(["schema", "key", "title", "type", "status", "priority", "assignee", "resolution", "resolved", "reporter", "rank"].map((k) => [k, { type: ["string", "null", "number"] }]).concat([["created", { type: "string", format: "date" }], ["labels", strArr], ["components", strArr], ["fix_versions", strArr], ["aliases", strArr]])) }));
  writeFileSync(join(tickets, ".schema", "event.json"), JSON.stringify({ $schema: "https://json-schema.org/draft/2020-12/schema", type: "object", required: ["id", "ts", "op"], properties: { id: { type: "string" }, ts: { type: "string", format: "date-time" }, op: { enum: ["create", "move", "edit", "assign", "link", "unlink", "comment", "attach"] } } }));
  // T-1 = largest-ticket fixture (D17: 64 KB description, 600 events, 500 relations); T-2 = p99-shaped.
  writeTicket(1, { desc: 64000, events: 600, rels: 500, comments: 20 });
  writeTicket(2, { desc: 11900, events: 42, rels: 11, comments: 5 });
  let done = 0;
  for (let i = 3; i <= N; i++) if (writeTicket(i, { desc: draw(DESC), events: draw(EVENTS), rels: draw(RELS), comments: draw(COMMENTS) }) === "done") done++;
  return done;
}

const runWriter = (key, timeoutMs, variant) => new Promise((res, rej) => {
  const s0 = performance.now();
  const p = spawn(process.execPath, [join(here, "writer.mjs"), root, key, String(timeoutMs), variant], { stdio: ["ignore", "pipe", "inherit"] });
  let out = ""; p.stdout.on("data", (d) => (out += d)); p.on("close", () => { try { res({ ...JSON.parse(out), procMs: performance.now() - s0 }); } catch (e) { rej(new Error(`writer output: ${out}`)); } });
});
const q = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? 0; };
const f = (n) => n.toFixed(n < 10 ? 1 : 0);
const randKey = () => `T-${3 + Math.floor(Math.random() * (N - 2))}`;

// 2b. Realistic: agents think 0.5–3 s between writes (an agent turn rarely issues tix writes back-to-back).
console.log("\n## 2b. Contention with 0.5–3 s think time between writes, variant full (ms)");
console.log("| K | writes | wait p50 | wait p95 | wait p99 | wait max | >1 s | >2 s | >5 s |\n|---|---|---|---|---|---|---|---|---|");
for (const K of [8, 16, 32]) {
  const all = (await Promise.all(Array.from({ length: K }, async () => { const r = []; for (let i = 0; i < 10; i++) { await new Promise((z) => setTimeout(z, 500 + Math.random() * 2500)); r.push(await runWriter(randKey(), 600000, "full")); } return r; }))).flat();
  const w = all.map((x) => x.waitMs), pct = (ms) => `${f((100 * w.filter((x) => x > ms).length) / w.length)}%`;
  console.log(`| ${K} | ${all.length} | ${f(q(w, 0.5))} | ${f(q(w, 0.95))} | ${f(q(w, 0.99))} | ${f(Math.max(...w))} | ${pct(1000)} | ${pct(2000)} | ${pct(5000)} |`);
}

// 3. Long holder: validate --fix after `done` → `closed` rename: re-derive every folder whose status is done, under the lock.
function fixAll() {
  const fd = openSync(join(tickets, ".lock"), "wx"); writeSync(fd, JSON.stringify({ pid: process.pid, host: hostname(), token: "fix" })); closeSync(fd);
  const t0 = performance.now(); let n = 0;
  for (const key of readdirSync(tickets)) {
    if (!key.startsWith("T-")) continue;
    const dir = join(tickets, key);
    const text = readFileSync(join(dir, "ticket.md"), "utf8"); const end = text.indexOf("\n---\n", 4);
    const fm = YAML.parse(text.slice(4, end));
    for (const l of readFileSync(join(dir, "events.jsonl"), "utf8").split("\n")) if (l) JSON.parse(l);
    if (fm.status !== "done") continue;
    fm.status = "closed"; n++;
    writeFileSync(join(dir, ".ticket.md.tix-tmp"), `---\n${YAML.stringify(fm)}---\n${text.slice(end + 5)}`);
    renameSync(join(dir, ".ticket.md.tix-tmp"), join(dir, "ticket.md"));
  }
  return { ms: performance.now() - t0, n, release: () => unlinkSync(join(tickets, ".lock")) };
}

console.log(`# tix lock-timeout benchmark — ${cpus()[0].model}, ${cpus().length} threads, node ${process.version}, ${work}`);
let t = performance.now();
const done = genTree();
console.log(`tree: ${N} tickets (${done} done) generated in ${f((performance.now() - t) / 1000)} s\n`);

// 1. Solo hold time per fixture and variant (no contention).
console.log("## 1. Lock hold time, single writer (ms; 30 runs each, 2 warm-ups)");
console.log("| fixture | variant | hold p50 | hold p95 | hold max | whole command p50 (spawn→exit) |\n|---|---|---|---|---|---|");
for (const [label, keyFn] of [["typical (random)", randKey], ["p99 (T-2)", () => "T-2"], ["largest (T-1)", () => "T-1"]]) {
  for (const variant of ["simple", "ajv", "full"]) {
    for (let w = 0; w < 2; w++) await runWriter(keyFn(), 60000, variant);
    const r = []; for (let i = 0; i < 30; i++) r.push(await runWriter(keyFn(), 60000, variant));
    const h = r.map((x) => x.holdMs), wl = r.map((x) => x.procMs);
    console.log(`| ${label} | ${variant} | ${f(q(h, 0.5))} | ${f(q(h, 0.95))} | ${f(Math.max(...h))} | ${f(q(wl, 0.5))} |`);
  }
}

// 2. Contention: K agents in one working tree, each running tix writes back-to-back (worst case: no think time).
console.log("\n## 2. Contention: K concurrent writers in one tree, back-to-back writes, variant full, no timeout (ms)");
console.log("| K | writes | wait p50 | wait p95 | wait p99 | wait max | >1 s | >2 s | >5 s | >10 s |\n|---|---|---|---|---|---|---|---|---|---|");
for (const K of [2, 4, 8, 16, 32]) {
  const per = Math.max(10, Math.round(160 / K));
  const all = (await Promise.all(Array.from({ length: K }, async () => { const r = []; for (let i = 0; i < per; i++) r.push(await runWriter(randKey(), 600000, "full")); return r; }))).flat();
  const w = all.map((x) => x.waitMs), pct = (ms) => `${f((100 * w.filter((x) => x > ms).length) / w.length)}%`;
  console.log(`| ${K} | ${all.length} | ${f(q(w, 0.5))} | ${f(q(w, 0.95))} | ${f(q(w, 0.99))} | ${f(Math.max(...w))} | ${pct(1000)} | ${pct(2000)} | ${pct(5000)} | ${pct(10000)} |`);
}

// 2b. Realistic: agents think 0.5–3 s between writes (an agent turn rarely issues tix writes back-to-back).
console.log("\n## 2b. Contention with 0.5–3 s think time between writes, variant full (ms)");
console.log("| K | writes | wait p50 | wait p95 | wait p99 | wait max | >1 s | >2 s | >5 s |\n|---|---|---|---|---|---|---|---|---|");
for (const K of [8, 16, 32]) {
  const all = (await Promise.all(Array.from({ length: K }, async () => { const r = []; for (let i = 0; i < 10; i++) { await new Promise((z) => setTimeout(z, 500 + Math.random() * 2500)); r.push(await runWriter(randKey(), 600000, "full")); } return r; }))).flat();
  const w = all.map((x) => x.waitMs), pct = (ms) => `${f((100 * w.filter((x) => x > ms).length) / w.length)}%`;
  console.log(`| ${K} | ${all.length} | ${f(q(w, 0.5))} | ${f(q(w, 0.95))} | ${f(q(w, 0.99))} | ${f(Math.max(...w))} | ${pct(1000)} | ${pct(2000)} | ${pct(5000)} |`);
}

// 3. Long holder: validate --fix over the whole tree vs a writer waiting with the default timeout.
console.log("\n## 3. Long holder: `validate --fix` re-deriving every `done` folder (lock held throughout)");
// Spawn the waiter first (its Node start-up takes ~100 ms), then take the lock synchronously before it can.
const waiter = runWriter("T-2", 10000, "full");
const fix = fixAll();
fix.release();
const wr = await waiter.catch((e) => ({ code: String(e) }));
console.log(`- --fix hold: ${f(fix.ms / 1000)} s, ${fix.n} folders rewritten`);
console.log(`- writer started during --fix with TIX_LOCK_TIMEOUT_MS=10000: ${wr.code} after waiting ${f(wr.waitMs ?? 0)} ms`);
// Extrapolate to the D17 ceiling: --fix may legally take up to 60 s on slower hardware (budget), so a writer meets lock-busy whenever the hold exceeds the timeout.
