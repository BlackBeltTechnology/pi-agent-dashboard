#!/usr/bin/env node
/**
 * Docs screenshot capture entry point (`pnpm --filter ./packages/docs-site capture`).
 *
 * Boots a DEDICATED docker harness from capture/.harness/ (test-up.sh derives
 * project, ports and state from $PWD), seeds it with synthetic fixtures,
 * captures every registry target, and tears that one instance down — also on
 * failure. A launcher refusal (e.g. capacity) exits non-zero and seeds nothing.
 *
 * See change: add-end-user-docs (design.md Decision 4).
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG = join(HERE, "..");
const REPO = join(PKG, "..", "..");

// lib.ts is TypeScript; load it through the repo's tsx loader.
const { launcherInvocation, orchestrate } = await import(join(HERE, "lib.ts"));

const inv = launcherInvocation(PKG, process.env);
mkdirSync(inv.cwd, { recursive: true });
const run = (argv, opts = {}) => spawnSync(argv[0], argv.slice(1), { cwd: inv.cwd, env: inv.env, encoding: "utf8", ...opts });
const port = () => JSON.parse(readFileSync(inv.stateFile, "utf8")).dashboardPort;

const result = orchestrate({
  up: () => {
    const r = run(inv.up, { stdio: ["ignore", "inherit", "pipe"] });
    if (r.stderr) process.stderr.write(r.stderr);
    return { status: r.status ?? 1, output: r.stderr ?? "" };
  },
  seed: () => {
    const r = run([process.execPath, join(HERE, "seed.mjs"), "--port", String(port())], { stdio: "inherit" });
    if (r.status !== 0) throw new Error(`seed failed (${r.status})`);
  },
  capture: () => {
    const pw = join(dirname(createRequire(join(REPO, "package.json")).resolve("@playwright/test/package.json")), "cli.js");
    const r = spawnSync(process.execPath, [pw, "test", "--config", join(HERE, "playwright.config.ts")], {
      cwd: REPO, env: { ...inv.env, PW_E2E_PORT: String(port()) }, stdio: "inherit",
    });
    return r.status ?? 1;
  },
  down: () => { run(inv.down, { stdio: "inherit" }); },
});
console.log(`capture: ${result.message}`);
process.exit(result.status);
