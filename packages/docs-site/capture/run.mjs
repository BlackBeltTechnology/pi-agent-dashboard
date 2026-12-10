#!/usr/bin/env node
/**
 * Docs frame capture entry point (`pnpm --filter ./packages/docs-site capture`).
 *
 * Plans the run (capture/plan.ts): one FRESH dedicated docker harness per seed
 * profile (its still targets) and per walk. For each boot: start the harness from
 * capture/.harness/ (test-up.sh derives project, ports and state from $PWD) with the
 * profile's env + plugin enablement, seed it with `seed.mjs --profile`, verify the
 * plugins its targets need are active (one container restart if not), run the
 * Playwright recorder, then tear that harness down — also on failure. A launcher
 * refusal exits non-zero and seeds nothing. After every boot succeeds the merged
 * staging tree is checked (check-frames) and promoted to packages/docs-site/frames;
 * `CAPTURE_ONLY=name,name` narrows the plan and never promotes.
 * `--promote-only` skips the harness: it re-applies the current `scrubFrame` to the last staged run
 * (`capture/.staging/frames` + `capture/out/boot-*.json`, scrub is idempotent) and re-runs the
 * check + promotion — for a scrub/check rule change that must not cost another full capture.
 *
 * `--set welcome` (`capture:welcome`): the same harness/seed/recorder records the welcome tutorial's shot manifest
 * (`packages/welcome/capture/shots.manifest.ts`) as light + dark WebP stills instead of HTML frames and promotes
 * them to `packages/server/welcome/shots/en` (`CAPTURE_STILLS_OUT`) once every id × theme passed `promoteStills`.
 *
 * See change: add-public-docs-animated-tutorials (design D3, D14); add-end-user-docs (Decision 4); add-welcome-tutorial.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG = join(HERE, "..");
const REPO = join(PKG, "..", "..");
const OUT = join(HERE, "out");
const setIdx = process.argv.indexOf("--set");
const SET = (setIdx === -1 ? process.env.CAPTURE_SET : process.argv[setIdx + 1]) ?? "docs";
if (SET !== "docs" && SET !== "welcome") {
  console.error(`capture: unknown --set ${SET} (docs | welcome)`);
  process.exit(2);
}
const WELCOME = SET === "welcome";
const STAGING = join(HERE, ".staging", WELCOME ? "stills" : "frames");

// lib.ts / plan.ts / registry are TypeScript; node strips the types natively.
const lib = await import(join(HERE, "lib.ts"));
const { planCapture, profileDefs } = await import(join(HERE, "plan.ts"));
const { REGISTRY: DOCS_REGISTRY } = await import(join(PKG, "src", "docs-registry.ts"));
const welcomeShots = WELCOME ? (await import(join(REPO, "packages", "welcome", "capture", "shots.manifest.ts"))).SHOTS : [];
/** The welcome set is one pseudo-feature: the planner, plugin gate and MISSING rows work on it unchanged. */
const REGISTRY = WELCOME ? [{ id: "welcome", title: "Welcome tutorial", category: "getting-started", specs: [], blurb: "", shots: welcomeShots }] : DOCS_REGISTRY;
const { checkFrames } = await import(join(PKG, "scripts", "check-frames.mjs"));

const fixture = JSON.parse(readFileSync(join(HERE, "fixtures", "plugins.json"), "utf8"));
const profiles = profileDefs(fixture);
const PROMOTE_ONLY = process.argv.includes("--promote-only");
if (PROMOTE_ONLY && WELCOME) {
  console.error("capture: --promote-only applies to the docs frames only");
  process.exit(2);
}
const only = PROMOTE_ONLY ? undefined : process.env.CAPTURE_ONLY?.split(",").filter(Boolean);
const plan = planCapture(REGISTRY, profiles, only);
if (!PROMOTE_ONLY && plan.boots.length === 0) {
  console.error(`capture: nothing to capture${only ? ` (CAPTURE_ONLY=${only.join(",")} matched no target)` : ""}`);
  process.exit(1);
}

/** Plugin package directory → manifest id (the key `config.json#plugins` uses). */
function pluginId(pkg) {
  const json = JSON.parse(readFileSync(join(REPO, "packages", pkg, "package.json"), "utf8"));
  return json["pi-dashboard-plugin"].id;
}

if (!PROMOTE_ONLY) {
  rmSync(join(HERE, ".staging"), { recursive: true, force: true });
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(STAGING, { recursive: true });
  mkdirSync(OUT, { recursive: true });
  // `--promote-only` must never promote a CAPTURE_ONLY partial tree over the full `frames/`.
  writeFileSync(join(OUT, "run.json"), `${JSON.stringify({ only: only ?? null, set: SET })}\n`);
} else {
  const last = existsSync(join(OUT, "run.json")) ? JSON.parse(readFileSync(join(OUT, "run.json"), "utf8")) : null;
  if (!last || last.only || last.set === "welcome") {
    console.error(`capture: --promote-only refused: the last staged run ${last ? (last.set === "welcome" ? "was the welcome set" : `was partial (CAPTURE_ONLY=${last.only.join(",")})`) : "is unknown (no capture/out/run.json)"}. Run a full capture first.`);
    process.exit(1);
  }
}

