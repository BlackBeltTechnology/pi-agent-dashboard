/**
 * publish.yml `github-release` — the Windows update-metadata merge and verify
 * `run:` blocks, executed for real (test-plan #E8, #E9).
 *
 * The blocks are extracted from `.github/workflows/publish.yml` (not copied),
 * so a drift between the workflow and this test is impossible. They run under
 * `set -euo pipefail` with a bash >= 4 (`mapfile`), in a temp dir laid out
 * like the downloaded `electron-*` artifacts, with `scripts/merge-latest-yml.py`
 * linked in.
 *
 * Skips when bash >= 4 or python3+pyyaml is missing on a DEV machine (macOS
 * ships bash 3.2: `brew install bash`). Under CI it does NOT skip — the
 * required-under-CI guard below fails loudly instead.
 *
 * See change: release-pipeline-followups-0-12 (D3).
 */
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parse as parseYaml } from "yaml";

const REPO = path.resolve(import.meta.dirname, "..", "..");
const SCRIPT = path.join(REPO, "scripts", "merge-latest-yml.py");
const PUBLISH = path.join(REPO, ".github", "workflows", "publish.yml");

function findBash() {
  for (const cand of [process.env.BASH4, "bash", "/opt/homebrew/bin/bash", "/usr/local/bin/bash"]) {
    if (!cand) continue;
    const r = spawnSync(cand, ["-c", "echo ${BASH_VERSINFO[0]}"], { encoding: "utf8" });
    if (r.status === 0 && Number(r.stdout.trim()) >= 4) return cand;
  }
  return null;
}

const BASH = findBash();
const havePyyaml = spawnSync("python3", ["-c", "import yaml"], { encoding: "utf8" }).status === 0;
const runnable = Boolean(BASH) && havePyyaml;

describe("the Windows step blocks are actually exercised", () => {
  it("has bash >= 4 and python3 + pyyaml (required under CI, advisory locally)", () => {
    if (!process.env.CI) return;
    expect(BASH, "bash >= 4 is required in CI").toBeTruthy();
    expect(havePyyaml, "python3 with pyyaml is required in CI").toBe(true);
  });
});

function windowsBlocks() {
  const steps = parseYaml(fs.readFileSync(PUBLISH, "utf8")).jobs["github-release"].steps;
  const merge = steps.find((s) => /merge-latest-yml\.py "\$\{WIN_YML\[@\]\}"/.test(String(s.run ?? "")));
  const verify = steps.find((s) => /merge-latest-yml\.py --verify/.test(String(s.run ?? "")));
  return { merge: merge?.run, verify: verify?.run };
}

function workdir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "publish-win-steps-"));
  fs.mkdirSync(path.join(dir, "scripts"));
  fs.symlinkSync(SCRIPT, path.join(dir, "scripts", "merge-latest-yml.py"));
  return dir;
}

function runBlock(dir, block, env = {}) {
  const res = spawnSync(BASH, ["-c", `set -euo pipefail\n${block}`], {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  return { status: res.status, out: `${res.stdout ?? ""}${res.stderr ?? ""}` };
}

function winLegDir(dir, arch, version = "0.12.0") {
  const leg = path.join(dir, `electron-win32-${arch}`);
  fs.mkdirSync(leg, { recursive: true });
  const exe = `PI-Dashboard-Setup-${version}-${arch}.exe`;
  const buf = Buffer.from(`installer ${arch}`);
  fs.writeFileSync(path.join(leg, exe), buf);
  const sha = crypto.createHash("sha512").update(buf).digest("base64");
  fs.writeFileSync(
    path.join(leg, "latest.yml"),
    [`version: ${version}`, "files:", `  - url: ${exe}`, `    sha512: ${sha}`, `    size: ${buf.length}`,
      `path: ${exe}`, `sha512: ${sha}`, "releaseDate: '2026-12-04T00:00:00Z'", ""].join("\n"),
  );
}

const ymlUnderWin = (dir) =>
  fs.readdirSync(dir)
    .filter((d) => d.startsWith("electron-win32-"))
    .filter((d) => fs.existsSync(path.join(dir, d, "latest.yml")));

describe.skipIf(!runnable)("publish.yml Windows merge + verify blocks", () => {
  it("both blocks exist in github-release", () => {
    const b = windowsBlocks();
    expect(b.merge).toBeTruthy();
    expect(b.verify).toBeTruthy();
  });

  it("E8: no Windows artifacts → both blocks exit 0 and say so", () => {
    const b = windowsBlocks();
    const dir = workdir();
    fs.mkdirSync(path.join(dir, "electron-linux-x64"));
    const m = runBlock(dir, b.merge);
    expect(m.status, m.out).toBe(0);
    expect(m.out).toMatch(/0 latest\.yml found/);
    const v = runBlock(dir, b.verify, { RELEASE_VERSION: "0.12.0" });
    expect(v.status, v.out).toBe(0);
    expect(v.out).toMatch(/nothing to verify/);
  });

  it("E9: x64 + arm64 legs → one latest.yml remains and verify passes", () => {
    const b = windowsBlocks();
    const dir = workdir();
    winLegDir(dir, "x64");
    winLegDir(dir, "arm64");
    const m = runBlock(dir, b.merge);
    expect(m.status, m.out).toBe(0);
    expect(ymlUnderWin(dir)).toHaveLength(1);
    const v = runBlock(dir, b.verify, { RELEASE_VERSION: "0.12.0" });
    expect(v.status, v.out).toBe(0);
  });
});
