// @ts-check
// Best-effort, read-only "who listens on this port" lookup for error messages (never for decisions).
// Fixed argv, no shell, numeric port, 1 s timeout. macOS/Linux: `lsof`, falling back to `ss`; Windows: `netstat -ano`
// parsed BY COLUMN (never by the localized state text) + `tasklist`. Any failure degrades to "owner unknown".
// `mockup-loop` is published standalone and cannot import a host's shared port-holder helper.
// See change: harden-mock-site-lifecycle (design D3).

import { execFile } from "node:child_process";

const OWNER_LOOKUP_TIMEOUT_MS = 1000;

/**
 * Default exec: fixed argv, no shell, hard timeout; resolves stdout or null on any failure.
 * @param {string} file @param {string[]} args @param {number} [timeoutMs]
 * @returns {Promise<string | null>}
 */
export function execText(file, args, timeoutMs = OWNER_LOOKUP_TIMEOUT_MS) {
  return new Promise((resolve) => {
    try {
      execFile(file, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 1 << 20, killSignal: "SIGKILL" }, (err, stdout) => resolve(err ? null : String(stdout)));
    } catch { resolve(null); }
  });
}

/** `lsof -Fpc` output: `p<pid>` then `c<command>` per process. @param {string} text */
function parseLsof(text) {
  let pid; let command;
  for (const line of text.split("\n")) {
    if (line.startsWith("p") && pid === undefined) pid = Number(line.slice(1));
    else if (line.startsWith("c") && command === undefined) command = line.slice(1).trim();
  }
  return Number.isInteger(pid) && /** @type {number} */ (pid) > 0 ? { pid: /** @type {number} */ (pid), command } : null;
}

/** `ss -ltnp` line for a LISTEN socket on `port`: `users:(("node",pid=123,fd=19))`. @param {string} text @param {number} port */
function parseSs(text, port) {
  for (const line of text.split("\n")) {
    const cols = line.trim().split(/\s+/);
    const local = cols.find((c, i) => i >= 3 && /:\d+$/.test(c));
    if (!local?.endsWith(`:${port}`)) continue;
    const m = /\("([^"]*)",pid=(\d+)/.exec(line);
    if (m) return { pid: Number(m[2]), command: m[1] };
  }
  return null;
}

/**
 * `netstat -ano` rows: `<proto> <local> <foreign> [<state>] <pid>`; a listener has a foreign address of `0.0.0.0:0` / `[::]:0` / `*:*`.
 * Columns, not state text, so a localized state ("ABHÖREN") parses the same.
 * @param {string} text @param {number} port
 */
function parseNetstat(text, port) {
  for (const line of text.split("\n")) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 4 || !/^TCP/i.test(cols[0])) continue;
    const [, local, foreign] = cols;
    if (!local.endsWith(`:${port}`) || !/:0$|^\*:\*$/.test(foreign)) continue;
    const pid = Number(cols[cols.length - 1]);
    if (Number.isInteger(pid) && pid > 0) return { pid };
  }
  return null;
}

/** First CSV field of `tasklist /FO CSV /NH`. @param {string} text */
function parseTasklist(text) {
  const m = /^"([^"]+)"/m.exec(text.trim());
  return m ? m[1] : undefined;
}

/** @typedef {(file: string, args: string[], timeoutMs: number) => Promise<string | null>} Exec */

/** @param {number} port @param {Exec} exec */
async function findWindowsOwner(port, exec) {
  const out = await exec("netstat", ["-ano"], OWNER_LOOKUP_TIMEOUT_MS);
  const row = out ? parseNetstat(out, port) : null;
  if (!row) return null;
  const tl = await exec("tasklist", ["/FI", `PID eq ${row.pid}`, "/FO", "CSV", "/NH"], OWNER_LOOKUP_TIMEOUT_MS);
  const command = tl ? parseTasklist(tl) : undefined;
  return command ? { pid: row.pid, command } : { pid: row.pid };
}

/**
 * @param {number} port
 * @param {{ platform?: string, exec?: Exec }} [deps]
 * @returns {Promise<{ pid?: number, command?: string } | null>} null = owner unknown
 */
export async function findPortOwner(port, deps = {}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null; // never reaches exec
  const exec = deps.exec ?? execText;
  if ((deps.platform ?? process.platform) === "win32") return findWindowsOwner(port, exec);
  const lsof = await exec("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-Fpc"], OWNER_LOOKUP_TIMEOUT_MS);
  const a = lsof ? parseLsof(lsof) : null;
  if (a) return a;
  const ss = await exec("ss", ["-ltnp"], OWNER_LOOKUP_TIMEOUT_MS);
  return ss ? parseSs(ss, port) : null;
}

/** "node (pid 123)" / "pid 123" / "owner unknown". @param {{ pid?: number, command?: string } | null} o */
export function describeOwner(o) {
  if (!o || o.pid === undefined) return "owner unknown";
  return o.command ? `${o.command} (pid ${o.pid})` : `pid ${o.pid}`;
}
