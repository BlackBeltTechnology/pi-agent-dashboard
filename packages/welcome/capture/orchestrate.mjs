#!/usr/bin/env node
/**
 * One-command welcome screenshot capture on a DEDICATED docker test harness (the same lifecycle the docs-site
 * capture uses, reused through its `launcherInvocation`):
 *
 *   npm run capture:welcome:harness -- [--out <dir>] [--langs en,hu|all] [--modes light,dark] [--only id,id] [--summary <file>]
 *
 *   1. `docker/test-up.sh -d --build` from `packages/welcome/capture/.harness/` (project, ports and state derive
 *      from that directory, so the e2e suite's harness is never touched), plugins enabled before boot;
 *   2. wait healthy, `seed-welcome.mjs` (docs-site fixture seed + welcome extras), wait until the server answers
 *      quickly again;
 *   3. `run.ts` with the port from the harness state file (`dashboardPort`, never hardcoded) and the seed's
 *      clock anchor;
 *   4. `docker/test-down.sh`, ALWAYS (also on failure).
 *
 * Exit code = the capture's (0 ok, 1 some shot failed, 3 no browser driver, 2 usage); a refused harness launch or a
 * failed seed exits non-zero before anything is captured. Every other argument is passed to `run.ts`.
 * NOT run by `npm test`: it needs docker, ~6–8 min for a cold image build, and 4 GiB of memory.
 *
 * See change: add-welcome-tutorial (tasks 5.4, 5.5, 5.7).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WELCOME_PLUGINS } from "./seed-welcome.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG = join(HERE, "..");
const REPO = join(PKG, "..", "..");
const DOCS_CAPTURE = join(REPO, "packages", "docs-site", "capture");

// lib.ts is TypeScript; node strips the types natively (same as docs-site/capture/run.mjs).
const lib = await import(join(DOCS_CAPTURE, "lib.ts"));

const inv = lib.launcherInvocation(PKG, process.env, { PI_E2E_PLUGINS_ENABLED: WELCOME_PLUGINS.join(",") });
const run = (argv, opts = {}) => spawnSync(argv[0], argv.slice(1), { cwd: inv.cwd, env: inv.env, encoding: "utf8", ...opts });
const port = () => JSON.parse(readFileSync(inv.stateFile, "utf8")).dashboardPort;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitHealthy(p) {
  for (let i = 0; i < 150; i++) {
    if (await fetch(`http://127.0.0.1:${p}/api/health`).then((r) => r.ok).catch(() => false)) return;
    await sleep(2000);
  }
  throw new Error(`harness on port ${p} never became healthy`);
}

/** Wait until the server answers quickly again (right after `/api/restart` it is healthy but still loading plugins). */
async function waitSettled(p, { quickMs = 600, streak = 6, maxMs = 6 * 60_000 } = {}) {
  const t0 = Date.now();
  let ok = 0;
  while (Date.now() - t0 < maxMs) {
    const t = Date.now();
    const fine = await fetch(`http://127.0.0.1:${p}/api/health`, { signal: AbortSignal.timeout(5_000) }).then((r) => r.ok).catch(() => false);
    ok = fine && Date.now() - t < quickMs ? ok + 1 : 0;
    if (ok >= streak) return;
    await sleep(1_000);
  }
  throw new Error(`server on port ${p} never settled within ${Math.round(maxMs / 1000)}s`);
}

mkdirSync(inv.cwd, { recursive: true });
let status = 1;
try {
  console.log("==> starting the dedicated welcome harness");
  const up = run(inv.up, { stdio: ["ignore", "inherit", "pipe"] });
  if (up.stderr) process.stderr.write(up.stderr);
  if (up.status !== 0) throw new Error(`harness launch refused (${up.status}): ${(up.stderr ?? "").trim()}`);
  const p = port();
  await waitHealthy(p);

  console.log("==> seeding the fixture HOME");
  const seed = run([process.execPath, join(HERE, "seed-welcome.mjs"), "--port", String(p)], { stdio: "inherit" });
  if (seed.status !== 0) throw new Error(`seed failed (${seed.status})`);
  await waitSettled(p);

  // The docs seed leaves the clock anchor next to its own harness dir; the browser clock is frozen at it.
  const anchorFile = join(DOCS_CAPTURE, ".harness", "anchor.json");
  const anchor = existsSync(anchorFile) ? JSON.parse(readFileSync(anchorFile, "utf8")).anchor : undefined;

  console.log("==> capturing");
  const tsx = join(REPO, "node_modules", ".bin", "tsx");
  const args = [join(HERE, "run.ts"), "--port", String(p), ...(anchor ? ["--anchor", String(anchor)] : []), ...process.argv.slice(2)];
  status = spawnSync(tsx, args, { cwd: REPO, env: inv.env, stdio: "inherit", timeout: 30 * 60 * 1000, killSignal: "SIGKILL" }).status ?? 1;
} catch (e) {
  console.error(`capture:welcome:harness: ${e instanceof Error ? e.message : e}`);
} finally {
  console.log("==> tearing the harness down");
  run(inv.down, { stdio: "inherit" });
}
process.exit(status);
