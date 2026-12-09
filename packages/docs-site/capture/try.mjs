#!/usr/bin/env node
/**
 * Record registry STILL targets against an ALREADY RUNNING, seeded harness (no boot, no promote).
 * For authors iterating on new targets: `capture` boots a fresh harness per profile (minutes);
 * this runs in seconds against one you keep up.
 *
 *   node capture/try.mjs --port <dashboardPort> name[,name...] [--out <dir>]
 *
 * Boot a reusable harness once (from packages/docs-site/capture/.harness, see docs/docs-site-recordings.md):
 *   PI_E2E_SEED=1 PI_E2E_PLUGINS_ENABLED=<ids> docker/test-up.sh -d --build
 *   node capture/seed.mjs --port <port> --profile default
 *
 * Only `default`-profile still targets are tried (walks and first-run profiles need `capture`).
 * Output: a per-target OK / MISSING table. `--out` (default `/tmp/docs-try-<pid>`) gets `ok-<name>-<viewport>.png`
 * (a plain screenshot to eyeball), `missing-<name>-<viewport>.png` and `boot-1.progress.log`; frames land in `<out>/frames`.
 * See change: add-public-docs-animated-tutorials.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG = join(HERE, "..");
const REPO = join(PKG, "..", "..");

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};
const port = flag("--port") ?? process.env.PW_E2E_PORT;
const outDir = flag("--out") ?? join("/tmp", `docs-try-${process.pid}`);
const names = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--port" && args[i - 1] !== "--out").join(",").split(",").filter(Boolean);
if (!port || names.length === 0) {
  console.error("usage: node capture/try.mjs --port <dashboardPort> name[,name...] [--out <dir>]");
  process.exit(2);
}

const { planCapture, profileDefs } = await import(join(HERE, "plan.ts"));
const { REGISTRY } = await import(join(PKG, "src", "docs-registry.ts"));
const fixture = JSON.parse(readFileSync(join(HERE, "fixtures", "plugins.json"), "utf8"));
const plan = planCapture(REGISTRY, profileDefs(fixture), names);
const boot = plan.boots.find((b) => b.kind === "profile" && b.profile === "default");
const skipped = plan.boots.filter((b) => b !== boot).flatMap((b) => b.targets.map((t) => `${t.name} (${b.kind} ${b.profile})`));
if (skipped.length) console.log(`skipped (need \`capture\`): ${skipped.join(", ")}`);
const unknown = names.filter((n) => !plan.boots.some((b) => b.targets.some((t) => t.name === n)));
if (unknown.length) console.log(`not in the registry: ${unknown.join(", ")}`);
if (!boot) {
  console.error("nothing to try");
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
const bootFile = join(outDir, "boot-1.in.json");
writeFileSync(bootFile, `${JSON.stringify({ ...boot, secretsFile: join(outDir, "secrets-1.json") })}\n`);
const pw = join(dirname(createRequire(join(REPO, "package.json")).resolve("@playwright/test/package.json")), "cli.js");
const r = spawnSync(process.execPath, [pw, "test", "--config", join(HERE, "playwright.config.ts")], {
  cwd: REPO,
  env: { ...process.env, PW_E2E_PORT: String(port), CAPTURE_BOOT_FILE: bootFile, CAPTURE_BOOT_INDEX: "1", CAPTURE_STAGING: join(outDir, "frames"), CAPTURE_OUT: outDir, CAPTURE_SHOTS: "1" },
  stdio: ["ignore", "inherit", "inherit"],
  timeout: 20 * 60 * 1000,
  killSignal: "SIGKILL",
});

let rows = [];
try {
  rows = JSON.parse(readFileSync(join(outDir, "boot-1.json"), "utf8")).rows;
} catch {
  console.error(`no result written (see ${outDir}/boot-1.progress.log)`);
  process.exit(1);
}
console.log(`\n${rows.map((x) => `${x.status === "ok" ? "OK     " : "MISSING"} ${x.viewport.padEnd(7)} ${x.name}${x.reason ? ` — ${x.reason}` : ""}`).join("\n")}`);
console.log(`\nout: ${outDir}`);
process.exit(rows.every((x) => x.status === "ok") && (r.status ?? 1) === 0 ? 0 : 1);
