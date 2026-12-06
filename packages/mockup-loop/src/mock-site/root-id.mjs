// @ts-check
// ONE identity for a project root, shared by the serve module, the generated-config writer and the Vite plugin:
// `rootId = sha256(realpath(root))[0:16]`. A symlinked and a real path therefore give one id. The per-root optimizer
// cache dir and the per-site proof files live under `<root>/node_modules/.vite-mock-site/<rootId>/`.
// See change: harden-mock-site-lifecycle (design D1, D2, D6).

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

/** Generated configs + the per-root cache dirs live here (kept equal to `GENERATED_DIR` in env.mjs, which imports it from here). */
export const GENERATED_ROOT_DIR = path.join("node_modules", ".vite-mock-site");

/** @param {string} root */
function realRoot(root) {
  const abs = path.resolve(root);
  try { return fs.realpathSync(abs); } catch { return abs; }
}

/** 16 hex chars of sha256 over the real path. @param {string} root */
export function rootIdOf(root) {
  return createHash("sha256").update(realRoot(root)).digest("hex").slice(0, 16);
}

/** `<root>/node_modules/.vite-mock-site/<rootId>/` — the optimizer cache, proof files and start lock of one root. @param {string} root */
export function cacheDirOf(root) {
  return path.join(path.resolve(root), GENERATED_ROOT_DIR, rootIdOf(root));
}

/**
 * @typedef {{ pid: number, port: number, startedAt: number, base: string, lan: boolean }} SiteProof
 * The proof file `site-<port>.json` the plugin writes at listen time.
 */

/** @param {number} pid */
export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return /** @type {NodeJS.ErrnoException} */ (e)?.code === "EPERM"; }
}

/**
 * The root's proof files whose `pid` is alive; a file with a dead pid (SIGKILL leftover) is ignored and deleted best-effort.
 * @param {string} root
 * @returns {SiteProof[]}
 */
export function readProofs(root) {
  const dir = cacheDirOf(root);
  /** @type {SiteProof[]} */
  const out = [];
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return out; }
  for (const n of names) {
    if (!/^site-\d+\.json$/.test(n)) continue;
    const file = path.join(dir, n);
    try {
      const raw = fs.readFileSync(file, "utf8");
      const p = JSON.parse(raw);
      if (!Number.isInteger(p?.port) || !Number.isInteger(p?.pid) || typeof p?.base !== "string") throw new Error("shape");
      if (pidAlive(p.pid)) out.push({ pid: p.pid, port: p.port, startedAt: Number(p.startedAt) || 0, base: p.base, lan: p.lan === true });
      // Delete only the very record that was judged dead: a new site may have replaced it since it was read.
      else if (fs.readFileSync(file, "utf8") === raw) fs.rmSync(file, { force: true });
    } catch { /* unreadable or half-written: leave it for the next read */ }
  }
  return out;
}

/** @param {string} root @param {number} port */
export function removeProof(root, port) {
  try { fs.rmSync(path.join(cacheDirOf(root), `site-${port}.json`), { force: true }); } catch { /* best-effort */ }
}
