// @ts-check
// `<mockDir>/load.json` — the load-budget record `mock-check <id>` writes and
// `mock-decide accept` requires: { budget, documents, pass, at, hash, files }.
// `hash` covers every file in the mock dir except decision.json / load.json, by
// path relative to the mock dir (so a moved, unchanged mock keeps its record).
// Atomic write, never through a symlink. See change: mock-site-load-budget (D4, D5).
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

const LOAD_FILE = "load.json";
/** Never hashed: the decision, the record itself, and transient atomic-write temps (`.<name>.tmp-<pid>…`). */
const skip = (/** @type {string} */ rel) => rel === "decision.json" || rel === LOAD_FILE || /(^|\/)\..*\.tmp-/.test(rel);

/**
 * SHA-256 (first 16 hex) over the regular files of a mock dir, sorted by relative path.
 * @param {string} dir @returns {{ hash: string, files: string[] }}
 */
export function hashMockDir(dir) {
  /** @type {string[]} */
  const files = [];
  const walk = (/** @type {string} */ rel) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(r);
      else if ((e.isFile() || e.isSymbolicLink()) && !skip(r)) files.push(r);
    }
  };
  walk("");
  files.sort();
  const h = createHash("sha256");
  for (const f of files) {
    const p = path.join(dir, f);
    // A symlink counts by its target, so retargeting it makes the record stale.
    const body = fs.lstatSync(p).isSymbolicLink() ? `symlink:${fs.readlinkSync(p)}` : fs.readFileSync(p);
    h.update(f).update("\0").update(body).update("\0");
  }
  return { hash: h.digest("hex").slice(0, 16), files };
}

let seq = 0;
/**
 * Write `<dir>/load.json` atomically (temp + rename); refuses a symlinked record.
 * @param {string} dir
 * @param {{ budget: { requests: number, ms: number }, documents: { doc: string, requests: number, ms: number, pass: boolean }[], pass: boolean }} r
 */
export function writeLoadRecord(dir, r) {
  const file = path.join(dir, LOAD_FILE);
  for (const p of [dir, file]) if (fs.lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`refusing symlink: ${p}`);
  const rec = { ...r, at: new Date().toISOString(), ...hashMockDir(dir) };
  const tmp = path.join(dir, `.${LOAD_FILE}.tmp-${process.pid}-${++seq}`);
  try {
    fs.writeFileSync(tmp, JSON.stringify(rec, null, 2) + "\n", { flag: "wx" });
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  return rec;
}

/**
 * Why the mock's load record does not allow an accept, or null when it is a current pass.
 * @param {string} dir @returns {string | null}
 */
export function loadRecordProblem(dir) {
  const file = path.join(dir, LOAD_FILE);
  const st = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!st) return "no load check yet";
  if (!st.isFile()) return "load.json is not a regular file";
  let rec;
  try { rec = JSON.parse(fs.readFileSync(file, "utf8")); } catch { return "load.json is unreadable"; }
  if (rec?.pass !== true) return "load check failed";
  if (rec.hash !== hashMockDir(dir).hash) return "load check is stale (the mock changed since)";
  return null;
}
