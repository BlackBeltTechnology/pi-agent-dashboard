// @ts-check
// `<projectRoot>/node_modules/.vite-mock-site/<rootId>/load/<id>.json` — the load-budget record `mock-check <id>` writes
// and `mock-decide accept` requires: { budget, documents, pass, at, hash, files }. It lives in the per-root mock-site
// build cache, never in the mock dir, so an archived+merged change leaves no gitignored ghost behind.
// `hash` covers every file in the mock dir except decision.json (and atomic-write temps), by path relative to the
// mock dir (so a moved, unchanged mock keeps its record). Atomic write, never through a symlink.
// See change: mock-site-load-budget (D4, D5), move-mock-load-record-to-cache (D1-D3).
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { MOCK_ID_RE } from "./refs.mjs";
import { cacheDirOf, GENERATED_ROOT_DIR } from "./root-id.mjs";

/** Never hashed: the decision and transient atomic-write temps (`.<name>.tmp-<pid>…`). */
const skip = (/** @type {string} */ rel) => rel === "decision.json" || /(^|\/)\..*\.tmp-/.test(rel);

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

/** `<root>/node_modules/.vite-mock-site/<rootId>/load/` — the load records of one root. @param {string} root */
export function loadDir(root) {
  return path.join(cacheDirOf(root), "load");
}

/** `<loadDir>/<id>.json`; throws on an id that is not a mock id (no path traversal). @param {string} root @param {string} id */
export function loadRecordPath(root, id) {
  if (!MOCK_ID_RE.test(id)) throw new Error(`invalid mock id: ${JSON.stringify(id)}`);
  return path.join(loadDir(root), `${id}.json`);
}

/**
 * Throws when `.vite-mock-site`, `<rootId>`, `load` or the record file is a symlink. `<root>/node_modules` itself may be
 * one (test fixtures share the repo's). A missing segment is fine.
 * @param {string} root @param {string} file
 */
function assertNoCacheSymlinks(root, file) {
  for (const p of [path.join(path.resolve(root), GENERATED_ROOT_DIR), cacheDirOf(root), loadDir(root), file]) {
    if (fs.lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`refusing symlink: ${p}`);
  }
}

let seq = 0;
/**
 * Write the mock's load record atomically (temp + rename); refuses a symlinked cache path.
 * @param {string} root project root @param {string} id mock id @param {string} mockDir
 * @param {{ budget: { requests: number, ms: number }, documents: { doc: string, requests: number, ms: number, pass: boolean }[], pass: boolean }} r
 */
export function writeLoadRecord(root, id, mockDir, r) {
  const file = loadRecordPath(root, id);
  if (fs.lstatSync(mockDir, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`refusing symlink: ${mockDir}`);
  assertNoCacheSymlinks(root, file);
  const rec = { ...r, at: new Date().toISOString(), ...hashMockDir(mockDir) };
  fs.mkdirSync(loadDir(root), { recursive: true });
  assertNoCacheSymlinks(root, file);
  const tmp = path.join(loadDir(root), `.${id}.json.tmp-${process.pid}-${++seq}`);
  try {
    fs.writeFileSync(tmp, JSON.stringify(rec, null, 2) + "\n", { flag: "wx" });
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  return rec;
}

/**
 * Why the mock's load record does not allow an accept, or null when it is a current pass. Never throws.
 * @param {string} root @param {string} id @param {string} mockDir @returns {string | null}
 */
export function loadRecordProblem(root, id, mockDir) {
  if (!MOCK_ID_RE.test(id)) return `invalid mock id: ${JSON.stringify(id)}`;
  const file = loadRecordPath(root, id);
  let st;
  try {
    assertNoCacheSymlinks(root, file);
    st = fs.lstatSync(file, { throwIfNoEntry: false });
  } catch (e) {
    const err = /** @type {NodeJS.ErrnoException} */ (e);
    return err.code ? "load record is not readable" : "load record path is a symlink";
  }
  if (!st) return "no load check yet";
  if (!st.isFile()) return "load record is not a regular file";
  let rec;
  try { rec = JSON.parse(fs.readFileSync(file, "utf8")); } catch { return "load record is unreadable"; }
  if (rec?.pass !== true) return "load check failed";
  let current;
  try { current = hashMockDir(mockDir).hash; } catch { return "mock dir is unreadable"; }
  if (rec.hash !== current) return "load check is stale (the mock changed since)";
  return null;
}
