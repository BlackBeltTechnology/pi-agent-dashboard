#!/usr/bin/env node
/**
 * Seed the DEDICATED capture harness with synthetic fixtures only.
 *
 *   node packages/docs-site/capture/seed.mjs --port <dashboardPort>
 *
 * ORDER (live container, never `docker restart` — test-entrypoint.sh rebuilds
 * /fixtures and the pi state on every container boot):
 *   1. empty the session store; write capture/fixtures/manifest.json sessions
 *      as JSONL with every timestamp relative to one minute-rounded anchor
 *      RUN_NOW, and each file's mtime = RUN_NOW - ageMs (recency is read from
 *      the transcript mtime; offsets < 30 days so nothing is archived);
 *   2. re-create /fixtures/sample-git history from scratch with pinned
 *      author/committer dates (RUN_NOW - offset) and a fixed author;
 *   3. board.mjs + plugins.mjs (OpenSpec board, automations, goals);
 *   4. overlay the uncommitted change set (diff + commit dialog);
 *   5. restart the SERVER PROCESS via /api/restart and wait for health.
 * Writes capture/.harness/anchor.json ({ anchor }) for the browser clock.
 * Never reads the host's ~/.pi.
 *
 * See change: add-end-user-docs (design.md Decision 4).
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
// macOS tar would otherwise add AppleDouble `._*` files (xattrs) inside the container.
process.env.COPYFILE_DISABLE = "1";
const portArg = process.argv.indexOf("--port");
const PORT = portArg === -1 ? process.env.PW_E2E_PORT : process.argv[portArg + 1];
if (!PORT) throw new Error("seed: --port <dashboardPort> is required");

const FIX = "/fixtures/sample-git";
const STORE = "/home/pi/.pi/agent/sessions";
const SESSION_DIR = `${STORE}/--fixtures-sample-git--`;
const DAY = 24 * 60 * 60 * 1000;

const manifest = JSON.parse(readFileSync(join(HERE, "fixtures", "manifest.json"), "utf8"));
// One tested source for the anchor + per-session mtimes (lib.ts, E20).
const { seedMtimes } = await import(join(HERE, "lib.ts"));
const { anchor, mtimes } = seedMtimes(Object.fromEntries(manifest.sessions.map((s) => [s.id, s.ageMs])), new Date());

const C = execFileSync("docker", ["ps", "--filter", `publish=${PORT}`, "--format", "{{.Names}}"], { encoding: "utf8" })
  .trim().split("\n")[0];
if (!C) throw new Error(`seed: no container publishing port ${PORT}`);
console.log(`container: ${C}  anchor: ${new Date(anchor).toISOString()}`);

// test-up.sh -d returns before the entrypoint finishes; it seeds its own e2e
// fixtures BEFORE starting the server, so wait for health before wiping them.
let ready = false;
for (let i = 0; i < 150 && !ready; i++) {
  ready = await fetch(`http://127.0.0.1:${PORT}/api/health`).then((r) => r.ok).catch(() => false);
  if (!ready) await new Promise((r) => setTimeout(r, 2000));
}
if (!ready) throw new Error(`seed: harness on port ${PORT} never became healthy`);

const sh = (script, opts = {}) => execFileSync("docker", ["exec", ...(opts.input ? ["-i"] : []), C, "sh", "-lc", script], {
  encoding: "utf8", stdio: opts.input ? ["pipe", "pipe", "inherit"] : ["ignore", "pipe", "inherit"], ...opts,
});

// ── 1. sessions ─────────────────────────────────────────────────────────

let n = 0;
const sid = () => (++n).toString(16).padStart(8, "0");

function render(s) {
  const end = mtimes[s.id];
  const steps = 2 + s.turns.length * 2;
  let t = end - steps * 4000;
  const iso = () => new Date((t += 4000)).toISOString();
  const lines = [{ type: "session", version: 3, id: s.id, timestamp: new Date(t).toISOString(), cwd: manifest.cwd }];
  let parent = null;
  const push = (o) => { const id = sid(); lines.push({ ...o, id, parentId: parent }); parent = id; };
  push({ type: "model_change", timestamp: iso(), provider: "faux", modelId: s.model });
  push({ type: "session_info", timestamp: iso(), name: s.name });
  let call = 0;
  for (const turn of s.turns) {
    const ts = iso();
    const ms = Date.parse(ts);
    if (turn.user) push({ type: "message", timestamp: ts, message: { role: "user", content: [{ type: "text", text: turn.user }], timestamp: ms } });
    if (turn.tool) {
      const id = `call_${s.id.slice(-4)}_${++call}`;
      push({ type: "message", timestamp: ts, message: {
        role: "assistant", content: [{ type: "toolCall", id, name: turn.tool, arguments: turn.args }],
        api: "faux", provider: "faux", model: s.model, stopReason: "toolUse", timestamp: ms,
        usage: { input: 1200, output: 80, cacheRead: 0, cacheWrite: 0, totalTokens: 1280, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
      } });
      const rts = iso();
      push({ type: "message", timestamp: rts, message: {
        role: "toolResult", toolCallId: id, toolName: turn.tool, content: [{ type: "text", text: turn.result }],
        isError: false, durationMs: 400, timestamp: Date.parse(rts),
      } });
    }
    if (turn.assistant) push({ type: "message", timestamp: ts, message: {
      role: "assistant", content: [{ type: "text", text: turn.assistant }],
      api: "faux", provider: "faux", model: s.model, stopReason: "stop", timestamp: ms,
      usage: { input: 2400, output: 320, cacheRead: 0, cacheWrite: 0, totalTokens: 2720, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    } });
  }
  const file = `${new Date(lines[0].timestamp).toISOString().replace(/[:.]/g, "-")}_${s.id}.jsonl`;
  return { file, body: `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`, mtimeSec: Math.floor(end / 1000) };
}

console.log("==> session store: synthetic fixtures only");
sh(`rm -rf ${STORE}/* && mkdir -p ${SESSION_DIR}`);
for (const s of manifest.sessions) {
  const { file, body, mtimeSec } = render(s);
  sh(`cat > '${SESSION_DIR}/${file}' && touch -d @${mtimeSec} '${SESSION_DIR}/${file}'`, { input: body });
  console.log(`  + ${s.name.padEnd(24)} ${String(Math.round(s.ageMs / 60000)).padStart(6)} min old`);
}
sh(`chown -R pi:pi ${STORE} 2>/dev/null || true`);

// ── 2. sample-git history with pinned dates ─────────────────────────────

const at = (offsetMs) => `@${Math.floor((anchor - offsetMs) / 1000)} +0000`;
const commit = (msg, offsetMs) =>
  `GIT_AUTHOR_DATE='${at(offsetMs)}' GIT_COMMITTER_DATE='${at(offsetMs)}' ` +
  `git -c user.email=dev@example.com -c user.name='Sample Dev' commit -q -m '${msg}'`;

console.log("==> re-creating sample-git history (pinned dates)");
const branch = sh(`cd ${FIX} && git symbolic-ref --short HEAD 2>/dev/null || echo main`).trim() || "main";
sh(`cd ${FIX} && rm -rf .git && git init -q -b '${branch}' && git add -A && ${commit("Initial fixture commit", 20 * DAY)}`);
const src = execFileSync("tar", ["--no-xattrs", "-cf", "-", "-C", join(HERE, "fixtures", "sample-git-src"), "src", "package.json", "tsconfig.json", "AGENTS.md", ".pi"]);
sh(`tar -xf - -C ${FIX}`, { input: src });
sh(`cd ${FIX} && git add -A src package.json tsconfig.json AGENTS.md && ${commit("Add session store, formatters and unit tests", 2 * DAY)}`);

console.log("==> OpenSpec board");
execFileSync(process.execPath, [join(HERE, "board.mjs"), "--port", PORT], { stdio: "inherit" });
sh(`cd ${FIX} && git add openspec && ${commit("Populate OpenSpec board: 4 groups, 11 changes", DAY)}`);

console.log("==> plugin surfaces (automations + goals)");
execFileSync(process.execPath, [join(HERE, "plugins.mjs"), "--port", PORT], { stdio: "inherit" });

console.log("==> uncommitted change set");
const dirty = execFileSync("tar", ["--no-xattrs", "-cf", "-", "-C", join(HERE, "fixtures", "sample-git-dirty"), "src"]);
sh(`tar -xf - -C ${FIX}`, { input: dirty });
sh(`cd ${FIX} && printf '\\n## Development\\n\\nRun \`npm test\` before pushing.\\n' >> README.md && git status --short`);

// ── 5. restart the server process ───────────────────────────────────────

console.log("==> restarting the server process");
await fetch(`http://127.0.0.1:${PORT}/api/restart`, { method: "POST" }).catch(() => {});
let healthy = false;
for (let i = 0; i < 60 && !healthy; i++) {
  await new Promise((r) => setTimeout(r, 2000));
  healthy = await fetch(`http://127.0.0.1:${PORT}/api/health`).then((r) => r.ok).catch(() => false);
}
if (!healthy) throw new Error("seed: server did not come back healthy after /api/restart");

mkdirSync(join(HERE, ".harness"), { recursive: true });
writeFileSync(join(HERE, ".harness", "anchor.json"), `${JSON.stringify({ anchor })}\n`);
console.log("seed complete");