const profileOf = (boot) => profiles.find((p) => p.id === boot.profile);
const bootEnv = (boot) => {
  const p = profileOf(boot);
  return { ...p.env, PI_E2E_PLUGINS_ENABLED: p.enable.map(pluginId).join(",") };
};
const invFor = (boot) => lib.launcherInvocation(PKG, process.env, bootEnv(boot));
const runIn = (inv, argv, opts = {}) => spawnSync(argv[0], argv.slice(1), { cwd: inv.cwd, env: inv.env, encoding: "utf8", ...opts });
const port = (inv) => JSON.parse(readFileSync(inv.stateFile, "utf8")).dashboardPort;
const containerFor = (p) => execFileSync("docker", ["ps", "--filter", `publish=${p}`, "--format", "{{.Names}}"], { encoding: "utf8" }).trim().split("\n")[0];
const bootIndex = (boot) => plan.boots.indexOf(boot) + 1;

async function waitHealthy(p) {
  for (let i = 0; i < 90; i++) {
    if (await fetch(`http://127.0.0.1:${p}/api/health`).then((r) => r.ok).catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`harness on port ${p} never became healthy`);
}

/**
 * Wait until the server answers quickly again. Right after `/api/restart` it is "healthy" but its
 * event loop is still busy loading plugins and polling, and a page load can stall for minutes.
 */
async function waitSettled(p, { quickMs = 600, streak = 6, maxMs = 6 * 60_000 } = {}) {
  const t0 = Date.now();
  let ok = 0;
  while (Date.now() - t0 < maxMs) {
    const t = Date.now();
    const fine = await fetch(`http://127.0.0.1:${p}/api/health`, { signal: AbortSignal.timeout(5_000) }).then((r) => r.ok).catch(() => false);
    ok = fine && Date.now() - t < quickMs ? ok + 1 : 0;
    if (ok >= streak) return;
    await new Promise((r) => setTimeout(r, 1_000));
  }
  throw new Error(`server on port ${p} never settled within ${Math.round(maxMs / 1000)}s`);
}

function seedProfile(inv, boot) {
  const r = runIn(inv, [process.execPath, join(HERE, "seed.mjs"), "--port", String(port(inv)), "--profile", boot.profile], { stdio: "inherit" });
  if (r.status !== 0) throw new Error(`seed failed (${r.status})`);
}

/**
 * Plugin packages the profile enables that the server does not report as loaded. Plugins load a while
 * after `/api/restart` answers healthy, so poll before declaring one inactive.
 */
async function inactivePlugins(inv, boot, waitMs = 90_000) {
  const t0 = Date.now();
  for (;;) {
    const body = await fetch(`http://127.0.0.1:${port(inv)}/api/plugins`).then((r) => r.json()).catch(() => ({ plugins: [] }));
    const loaded = new Set((body.plugins ?? []).filter((x) => x.status?.loaded).map((x) => x.id));
    const inactive = profileOf(boot).enable.filter((pkg) => !loaded.has(pluginId(pkg)));
    if (inactive.length === 0 || Date.now() - t0 >= waitMs) return inactive;
    await new Promise((r) => setTimeout(r, 3_000));
  }
}

const inactiveByBoot = new Map();

const result = PROMOTE_ONLY ? { status: 0, message: "promote-only: re-checking the last staged run" } : await lib.orchestrate({
  up: (boot) => {
    const inv = invFor(boot);
    mkdirSync(inv.cwd, { recursive: true });
    const r = runIn(inv, inv.up, { stdio: ["ignore", "inherit", "pipe"] });
    if (r.stderr) process.stderr.write(r.stderr);
    return { status: r.status ?? 1, output: r.stderr ?? "" };
  },
  seed: async (boot) => {
    const inv = invFor(boot);
    seedProfile(inv, boot);
    const gate = await lib.ensurePluginsActive({
      inactive: () => inactivePlugins(inv, boot),
      restartContainer: async () => {
        console.log("  plugin(s) inactive after /api/restart — restarting the container once");
        execFileSync("docker", ["restart", containerFor(port(inv))], { stdio: "inherit" });
        await waitHealthy(port(inv));
        seedProfile(inv, boot); // the entrypoint rebuilds fixtures and pi state on every boot
      },
    });
    inactiveByBoot.set(boot, gate.inactive);
    await waitSettled(port(inv));
  },
  capture: (boot) => {
    const inv = invFor(boot);
    const idx = bootIndex(boot);
    const inactive = inactiveByBoot.get(boot) ?? [];
    const missing = lib.pluginMissingRows(REGISTRY, inactive);
    const skip = new Set(missing.map((m) => m.name));
    const targets = boot.targets.filter((t) => !skip.has(t.name));
    const bootFile = join(OUT, `boot-${idx}.in.json`);
    writeFileSync(bootFile, `${JSON.stringify({ ...boot, set: SET, targets, secretsFile: join(OUT, `secrets-${idx}.json`), missing })}\n`);
    const pw = join(dirname(createRequire(join(REPO, "package.json")).resolve("@playwright/test/package.json")), "cli.js");
    const r = spawnSync(process.execPath, [pw, "test", "--config", join(HERE, "playwright.config.ts")], {
      cwd: REPO,
      env: { ...inv.env, PW_E2E_PORT: String(port(inv)), CAPTURE_BOOT_FILE: bootFile, CAPTURE_BOOT_INDEX: String(idx), CAPTURE_STAGING: join(HERE, ".staging", "frames"), CAPTURE_STILLS: STAGING, CAPTURE_OUT: OUT },
      stdio: "inherit",
      // A wedged page must not hang the run: kill the recorder, record the boot as failed, tear down.
      timeout: 30 * 60 * 1000,
      killSignal: "SIGKILL",
    });
    return missing.length > 0 ? r.status || 1 : r.status ?? 1;
  },
  down: (boot) => { const inv = invFor(boot); runIn(inv, inv.down, { stdio: "inherit" }); },
}, plan);

console.log(`capture: ${result.message}`);
if (result.status !== 0 || only) {
  if (only) console.log(`  CAPTURE_ONLY: staged in ${STAGING}, not promoted`);
  process.exit(result.status);
}

if (WELCOME) {
  const outDir = process.env.CAPTURE_STILLS_OUT ?? join(REPO, "packages", "server", "welcome", "shots", "en");
  const done = lib.promoteStills({ stagingDir: STAGING, outDir, ids: welcomeShots.map((t) => t.name) });
  if (!done.promoted) {
    console.error(`capture: welcome stills check failed — ${outDir} left untouched\n  ${done.errors.join("\n  ")}`);
    process.exit(1);
  }
  console.log(`capture: ${welcomeShots.length} welcome shots (light + dark) promoted → ${outDir}`);
  process.exit(0);
}

// ── Merge the per-boot manifest pieces, check, promote ──────────────────
if (PROMOTE_ONLY) {
  const { scrubFrame } = await import(join(HERE, "scrub.ts"));
  let n = 0;
  const walkHtml = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const f = join(dir, e.name);
      if (e.isDirectory()) walkHtml(f);
      else if (e.name.endsWith(".html")) {
        const before = readFileSync(f, "utf8");
        const after = scrubFrame(before, {});
        if (after !== before) { writeFileSync(f, after); n++; }
      }
    }
  };
  walkHtml(STAGING);
  console.log(`capture: re-scrubbed ${n} staged frame(s)`);
}
const pieces = readdirSync(OUT)
  .filter((f) => /^boot-\d+\.json$/.test(f))
  .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]))
  .map((f) => JSON.parse(readFileSync(join(OUT, f), "utf8")).targets);
