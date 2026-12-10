#!/usr/bin/env node
/**
 * Fixture HOME for the welcome screenshot capture, on the docker test harness.
 *
 *   node packages/welcome/capture/seed-welcome.mjs --port <dashboardPort> [--print]
 *
 * REUSE, not a second seeder. The docs-site capture already owns a synthetic, secret-free fixture HOME for this
 * exact harness (`packages/docs-site/capture/seed.mjs`, `fixtures/manifest.json`):
 *   - recorded-format pi session JSONL (`session` / `model_change` / `session_info` / `message` with tool calls
 *     and results, faux model, zero cost), all timestamps relative to ONE minute-rounded anchor so nothing is
 *     archived; written to `~/.pi/agent/sessions/--fixtures-sample-git--/`;
 *   - `/fixtures/sample-git`, a real git repo re-created with pinned author/committer dates, plus an
 *     uncommitted change set (fills the composer's changes lane);
 *   - an OpenSpec board, goals and automations (plugin surfaces);
 *   - the clock anchor (`packages/docs-site/capture/.harness/anchor.json`) the browser clock is frozen at.
 * This script runs that seed (profile `default`), then adds what the tutorial needs on top and the docs do not:
 *   - a linked git worktree of the repo (`/fixtures/sample-git-wt`, branch `welcome-demo`) for the worktree
 *     chapter and so the sidebar shows a worktree group;
 *   - a writable scratch root (`/fixtures/welcome-scratch`) for shots that create a folder;
 *   - ONE live session (faux model, named `welcome-live`) in the repo: the composer's status strip (changes lane)
 *     only renders for a live session, and the docs seed's session fixtures are all ended. Shots pick sessions by
 *     name (`add-session-store` for transcripts, `welcome-live` for the strip), so the extra card changes nothing else.
 * Plugins (roles, flows, automation, goal, kb) are enabled BEFORE boot by `orchestrate.mjs` through
 * `PI_E2E_PLUGINS_ENABLED` (`WELCOME_PLUGINS` below), the harness's own faucet.
 *
 * Needs docker and the harness already up (`orchestrate.mjs` does the lifecycle). `--print` shows the extra
 * commands without running anything.
 *
 * See change: add-welcome-tutorial (task 5.4).
 */
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..");

/** The repo the docs seed re-creates; the manifest's `{project}` default (`DEFAULT_PROJECT` in capture-core). */
export const FIXTURE_REPO = "/fixtures/sample-git";
export const FIXTURE_WORKTREE = "/fixtures/sample-git-wt";
export const FIXTURE_SCRATCH = "/fixtures/welcome-scratch";
/** Name of the live session (`F-session-card` `:has-text(...)` in the manifest). */
export const LIVE_SESSION_NAME = "welcome-live";
const FIXTURE_WORKTREE_BRANCH = "welcome-demo";

/** Plugin manifest ids the shots and chapters need: enabled before boot (`PI_E2E_PLUGINS_ENABLED`). */
export const WELCOME_PLUGINS = ["roles", "flows", "automation", "goal", "kb"];

/**
 * Shell commands (run inside the container, as root) that add the welcome-only fixtures. Idempotent: a re-run on
 * a seeded container changes nothing. The worktree is added only when it does not exist yet.
 */
export function welcomeExtraCommands() {
  const identity = "git -c user.email=dev@example.com -c user.name='Sample Dev'";
  return [
    `cd ${FIXTURE_REPO} && { [ -d ${FIXTURE_WORKTREE} ] || ${identity} worktree add -q -b ${FIXTURE_WORKTREE_BRANCH} ${FIXTURE_WORKTREE} HEAD; }`,
    `mkdir -p ${FIXTURE_SCRATCH}`,
    `chown -R pi:pi ${FIXTURE_WORKTREE} ${FIXTURE_SCRATCH} 2>/dev/null || true`,
  ];
}

function portFromArgs(argv) {
  const i = argv.indexOf("--port");
  const port = i === -1 ? process.env.PW_E2E_PORT : argv[i + 1];
  if (!port || !/^\d+$/.test(port)) throw new Error("seed-welcome: --port <dashboardPort> is required");
  return port;
}

function containerFor(port) {
  const name = execFileSync("docker", ["ps", "--filter", `publish=${port}`, "--format", "{{.Names}}"], { encoding: "utf8" }).trim().split("\n")[0];
  if (!name) throw new Error(`seed-welcome: no container publishing port ${port}`);
  return name;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sessionIds(base) {
  const body = await fetch(`${base}/api/sessions`).then((r) => r.json()).catch(() => ({}));
  return new Set((Array.isArray(body.data) ? body.data : []).map((x) => x.id).filter(Boolean));
}

/**
 * Spawn the live session through the REST route the UI uses and name it. Best effort: a failure is a warning (the
 * `composer-status` shot is then reported failed by the capture, nothing else depends on it).
 */
async function spawnLiveSession(port) {
  const base = `http://127.0.0.1:${port}`;
  const before = await sessionIds(base);
  const res = await fetch(`${base}/api/session/spawn`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ cwd: FIXTURE_REPO }),
  }).catch(() => null);
  if (!res?.ok) return console.warn(`welcome seed: live session spawn refused (${res?.status ?? "no response"}); composer-status will fail`);
  for (let i = 0; i < 45; i++) {
    const fresh = [...(await sessionIds(base))].filter((id) => !before.has(id));
    if (fresh.length > 0) {
      await fetch(`${base}/api/session/${fresh[0]}/rename`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: LIVE_SESSION_NAME }),
      }).catch(() => {});
      return console.log(`welcome seed: live session ${fresh[0]} named ${LIVE_SESSION_NAME}`);
    }
    await sleep(2000);
  }
  console.warn("welcome seed: the live session never registered; composer-status will fail");
}

async function main(argv) {
  if (argv.includes("--print")) {
    for (const c of welcomeExtraCommands()) console.log(c);
    return;
  }
  const port = portFromArgs(argv);
  console.log("==> docs-site fixture seed (sessions, sample-git, board, goals, automations, clock anchor)");
  execFileSync(process.execPath, [join(REPO, "packages", "docs-site", "capture", "seed.mjs"), "--port", port, "--profile", "default"], { stdio: "inherit" });
  console.log("==> welcome extras (worktree, scratch root)");
  const container = containerFor(port);
  for (const cmd of welcomeExtraCommands()) execFileSync("docker", ["exec", container, "sh", "-lc", cmd], { stdio: "inherit" });
  console.log("==> live session");
  await spawnLiveSession(port);
  console.log("welcome seed complete");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
