#!/usr/bin/env node
/**
 * Measure live `/ws` traffic of a browser that opened up to N sessions
 * (change: reduce-live-stream-bandwidth).
 *
 * Opens one headless socket like a browser tab, subscribes to the most recently
 * active sessions, waits for the replays to settle, then reports for a fixed
 * window: decoded bytes/s, wire bytes/s (TCP `bytesRead`) and `message_update`
 * frames/bytes by sub-type. `--declare` adds a second socket on the same
 * traffic that first sends `visible_transcripts`. Sends only `subscribe` and
 * `visible_transcripts`: no prompt, no `session_view`, nothing else.
 *
 * Usage:
 *   node scripts/measure-live-bandwidth.mjs [--url http://127.0.0.1:8000]
 *     [--sessions 12] [--seconds 30] [--settle 10]
 *     [--declare [id,id]]   second socket; no ids = nothing on screen
 *     [--no-deflate]        do not offer permessage-deflate
 *
 * Auth: on the dashboard's own host the script proves the local token, so dial the
 * 127.0.0.1 literal and run it THERE for a remote server. Elsewhere set
 * PI_DASHBOARD_TOKEN, sent as a bearer token to mint the single-use ws ticket.
 */
import { createRequire } from "node:module";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";

const serverRequire = createRequire(new URL("../packages/server/package.json", import.meta.url));
const { WebSocket } = serverRequire("ws");
const jiti = serverRequire("jiti")(import.meta.filename, { interopDefault: true });
const { proofHeaders } = jiti("../packages/extension/.pi/skills/pi-dashboard/scripts/local-proof.ts");

const args = process.argv.slice(2);
// `--declare` takes an OPTIONAL value, which parseArgs cannot express.
const declareAt = args.indexOf("--declare");
let declared;
if (declareAt !== -1) {
  const next = args[declareAt + 1];
  const hasIds = next !== undefined && !next.startsWith("--");
  declared = hasIds ? next.split(",") : [];
  args.splice(declareAt, hasIds ? 2 : 1);
}
const { values } = parseArgs({
  args,
  options: {
    url: { type: "string", default: "http://127.0.0.1:8000" },
    sessions: { type: "string", default: "12" },
    seconds: { type: "string", default: "30" },
    settle: { type: "string", default: "10" },
    "no-deflate": { type: "boolean", default: false },
  },
});
const base = new URL(values.url);
const maxSessions = Number(values.sessions);
const seconds = Number(values.seconds);
const settleMs = Number(values.settle) * 1000;
const token = process.env.PI_DASHBOARD_TOKEN;

/** Mint a single-use ws ticket: bearer token when given, else proof of the local dashboard token. */
async function wsUrl() {
  const mintUrl = new URL("/api/ws-ticket", base).href;
  const auth = token ? { authorization: `Bearer ${token}` } : proofHeaders("POST", mintUrl);
  const res = await fetch(mintUrl, {
    method: "POST",
    headers: { "content-type": "application/json", ...auth },
    body: JSON.stringify({ scope: "browser" }),
  });
  if (!res.ok) throw new Error(`ws ticket refused: ${res.status} ${await res.text()}`);
  const url = new URL("/ws", base);
  url.protocol = base.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set("ticket", (await res.json()).data.ticket);
  return url;
}

function updateSubType(event) {
  const type = event?.data?.assistantMessageEvent?.type;
  return typeof type === "string" ? type : `(${event?.data?.message?.role ?? "none"})`;
}