const staged = lib.mergeBootManifests(pieces);

/** Exact secret values of this run (never committed): fail when any reaches a frame. */
function secretLeaks(dir, manifest) {
  const secrets = readdirSync(OUT).filter((f) => /^secrets-\d+\.json$/.test(f))
    .flatMap((f) => JSON.parse(readFileSync(join(OUT, f), "utf8")).filter((s) => typeof s === "string" && s.length >= 8));
  const errors = [];
  for (const rel of Object.keys(manifest.files)) {
    if (!/\.(?:html|css)$/.test(rel)) continue;
    const text = readFileSync(join(dir, rel), "utf8");
    for (const s of secrets) if (text.includes(s)) errors.push(`${rel}: contains a secret value of this run`);
  }
  return errors;
}

const liveDir = join(PKG, "frames");
const promoted = lib.promoteStaged({
  stagingDir: STAGING,
  stagedManifest: staged,
  liveDir,
  liveManifestPath: join(liveDir, "manifest.json"),
  check: (dir, manifest) => [...checkFrames({ dir, manifest }), ...secretLeaks(dir, manifest)],
});
if (!promoted.promoted) {
  console.error(`capture: frame check failed on the staged tree — frames/ left untouched\n  ${promoted.errors.join("\n  ")}`);
  process.exit(1);
}
console.log(`capture: ${Object.keys(staged.targets).length} targets promoted → packages/docs-site/frames`);

// Inventory gaps are a report here, never a failure (design D4).
if (existsSync(join(PKG, "scripts", "check-inventory.mjs"))) {
  spawnSync(join(REPO, "node_modules", ".bin", "tsx"), [join(PKG, "scripts", "check-inventory.mjs")], { cwd: PKG, stdio: "inherit" });
}
