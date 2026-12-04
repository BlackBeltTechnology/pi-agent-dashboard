#!/usr/bin/env node
/**
 * Announce an already-published GitHub release on Discord, on demand. Run by
 * `.github/workflows/announce-release.yml` (workflow_dispatch) for a release
 * finished outside `publish.yml`, whose in-pipeline `discord-announce` never ran.
 *
 * Usage: TAG=v0.12.0 [DISCORD_WEBHOOK_URL=…] [GITHUB_REPOSITORY=o/r] node scripts/announce-release.mjs
 *
 * Checks, each failing (exit 1) before anything later runs:
 *   1. TAG matches vMAJOR.MINOR.PATCH[-prerelease] — before any `gh` call;
 *   2. `gh release view` succeeds (a draft is invisible to a contents:read
 *      token, so "not found" is reported as "not found or still a draft");
 *   3. the release is neither a draft nor a prerelease;
 *   4. DISCORD_WEBHOOK_URL unset → log the skip, exit 0.
 * Then posts through `discord-release-announce.mjs` (same chunking, titles,
 * 429 handling and `allowed_mentions: {parse: []}`); a Discord failure exits
 * non-zero. The webhook is read from env only — never logged, never on argv.
 *
 * See change: release-pipeline-followups-0-12 (D4).
 */

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const TAG_RE = /^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$/;
const ANNOUNCE = join(dirname(fileURLToPath(import.meta.url)), "discord-release-announce.mjs");

function fail(msg) {
  console.error(`::error::${msg}`);
  process.exit(1);
}

const tag = process.env.TAG ?? "";
if (!TAG_RE.test(tag)) fail(`invalid tag ${JSON.stringify(tag)}: expected vMAJOR.MINOR.PATCH[-prerelease]`);

const args = ["release", "view", tag, "--json", "name,url,body,isDraft,isPrerelease"];
if (process.env.GITHUB_REPOSITORY) args.push("--repo", process.env.GITHUB_REPOSITORY);
const view = spawnSync("gh", args, { encoding: "utf8", env: { ...process.env, DISCORD_WEBHOOK_URL: "" } });
if (view.status !== 0) fail(`release ${tag} not found or still a draft (gh: ${(view.stderr || "").trim()})`);

let release;
try {
  release = JSON.parse(view.stdout);
} catch {
  fail(`gh release view ${tag} returned unparseable JSON`);
}
if (release.isDraft) fail(`release ${tag} is a draft — publish it before announcing`);
if (release.isPrerelease) fail(`release ${tag} is a prerelease — prereleases are not announced`);

if (!process.env.DISCORD_WEBHOOK_URL) {
  console.log(`DISCORD_RELEASE_WEBHOOK not set — skipping Discord announcement of ${tag}`);
  process.exit(0);
}

const dir = mkdtempSync(join(tmpdir(), "announce-release-"));
try {
  const file = join(dir, "release.json");
  writeFileSync(file, JSON.stringify({ name: release.name, url: release.url, body: release.body }));
  const post = spawnSync(process.execPath, [ANNOUNCE, file, tag], { stdio: "inherit" });
  process.exitCode = post.status ?? 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