/** One headless tab. `sample()` resolves with the counters of the window. */
async function openTab(label, visible) {
  const ws = new WebSocket(await wsUrl(), { perMessageDeflate: !values["no-deflate"], maxPayload: 0 });
  let counters = null;
  /** Subscribed sessions whose replay has not ended yet. */
  const replaying = new Set();
  let snapshot;
  const gotSnapshot = new Promise((resolve) => (snapshot = resolve));
  ws.on("message", (raw) => {
    if (counters) counters.decoded += raw.length;
    const msg = JSON.parse(raw.toString());
    if (msg.type === "sessions_snapshot") snapshot(msg.sessions);
    if (msg.type === "event_replay" && msg.isLast) replaying.delete(msg.sessionId);
    if (!counters) return;
    counters.frames++;
    if (msg.type !== "event") return;
    counters.eventBytes += raw.length;
    if (msg.event?.eventType !== "message_update") return;
    const key = updateSubType(msg.event);
    const row = (counters.updates[key] ??= { frames: 0, bytes: 0, sessions: new Set() });
    row.frames++;
    row.bytes += raw.length;
    row.sessions.add(msg.sessionId);
  });
  let closed = false;
  ws.on("close", (code) => {
    closed = true;
    if (code !== 1000) console.error(`${label}: socket closed, code ${code}`);
  });
  await new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  if (visible) ws.send(JSON.stringify({ type: "visible_transcripts", sessionIds: visible }));
  return {
    label,
    extensions: ws.extensions || "none",
    sessions: () => gotSnapshot,
    subscribe(id) {
      replaying.add(id);
      ws.send(JSON.stringify({ type: "subscribe", sessionId: id }));
    },
    pendingReplays: () => replaying.size,
    start() {
      counters = { decoded: 0, frames: 0, eventBytes: 0, updates: {} };
      counters.wireStart = ws._socket.bytesRead;
    },
    stop() {
      if (closed) throw new Error(`${label}: socket closed during the measurement`);
      const result = { ...counters, wire: ws._socket.bytesRead - counters.wireStart };
      counters = null;
      ws.close(1000);
      return result;
    },
  };
}

const kbps = (bytes) => `${(bytes / seconds / 1000).toFixed(1)} kB/s`;

function report(tab, r) {
  console.log(`\n${tab.label}  (compression: ${tab.extensions})`);
  console.log(`  decoded ${kbps(r.decoded)}   wire ${kbps(r.wire)}   wire/decoded ${(r.wire / (r.decoded || 1)).toFixed(2)}`);
  console.log(`  frames ${r.frames}   event bytes ${kbps(r.eventBytes)}`);
  const rows = Object.entries(r.updates).sort((a, b) => b[1].bytes - a[1].bytes);
  for (const [type, row] of rows) {
    const avg = (row.bytes / row.frames / 1000).toFixed(1);
    console.log(`  message_update ${type.padEnd(16)} ${String(row.frames).padStart(6)} frames  ${kbps(row.bytes).padStart(12)}  avg ${avg} kB  sessions ${row.sessions.size}`);
  }
}

const tabs = [await openTab("undeclared")];
if (declared) tabs.push(await openTab(`declared [${declared.join(", ")}]`, declared));
const all = await tabs[0].sessions();
const ids = all
  .filter((s) => s.status !== "ended")
  .sort((a, b) => (b.lastActivityAt ?? b.startedAt ?? 0) - (a.lastActivityAt ?? a.startedAt ?? 0))
  .slice(0, maxSessions)
  .map((s) => s.id);
console.log(`${base.origin}: ${ids.length} sessions opened, settle ${settleMs / 1000} s, window ${seconds} s`);
for (const tab of tabs) for (const id of ids) tab.subscribe(id);
// Replay frames are not live traffic: settle only once every replay ended.
const deadline = Date.now() + 120_000;
while (tabs.some((tab) => tab.pendingReplays() > 0)) {
  if (Date.now() > deadline) throw new Error("replays did not finish within 120 s");
  await sleep(200);
}
await sleep(settleMs);
for (const tab of tabs) tab.start();
await sleep(seconds * 1000);
const results = tabs.map((tab) => tab.stop());
tabs.forEach((tab, i) => report(tab, results[i]));
if (results.length === 2) {
  const saved = 1 - results[1].decoded / (results[0].decoded || 1);
  console.log(`\ndeclared vs undeclared: ${(saved * 100).toFixed(1)}% fewer decoded bytes`);
}
process.exit(0);
