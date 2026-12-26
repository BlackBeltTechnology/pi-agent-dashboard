/**
 * Repo-level invariant: `.github/workflows/publish.yml`'s `electron` job
 * MUST `needs: [prepare, publish]` AND MUST delegate to the reusable
 * workflow `.github/workflows/_electron-build.yml`, which MUST itself set
 * `strategy.fail-fast: false`.
 *
 * Why: the bundled-server step in the electron matrix runs `npm install`
 * against the live npm registry, which depends on `@blackbelt-technology/*`
 * sub-packages being uploaded by the `publish` job FIRST. Without this gate
 * the electron job races publish and ETARGETs on the just-bumped version
 * (release run #34 — macOS hit ETARGET 1m 45s before publish finished).
 *
 * Without `fail-fast: false`, a single OS failure cascades and cancels the
 * other four matrix variants — losing diagnostic output and wasting runner
 * minutes.
 *
 * If this test fails, restore the contract in `publish.yml` + `_electron-build.yml`:
 *   publish.yml:
 *     electron:
 *       needs: [prepare, publish]
 *       uses: ./.github/workflows/_electron-build.yml
 *   _electron-build.yml:
 *     jobs:
 *       build:
 *         strategy:
 *           fail-fast: false
 *
 * See changes: publish-fix-macos, add-ci-electron-on-demand-build.
 */

import fs from "node:fs";
import path from "node:path";
import url from "node:url";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..", "..", "..");
const WORKFLOW_PATH = path.join(REPO_ROOT, ".github", "workflows", "publish.yml");
const REUSABLE_WORKFLOW_PATH = path.join(
  REPO_ROOT,
  ".github",
  "workflows",
  "_electron-build.yml",
);
const CI_ELECTRON_WORKFLOW_PATH = path.join(
  REPO_ROOT,
  ".github",
  "workflows",
  "ci-electron.yml",
);

/**
 * Extract the YAML body of a top-level job by name. Returns the lines
 * between `  <jobName>:` and the next sibling-indent (`  `) job, or EOF.
 *
 * We avoid pulling in a YAML library — the test only needs to inspect two
 * specific scalar/list keys on a known job, and the file format is stable
 * (2-space indent, no tabs, no anchors). Same pattern as
 * `no-direct-process-kill.test.ts` and `no-raw-node-import.test.ts`.
 */
function extractJobBlock(yaml: string, jobName: string): string {
  const lines = yaml.split("\n");
  const headerRe = new RegExp(`^  ${jobName}:\\s*$`);
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (headerRe.test(lines[i])) {
      start = i;
      break;
    }
  }
  if (start === -1) {
    throw new Error(`job '${jobName}' not found in publish.yml`);
  }
  // Walk forward until next line at the same 2-space indent that is a
  // job header (`^  [a-z][a-z0-9-]*:\s*$`) or EOF.
  const siblingRe = /^  [a-z][a-z0-9-]*:\s*$/;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (siblingRe.test(lines[i])) {
      end = i;
      break;
    }
  }
  return lines.slice(start, end).join("\n");
}

describe("publish.yml — electron job dependency-graph contract", () => {
  const yaml = fs.readFileSync(WORKFLOW_PATH, "utf8");
  const electronBlock = extractJobBlock(yaml, "electron");

  it("electron job's `needs:` includes both `resolve` and `publish`", () => {
    // Accept either flow-list (`needs: [resolve, publish]`) or block-list.
    // After change gate-publish-on-smoke-and-tests, the old monolithic
    // `prepare` job is split into `resolve` + `tag-and-push`; the electron
    // job depends on `resolve` (for version/tag outputs) and `publish` (for
    // the registry-availability gate). The test should not lock the surface
    // syntax, only the dependency contract.
    const flowMatch = electronBlock.match(/^\s{4}needs:\s*\[([^\]]*)\]/m);
    const blockMatch = electronBlock.match(
      /^\s{4}needs:\s*\n((?:\s{6}-\s+\S+\s*\n)+)/m,
    );

    let names: string[] = [];
    if (flowMatch) {
      names = flowMatch[1]
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (blockMatch) {
      names = blockMatch[1]
        .split("\n")
        .map((l) => l.replace(/^\s*-\s+/, "").trim())
        .filter(Boolean);
    } else {
      throw new Error(
        "electron job has no `needs:` key — must declare `needs: [resolve, publish]`. " +
          "See changes: publish-fix-macos, gate-publish-on-smoke-and-tests. Job block was:\n" +
          electronBlock,
      );
    }

    expect(names).toContain("resolve");
    expect(names).toContain("publish");
  });

  it("electron job delegates to the reusable workflow via `uses:`", () => {
    // After change add-ci-electron-on-demand-build, the electron job is a
    // thin consumer of the shared workflow. The same definition serves
    // both publish.yml and ci-electron.yml.
    const m = electronBlock.match(
      /^\s{4}uses:\s*\.\/\.github\/workflows\/_electron-build\.yml\s*$/m,
    );
    if (!m) {
      throw new Error(
        "electron job MUST be `uses: ./.github/workflows/_electron-build.yml`. " +
          "The reusable workflow is the sole definition of the build matrix. " +
          "See change: add-ci-electron-on-demand-build.\n" +
          "Job block was:\n" +
          electronBlock,
      );
    }
  });
});

describe("_electron-build.yml — reusable workflow contract", () => {
  const reusableYaml = fs.readFileSync(REUSABLE_WORKFLOW_PATH, "utf8");

  it("sets `fail-fast: false` on the build job", () => {
    // Without `fail-fast: false`, a single OS failure cascades and cancels the
    // other matrix variants — losing diagnostic output and wasting runner
    // minutes. Locked here because the assertion moved out of publish.yml
    // in change add-ci-electron-on-demand-build (electron job is now a thin
    // `uses:` shim). See change: publish-fix-macos.
    const m = reusableYaml.match(/^\s+fail-fast:\s*(\S+)\s*$/m);
    if (!m) {
      throw new Error(
        "_electron-build.yml `strategy.fail-fast` is absent — the GitHub Actions " +
          "default of `true` would re-introduce the run-#34 cascade. " +
          "Set `fail-fast: false` on jobs.build.strategy. See change: publish-fix-macos.",
      );
    }
    expect(m[1]).toBe("false");
  });

  it("declares the input contract documented in design.md", () => {
    // Inputs locked: version, ref, legs, source_only_bundle,
    // artifact_retention_days, artifact_name_suffix. Adding inputs is
    // safe; removing or renaming requires updating both callers
    // (publish.yml + ci-electron.yml) plus the spec.
    for (const key of [
      "version",
      "ref",
      "legs",
      "source_only_bundle",
      "artifact_retention_days",
    ]) {
      const re = new RegExp(`^\\s+${key}:\\s*$`, "m");
      if (!re.test(reusableYaml)) {
        throw new Error(
          `_electron-build.yml is missing required input '${key}'. ` +
            "See change: add-ci-electron-on-demand-build (design.md Decision 2).",
        );
      }
    }
  });

  it("contains a runnable-bundle assertion step (fix-ci-electron-runnable-bundles)", () => {
    // Defence-in-depth gate: when `inputs.source_only_bundle == false`, the
    // reusable workflow MUST verify that bundle-server.mjs produced a
    // complete `resources/server/node_modules/@blackbelt-technology/
    // pi-dashboard-server/src/cli.ts`. Without this, a regression in
    // sync-versions.js or the bundle layout could silently ship a
    // non-runnable artefact — the exact failure mode that motivated
    // change fix-ci-electron-runnable-bundles. Match a permissive name
    // regex so the step can be renamed without breaking the contract, as
    // long as intent is preserved.
    const stepNameRe = /^\s+-\s+name:\s*.*(runnable[-\s]bundle|cli\.ts.*exists).*/im;
    if (!stepNameRe.test(reusableYaml)) {
      throw new Error(
        "_electron-build.yml is missing the runnable-bundle assertion step. " +
          "Expected a step whose `name:` matches /runnable[- ]bundle|cli\\.ts.*exists/i. " +
          "See change: fix-ci-electron-runnable-bundles.",
      );
    }
  });

  it("E27: has an 'Assert pi resolves bundled bash' step — node-run, no `shell:`, win32 + full-bundle only (fix-windows-bundled-bash-exe)", () => {
    const wf = parseYaml(reusableYaml) as {
      jobs: { build: { steps: Array<{ name?: string; run?: string; if?: string; shell?: string; env?: Record<string, string> }> } };
    };
    const step = wf.jobs.build.steps.find((st) => st.name === "Assert pi resolves bundled bash");
    expect(step, "step 'Assert pi resolves bundled bash' is missing from _electron-build.yml").toBeDefined();
    // Windows runners default to PowerShell; `shell: bash` would reintroduce the
    // bash dependency this gate exists to prove (no-bash-on-windows invariant).
    expect(step!.shell).toBeUndefined();
    expect(step!.run).toMatch(/^node /);
    expect(step!.run).toContain("assert-bundled-bash-resolvable.mjs");
    expect(step!.if).toContain("source_only_bundle == false");
    expect(step!.if).toMatch(/matrix\.platform == 'win32'/);
    expect(step!.env?.GIT_TARGET_ARCH).toBeDefined();
  });

  it("contains no forbidden side-effect actions (npm publish, gh-release, tag push)", () => {
    // The reusable workflow MUST be a pure artifact producer. Publishing
    // remains the sole responsibility of publish.yml's `publish` +
    // `github-release` jobs. See change: add-ci-electron-on-demand-build
    // (proposal.md "Safety lints" + spec ci-electron-on-demand-build).
    const forbidden = [
      /softprops\/action-gh-release/,
      /actions\/create-release/,
      /npm\s+publish/,
      /git\s+push\s+origin\s+v/,
    ];
    for (const re of forbidden) {
      if (re.test(reusableYaml)) {
        throw new Error(
          `_electron-build.yml contains forbidden action matching ${re}. ` +
            "The reusable workflow MUST NOT publish or release. See change: " +
            "add-ci-electron-on-demand-build.",
        );
      }
    }
  });
});

// ── Prerelease safety contract ───────────────────────────────────────────────────────
// Prerelease versions (e.g. `0.4.5-rc.1`) MUST publish to npm under the
// `next` dist-tag and surface as GitHub `prerelease: true` Releases. The
// single source of truth is the `prepare` job's computed `is_prerelease`
// output. See change: eliminate-bash-on-windows-runners (D6).

// ── Lockfile-regen contract ──────────────────────────────────────────────
// The `prepare` job MUST regenerate package-lock.json with the bumped
// versions (between sync-versions.js and the git commit) so consumers'
// `npm ci` doesn't fall back to stale registry tarballs via strict
// prerelease semver. See change: fix-release-lockfile-drift.

/**
 * Parse the `steps:` block of a single job into an array of `{ run }`
 * entries. We only care about the `run:` field for this contract; the
 * step delimiter is any `      - ` line (6-space indent + dash + space).
 * Multi-line `run: |` blocks fold into a single `run` string.
 */
function parseJobSteps(jobBlock: string): Array<{ run: string }> {
  const lines = jobBlock.split("\n");
  const steps: Array<{ run: string }> = [];
  let i = 0;
  // Find the `    steps:` line.
  while (i < lines.length && !/^    steps:\s*$/.test(lines[i])) i++;
  i++;
  let current: { run: string } | null = null;
  let inRunBlock = false;
  let runBlockIndent = 0;
  while (i < lines.length) {
    const line = lines[i];
    // New step delimiter: `      - ` at 6-space indent.
    if (/^      - /.test(line)) {
      if (current) steps.push(current);
      current = { run: "" };
      inRunBlock = false;
      // Inline `- run: foo` form.
      const inlineRun = line.match(/^      -\s+run:\s+(.*)$/);
      if (inlineRun) current.run = inlineRun[1];
      i++;
      continue;
    }
    if (current) {
      // Block scalar `        run: |`.
      const blockStart = line.match(/^        run:\s*\|?\s*$/);
      const inlineKey = line.match(/^        run:\s+(.+)$/);
      if (blockStart) {
        inRunBlock = true;
        runBlockIndent = 10; // body lines start at ≥ 10-space indent
        i++;
        continue;
      }
      if (inlineKey) {
        current.run += (current.run ? "\n" : "") + inlineKey[1];
        i++;
        continue;
      }
      if (inRunBlock) {
        // Body line of a `run: |` block. Stop when we hit a less-indented
        // line (next key at 8-space indent, or the next step at 6-space).
        if (line.length === 0) {
          current.run += "\n";
          i++;
          continue;
        }
        const indent = line.length - line.trimStart().length;
        if (indent < runBlockIndent) {
          inRunBlock = false;
          continue; // re-process this line as a key
        }
        current.run += (current.run ? "\n" : "") + line.slice(runBlockIndent);
        i++;
        continue;
      }
    }
    i++;
  }
  if (current) steps.push(current);
  return steps;
}

describe("ci-electron.yml — runnable-bundle contract", () => {
  // Pin the post-fix-ci-electron-runnable-bundles invariant: CI-dispatched
  // Electron artefacts MUST ship with a complete `resources/server/
  // node_modules/` tree so the unzipped installer is runnable on a user's
  // desktop. The earlier value (`true`, from add-ci-electron-on-demand-build
  // Decision 3) was invalidated by eliminate-electron-runtime-install's
  // removal of every runtime install path. See change:
  // fix-ci-electron-runnable-bundles.
  const ciYaml = fs.readFileSync(CI_ELECTRON_WORKFLOW_PATH, "utf8");

  it("build job passes `source_only_bundle: false` to the reusable workflow", () => {
    // Match the key in any whitespace alignment, but the value MUST be
    // the literal `false`. `true` would re-introduce the broken-on-unzip
    // failure mode (BundledServerMissingError on cli.ts).
    const m = ciYaml.match(/^\s+source_only_bundle:\s*(\S+)\s*$/m);
    if (!m) {
      throw new Error(
        "ci-electron.yml does not pass `source_only_bundle:` to the reusable " +
          "workflow. Expected `source_only_bundle: false`. See change: " +
          "fix-ci-electron-runnable-bundles.",
      );
    }
    if (m[1] !== "false") {
      throw new Error(
        `ci-electron.yml passes \`source_only_bundle: ${m[1]}\` — ` +
          "expected `false`. Source-only bundles ship without " +
          "`resources/server/node_modules/` and fail at launch with " +
          "BundledServerMissingError. See change: fix-ci-electron-runnable-bundles.",
      );
    }
    expect(m[1]).toBe("false");
  });
});

describe("publish.yml — tag-and-push job lockfile-regen contract", () => {
  const yaml = fs.readFileSync(WORKFLOW_PATH, "utf8");
  // After change gate-publish-on-smoke-and-tests, the bump/sync/regen/
  // commit/tag/push steps moved from the monolithic `prepare` job into a
  // new `tag-and-push` job that runs only on workflow_dispatch.
  const tagAndPushBlock = extractJobBlock(yaml, "tag-and-push");
  const tagAndPushSteps = parseJobSteps(tagAndPushBlock);

  it("tag-and-push job regenerates lockfile after version bump (fix-release-lockfile-drift)", () => {
    const syncIdx = tagAndPushSteps.findIndex((s) => /sync-versions\.js/.test(s.run || ""));
    const regenIdx = tagAndPushSteps.findIndex((s) =>
      // change adopt-pnpm-for-dev-ci (§6.3): npm install --package-lock-only
      // → pnpm install --lockfile-only (pnpm-lock.yaml is the single lockfile).
      /pnpm install --lockfile-only/.test(s.run || ""),
    );
    const commitIdx = tagAndPushSteps.findIndex((s) =>
      /git commit -m "chore\(release\)/.test(s.run || ""),
    );
    expect(syncIdx, "sync-versions.js step missing").toBeGreaterThanOrEqual(0);
    expect(
      regenIdx,
      "lockfile regen step missing — see change fix-release-lockfile-drift",
    ).toBeGreaterThan(syncIdx);
    expect(commitIdx, "git commit step missing").toBeGreaterThan(regenIdx);
  });
});

describe("publish.yml — prerelease safety contract", () => {
  const yaml = fs.readFileSync(WORKFLOW_PATH, "utf8");
  // After change gate-publish-on-smoke-and-tests, the legacy `prepare` job
  // is split into `resolve` (pure version resolution) + `tag-and-push`
  // (commit/tag/push). The version-resolution outputs now live on `resolve`.
  const resolveBlock = extractJobBlock(yaml, "resolve");
  const publishBlock = extractJobBlock(yaml, "publish");
  const ghReleaseBlock = extractJobBlock(yaml, "github-release");

  it("resolve job's outputs block declares `is_prerelease`", () => {
    const m = resolveBlock.match(/^\s{4}outputs:\s*\n((?:\s{6}\S.*\n)+)/m);
    if (!m) {
      throw new Error(
        "resolve job has no `outputs:` block. Required to expose\n" +
          "`is_prerelease` to downstream jobs. See changes:\n" +
          "eliminate-bash-on-windows-runners (D6), gate-publish-on-smoke-and-tests.\n" +
          "resolve block:\n" +
          resolveBlock,
      );
    }
    const block = m[1];
    if (!/is_prerelease:\s*\$\{\{\s*steps\.[A-Za-z_]+\.outputs\.is_prerelease\s*\}\}/.test(block)) {
      throw new Error(
        "resolve job's outputs block must declare `is_prerelease` wired to a\n" +
          "step output (e.g. `is_prerelease: ${{ steps.resolve.outputs.is_prerelease }}`).\n" +
          "Without this, downstream `publish` and `github-release` jobs cannot\n" +
          "distinguish prereleases from stable versions. See change:\n" +
          "eliminate-bash-on-windows-runners (D6).\n" +
          "outputs block was:\n" +
          block,
      );
    }
    expect(block).toMatch(/is_prerelease:/);
  });

  it("publish job uses `--tag beta` conditionally on is_prerelease", () => {
    // Two requirements:
    //   1. The literal string `--tag beta` appears in the publish loop body.
    //   2. There's a guard checking `is_prerelease == "true"` (or the bash
    //      equivalent `[ "$PRERELEASE" = "true" ]`).
    // `beta` (was `next`) is the channel the Electron runtime overlay checker
    // reads. See change: electron-runtime-release-pipeline (design R4).
    if (!/--tag beta/.test(publishBlock)) {
      throw new Error(
        "publish job is missing the `--tag beta` literal. Prereleases must\n" +
          "publish under the `beta` dist-tag so consumers running plain\n" +
          "`npm install <pkg>` keep getting the last stable release and the\n" +
          "runtime overlay beta channel finds them. See change:\n" +
          "electron-runtime-release-pipeline (design R4).",
      );
    }
    expect(publishBlock).not.toContain("--tag next");
    const hasGuard =
      /is_prerelease\s*==\s*['"]true['"]/.test(publishBlock) ||
      /\[\s*"\$PRERELEASE"\s*=\s*"true"\s*\]/.test(publishBlock) ||
      /PRERELEASE.*=.*"true"/.test(publishBlock);
    if (!hasGuard) {
      throw new Error(
        "publish job uses `--tag beta` but lacks the prerelease guard. The\n" +
          "`--tag beta` argument MUST be conditional on the `is_prerelease`\n" +
          "output (e.g. `if [ \"$PRERELEASE\" = \"true\" ]; then ...`).\n" +
          "Otherwise stable releases would also publish to `beta`.",
      );
    }
    expect(publishBlock).toContain("--tag beta");
  });

  it("github-release job sets prerelease from is_prerelease", () => {
    // softprops/action-gh-release accepts `prerelease: <bool>` in its
    // `with:` block. The value MUST be derived from the resolve job's
    // `is_prerelease` output (literal-string comparison required because
    // GitHub Actions stringifies job outputs).
    if (
      !/prerelease:\s*\$\{\{\s*needs\.resolve\.outputs\.is_prerelease\s*==\s*['"]true['"]\s*\}\}/
        .test(ghReleaseBlock)
    ) {
      throw new Error(
        "github-release job's `softprops/action-gh-release` step must set\n" +
          "`prerelease: ${{ needs.resolve.outputs.is_prerelease == 'true' }}`\n" +
          "in its `with:` block. Otherwise rc tags surface as stable Releases.\n" +
          "See changes: eliminate-bash-on-windows-runners (D6), gate-publish-on-smoke-and-tests.\n" +
          "github-release block was:\n" +
          ghReleaseBlock,
      );
    }
    expect(ghReleaseBlock).toMatch(/prerelease:.*is_prerelease.*true/);
  });
});

// ── Release-gate contract (change: gate-publish-on-smoke-and-tests) ─────────
// Pin the six-clause contract from spec requirement "Repo-lint pins the
// release-gate contract":
//   1. resolve job exists with `outputs.ref` declared.
//   2. ci-checks job exists with needs: [resolve] and runs lint/test/build.
//   3. smoke job exists with needs: [resolve] and is a `uses:` reference to
//      _smoke.yml passing ref: ${{ needs.resolve.outputs.ref }}.
//   4. tag-and-push job exists with `if: github.event_name == 'workflow_dispatch'`.
//   5. publish.needs contains all of: resolve, ci-checks, smoke, tag-and-push.
//   6. The release path never enables the budget lane: no `RUN_BUDGET_TESTS` or
//      `test:budget` outside full-line `#` comments in publish.yml, in a reusable
//      workflow it calls through a local `uses:`, or in a root script those files
//      run (change: schedule-release-rehearsal, design D5).
//
// Each failure message names the offending job/field and cites this change
// so a future contributor sees the rationale, not just the assertion.

function parseNeeds(jobBlock: string): string[] {
  const flow = jobBlock.match(/^\s{4}needs:\s*\[([^\]]*)\]/m);
  if (flow) {
    return flow[1].split(",").map((s) => s.trim()).filter(Boolean);
  }
  const block = jobBlock.match(/^\s{4}needs:\s*\n((?:\s{6}-\s+\S+\s*\n)+)/m);
  if (block) {
    return block[1]
      .split("\n")
      .map((l) => l.replace(/^\s*-\s+/, "").trim())
      .filter(Boolean);
  }
  return [];
}

describe("publish.yml — release-gate contract (gate-publish-on-smoke-and-tests)", () => {
  const yaml = fs.readFileSync(WORKFLOW_PATH, "utf8");
  const resolveBlock = extractJobBlock(yaml, "resolve");
  const ciChecksBlock = extractJobBlock(yaml, "ci-checks");
  const smokeBlock = extractJobBlock(yaml, "smoke");
  const tagAndPushBlock = extractJobBlock(yaml, "tag-and-push");
  const publishBlock = extractJobBlock(yaml, "publish");

  it("clause 1: resolve job declares outputs.ref", () => {
    const m = resolveBlock.match(/^\s{4}outputs:\s*\n((?:\s{6}\S.*\n)+)/m);
    if (!m || !/^\s{6}ref:\s/m.test(m[1])) {
      throw new Error(
        "resolve job MUST declare `outputs.ref` so ci-checks and smoke can\n" +
          "check out the same sha the release gate is testing. See change:\n" +
          "gate-publish-on-smoke-and-tests (specs/ci-cd-pipeline clause 1).\n" +
          "resolve block:\n" +
          resolveBlock,
      );
    }
  });

  it("clause 2: ci-checks needs [resolve] and runs lint/test/build", () => {
    const needs = parseNeeds(ciChecksBlock);
    if (!needs.includes("resolve")) {
      throw new Error(
        "ci-checks job MUST `needs: [resolve]` (got " + JSON.stringify(needs) + "). " +
          "See change: gate-publish-on-smoke-and-tests (clause 2).",
      );
    }
    // change adopt-pnpm-for-dev-ci (§6.4): npm run … → pnpm run … .
    for (const cmd of ["pnpm run lint", "pnpm test", "pnpm run build"]) {
      if (!ciChecksBlock.includes(cmd)) {
        throw new Error(
          "ci-checks job MUST run `" + cmd + "`. See change:\n" +
            "gate-publish-on-smoke-and-tests (clause 2); adopt-pnpm-for-dev-ci (§6.4). Job block:\n" +
            ciChecksBlock,
        );
      }
    }
  });

  it("clause 2b: ci-checks re-runs only the failed test files once (rerun-once)", () => {
    // A full-suite release gate hit a different timing flake on every attempt
    // (v0.12.0). The rerun script refuses on no report / no failed file / too
    // many failed files, so a real break still fails the gate.
    expect(ciChecksBlock).toContain("run: pnpm test || node scripts/rerun-failed-tests.mjs");
  });

  it("clause 3: smoke job uses _smoke.yml with ref from resolve", () => {
    const needs = parseNeeds(smokeBlock);
    if (!needs.includes("resolve")) {
      throw new Error(
        "smoke job MUST `needs: [resolve]` (got " + JSON.stringify(needs) + "). " +
          "See change: gate-publish-on-smoke-and-tests (clause 3).",
      );
    }
    if (!/^\s{4}uses:\s*\.\/\.github\/workflows\/_smoke\.yml\s*$/m.test(smokeBlock)) {
      throw new Error(
        "smoke job MUST be `uses: ./.github/workflows/_smoke.yml`. " +
          "See change: gate-publish-on-smoke-and-tests (clause 3). Job block:\n" +
          smokeBlock,
      );
    }
    if (!/ref:\s*\$\{\{\s*needs\.resolve\.outputs\.ref\s*\}\}/.test(smokeBlock)) {
      throw new Error(
        "smoke job MUST pass `ref: ${{ needs.resolve.outputs.ref }}` to the " +
          "reusable workflow. See change: gate-publish-on-smoke-and-tests (clause 3). " +
          "Job block:\n" + smokeBlock,
      );
    }
  });

  it("clause 4: tag-and-push has `if: github.event_name == 'workflow_dispatch'`", () => {
    if (
      !/^\s{4}if:\s*github\.event_name\s*==\s*['"]workflow_dispatch['"]\s*$/m.test(tagAndPushBlock)
    ) {
      throw new Error(
        "tag-and-push job MUST declare `if: github.event_name == 'workflow_dispatch'`. " +
          "Without the guard, tag-push entry would attempt a second tag-and-commit " +
          "on top of the human-pushed tag. See change: gate-publish-on-smoke-and-tests " +
          "(clause 4). Job block:\n" + tagAndPushBlock,
      );
    }
  });

  it("clause 5: publish.needs contains [resolve, ci-checks, smoke, tag-and-push]", () => {
    const needs = parseNeeds(publishBlock);
    for (const required of ["resolve", "ci-checks", "smoke", "tag-and-push"]) {
      if (!needs.includes(required)) {
        throw new Error(
          "publish job's `needs:` is missing `" + required + "` (got " +
            JSON.stringify(needs) + "). The release gate requires every " +
            "sub-job and the tag-and-push step to precede npm publish. " +
            "See change: gate-publish-on-smoke-and-tests (clause 5).",
        );
      }
    }
  });

  it("clause 5b: publish has `if:` allowing skipped tag-and-push (tag-push path)", () => {
    // tag-and-push is dispatch-only; on tag-push entry it is `skipped`,
    // which GitHub Actions treats as blocking for downstream `needs:`
    // unless the dependent job evaluates `needs.*.result` explicitly.
    // publish MUST require ci-checks + smoke success AND treat
    // tag-and-push `skipped` as acceptable, else the tag-push release
    // path never reaches npm publish.
    const requiredFragments = [
      "needs.ci-checks.result == 'success'",
      "needs.smoke.result == 'success'",
      "needs.tag-and-push.result == 'success'",
      "needs.tag-and-push.result == 'skipped'",
    ];
    for (const fragment of requiredFragments) {
      if (!publishBlock.includes(fragment)) {
        throw new Error(
          "publish job's `if:` must contain `" + fragment + "` so the " +
            "tag-push release path is not blocked by skipped tag-and-push. " +
            "See change: gate-publish-on-smoke-and-tests (clause 5b). " +
            "Job block:\n" + publishBlock,
        );
      }
    }
  });
});

// ── Site-redeploy dispatch contract (change: fix-deploy-site-ship-shell) ────
// publish.yml creates the GitHub Release with the default Actions token, and
// GitHub suppresses workflow runs from events raised by that token — so the
// `release:` triggers on sync-release-version.yml / deploy-site.yml can NEVER
// start a run (verified: never have in this repo). workflow_dispatch is the
// documented exception that always creates a run, so the release path for the
// site is a terminal `site-redeploy` job that dispatches both workflows on
// develop. E10a pins the job shape; E10b pins the sequencing (the deploy must
// observe the download-block commit, not race it). See design D8.
describe("publish.yml — site-redeploy dispatch contract (fix-deploy-site-ship-shell)", () => {
  const yaml = fs.readFileSync(WORKFLOW_PATH, "utf8");
  const siteRedeployBlock = extractJobBlock(yaml, "site-redeploy");

  it("E10a: terminal job `needs: github-release`", () => {
    const needs = parseNeeds(siteRedeployBlock);
    if (!needs.includes("github-release")) {
      throw new Error(
        "site-redeploy job MUST `needs: [github-release]` (got " +
          JSON.stringify(needs) + ") — the site redeploy is the terminal stage " +
          "of the release. See change: fix-deploy-site-ship-shell (E10a). " +
          "Job block:\n" + siteRedeployBlock,
      );
    }
  });

  it("E10a: dispatches both sync-release-version.yml and deploy-site.yml with --ref develop", () => {
    const lines = siteRedeployBlock.split("\n");
    for (const wf of ["sync-release-version.yml", "deploy-site.yml"]) {
      // Each `gh workflow run <wf>` call must carry its OWN --ref develop
      // within the same command (next few lines) — a non-greedy span across
      // the whole block could borrow deploy's flag to satisfy a sync call
      // that lost its own.
      const callLine = lines.findIndex((l) => l.includes(`gh workflow run ${wf}`));
      if (callLine === -1) {
        throw new Error(
          `site-redeploy job MUST dispatch ${wf} via \`gh workflow run\`. ` +
            "See change: fix-deploy-site-ship-shell (E10a). Job block:\n" +
            siteRedeployBlock,
        );
      }
      const callWindow = lines.slice(callLine, callLine + 5).join("\n");
      if (!callWindow.includes("--ref develop")) {
        throw new Error(
          `the ${wf} dispatch MUST carry \`--ref develop\` on its own command ` +
            "(workflow_dispatch always creates a run; the github-pages " +
            "environment rejects a tag ref). " +
            "See change: fix-deploy-site-ship-shell (E10a). Command:\n" + callWindow,
        );
      }
    }
  });

  it("E10b: the deploy-site dispatch is sequenced after a wait on the sync run", () => {
    // A back-to-back dispatch lets deploy-site check out develop before the
    // download-block commit lands; the page renders either way, so the race
    // is invisible. The wait (`gh run watch ... --exit-status`) must sit
    // BETWEEN the two dispatches.
    const syncIdx = siteRedeployBlock.indexOf("gh workflow run sync-release-version.yml");
    const waitIdx = siteRedeployBlock.indexOf("gh run watch");
    const deployIdx = siteRedeployBlock.indexOf("gh workflow run deploy-site.yml");
    if (syncIdx === -1 || waitIdx === -1 || deployIdx === -1) {
      throw new Error(
        "site-redeploy job must contain both dispatches and a `gh run watch` " +
          "wait between them. See change: fix-deploy-site-ship-shell (E10b). " +
          "Job block:\n" + siteRedeployBlock,
      );
    }
    if (!(syncIdx < waitIdx && waitIdx < deployIdx)) {
      throw new Error(
        "site-redeploy dispatches are raced, not sequenced: expected " +
          "dispatch sync → wait (gh run watch) → dispatch deploy-site. " +
          "See change: fix-deploy-site-ship-shell (E10b). Job block:\n" +
          siteRedeployBlock,
      );
    }
  });

  it("E10b: the wait is bound to the exact dispatched run via a correlation token", () => {
    // Two failure classes a naive lookup suffers: (a) a concurrent manual
    // dispatch gets selected and watched while THIS job's sync runs unwatched;
    // (b) a second-granularity `created_at > before` compare misses the run
    // that registered in the capture second, timing the job out. The binding
    // must therefore be a unique per-run correlation token: passed as a
    // workflow_dispatch input, embedded in the sync workflow's run-name, and
    // matched in the lookup together with the develop head_branch.
    const hasCorrelationInput = /-f\s+"correlation=\$\{?/.test(siteRedeployBlock);
    const hasRunNameMatch = /display_title[^\n]*contains/.test(siteRedeployBlock);
    const hasBranchFilter = /head_branch == \\"develop\\"/.test(siteRedeployBlock);
    if (!hasCorrelationInput || !hasRunNameMatch || !hasBranchFilter) {
      throw new Error(
        "site-redeploy's lookup must bind to the exact dispatched run: pass a " +
          "unique correlation input (-f correlation=…), match it in the run " +
          "name (.display_title | contains(…)), and filter .head_branch to " +
          "develop. See change: fix-deploy-site-ship-shell (task 1.3; " +
          "CodeRabbit round 1, publish.yml lookup binding).",
      );
    }
  });
});

// ── Runtime release contract (change: electron-runtime-release-pipeline) ────
// design R2: every package except server + meta publishes first; the
// bundled-plugin registry gate and runtime-lock.json generation run BEFORE
// server@X is published (the lock rides in its tarball); meta stays last.
// design R3: per-platform runtime assets are built after publish and attached
// by github-release; test-plan #X16 asserts the published shape.
describe("publish.yml — runtime release contract (electron-runtime-release-pipeline)", () => {
  const yaml = fs.readFileSync(WORKFLOW_PATH, "utf8");
  const job = (name: string) => extractJobBlock(yaml, name);
  const SERVER = "@blackbelt-technology/pi-dashboard-server";
  const META = "@blackbelt-technology/pi-agent-dashboard";

  it("server is published second-to-last, immediately before the meta package", () => {
    const m = job("publish").match(/PACKAGES=\(\s*\n([\s\S]*?)\n\s*\)/);
    expect(m).toBeTruthy();
    const list = [...(m as RegExpMatchArray)[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    expect(list.at(-1)).toBe(META);
    expect(list.at(-2)).toBe(SERVER);
  });

  it("gate + lock generation run inside the server branch, before its npm publish", () => {
    const gate = job("publish").indexOf("scripts/assert-bundled-plugins-published.mjs");
    const lock = job("publish").indexOf("scripts/generate-runtime-lock.mjs");
    const serverBranch = job("publish").indexOf(`if [ "$pkg" = "${SERVER}" ]`);
    const publishCall = job("publish").indexOf("npm publish --workspace=");
    expect(serverBranch).toBeGreaterThan(-1);
    expect(gate).toBeGreaterThan(serverBranch);
    expect(lock).toBeGreaterThan(gate);
    expect(publishCall).toBeGreaterThan(lock);
    // A gate / lock failure must stop the loop (no server, no meta).
    expect(job("publish")).toMatch(/generate-runtime-lock\.mjs[^\n]*\|\|[^\n]*break/);
    expect(job("publish")).toMatch(/assert-bundled-plugins-published\.mjs[^\n]*\|\|[^\n]*break/);
  });


  it("github-release waits for runtime-asset", () => {
    expect(parseNeeds(job("github-release"))).toContain("runtime-asset");
    expect(job("github-release")).toContain("needs.runtime-asset.result == 'success'");
  });

  it("runtime-release-assert runs assert-runtime-release after github-release (test-plan #X16)", () => {
    expect(parseNeeds(job("runtime-release-assert"))).toContain("github-release");
    expect(job("runtime-release-assert")).toContain("scripts/assert-runtime-release.mjs");
  });
});

// ── discord-announce: post release notes to the community Discord ───────
// Terminal, best-effort job: a webhook outage must never red a release that
// already shipped (npm + GitHub Release are done by the time it runs), the
// webhook URL is a credential (secret → env only, never interpolated into the
// script body), forks without the secret skip cleanly, prereleases stay quiet,
// and changelog text must not be able to ping @everyone / roles / users.
describe("publish.yml — discord-announce contract", () => {
  const yaml = fs.readFileSync(WORKFLOW_PATH, "utf8");
  const block = extractJobBlock(yaml, "discord-announce");

  it("D1: needs resolve + github-release", () => {
    const needs = parseNeeds(block);
    expect(needs).toEqual(expect.arrayContaining(["resolve", "github-release"]));
  });

  it("D2: runs only after a successful github-release and never for prereleases", () => {
    const ifLine = block.match(/^\s{4}if:\s*(.+)$/m)?.[1] ?? "";
    expect(ifLine).toContain("needs.github-release.result == 'success'");
    expect(ifLine).toContain("needs.resolve.outputs.is_prerelease != 'true'");
  });

  it("D3: is best-effort (continue-on-error) so a webhook outage cannot red the release", () => {
    expect(block).toMatch(/^\s{4}continue-on-error:\s*true\s*$/m);
  });

  it("D4: webhook URL comes from the secret via env only, never inline in a run script", () => {
    expect(block).toMatch(/DISCORD_WEBHOOK_URL:\s*\$\{\{\s*secrets\.DISCORD_RELEASE_WEBHOOK\s*\}\}/);
    const runBodies = block.split(/^\s+run:\s*\|/m).slice(1).join("\n");
    expect(runBodies).not.toContain("secrets.");
  });

  it("D5: skips cleanly when the secret is unset (forks)", () => {
    expect(block).toMatch(/if \[ -z "\$\{DISCORD_WEBHOOK_URL:-\}" \]/);
  });

  // Payload building moved into scripts/discord-release-announce.mjs (full
  // body, split across messages). D6 follows it there. See change:
  // discord-release-full-changelog (test-plan #E10, #E11).
  it("D6: posts via the announce script, which suppresses mentions so changelog text cannot ping @everyone", () => {
    expect(block).toMatch(/node scripts\/discord-release-announce\.mjs release\.json "\$TAG"/);
    const script = fs.readFileSync(path.join(REPO_ROOT, "scripts", "discord-release-announce.mjs"), "utf8");
    expect(script).toMatch(/allowed_mentions:\s*\{\s*parse:\s*\[\]\s*\}/);
  });

  it("D7: restores no dependency cache and installs no toolchain (release-privileged)", () => {
    expect(block).not.toMatch(/actions\/cache/);
    expect(block).not.toMatch(/setup-node/);
    expect(block).not.toMatch(/^\s+cache:/m);
  });
});

// ── release-lock contract (design D1/D6) ────────────────────────────────────
// See change: pin-electron-bundle-dependency-tree (test-plan #E16).

const NIGHTLY_WORKFLOW_PATH = path.join(REPO_ROOT, ".github", "workflows", "nightly.yml");
const E2E_ELECTRON_WORKFLOW_PATH = path.join(REPO_ROOT, ".github", "workflows", "ci-e2e-electron.yml");

/** Violations of the release-lock contract in a set of workflow texts; empty = contract holds. */
function releaseLockViolations(w: { publish: string; reusable: string; ciElectron: string; nightly: string; e2e: string }): string[] {
  const out: string[] = [];
  const strip = (y: string) => y.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  const publishElectron = extractJobBlock(strip(w.publish), "electron");
  if (!/^\s{6}release_lock:\s*true\s*$/m.test(publishElectron)) out.push("publish.yml electron job does not pass `release_lock: true`");
  const nightlyElectron = extractJobBlock(strip(w.nightly), "electron");
  if (!/^\s{6}release_lock:\s*true\s*$/m.test(nightlyElectron)) out.push("nightly.yml electron job does not pass `release_lock: true`");

  // The pre-publish lint runs between lock generation and the server's npm publish.
  const publishSrc = strip(w.publish);
  const iGen = publishSrc.indexOf("generate-runtime-lock.mjs");
  const iLint = publishSrc.indexOf("lint-runtime-lock.mjs");
  const iPub = publishSrc.indexOf('npm publish --workspace="$pkg"');
  if (iLint === -1 || iLint < iGen || iLint > iPub) out.push("publish.yml does not lint the runtime lock between generation and the server publish");

  const reusable = strip(w.reusable);
  if (!/inputs\.release_lock && format\('"--release-lock=\{0\}"', inputs\.version\)/.test(reusable)) {
    out.push("_electron-build.yml does not forward --release-lock=<inputs.version> conditionally on inputs.release_lock");
  }
  const m = /- name: Assert release-lock bundle[\s\S]*?\n {8}if: (.*)\n[\s\S]*?assert-release-lock-bundle\.mjs/.exec(reusable);
  if (!m) out.push("_electron-build.yml has no release-lock assertion step");
  else if (!/inputs\.release_lock/.test(m[1]) || /inputs\.version/.test(m[1])) out.push("the release-lock assertion is not gated on inputs.release_lock alone");

  for (const [name, text] of [["ci-electron.yml", w.ciElectron], ["ci-e2e-electron.yml", w.e2e]] as const) {
    if (/release_lock/.test(strip(text))) out.push(`${name} must not set release_lock (floating install)`);
  }
  return out;
}

describe("release-lock workflow contract (E16)", () => {
  const read = (p: string) => fs.readFileSync(p, "utf8");
  const real = {
    publish: read(WORKFLOW_PATH),
    reusable: read(REUSABLE_WORKFLOW_PATH),
    ciElectron: read(CI_ELECTRON_WORKFLOW_PATH),
    nightly: read(NIGHTLY_WORKFLOW_PATH),
    e2e: read(E2E_ELECTRON_WORKFLOW_PATH),
  };

  it("the repo's workflows satisfy the contract", () => {
    expect(releaseLockViolations(real)).toEqual([]);
  });

  it("a publish.yml without `release_lock: true` fails the contract", () => {
    const broken = { ...real, publish: real.publish.replace(/^\s{6}release_lock:\s*true\s*$/m, "") };
    expect(releaseLockViolations(broken).join("\n")).toContain("publish.yml electron job");
  });

  it("an assertion gated on the version string instead of `release_lock` fails the contract", () => {
    const broken = {
      ...real,
      reusable: real.reusable.replace("if: ${{ inputs.release_lock }}\n        env:\n          RELEASE_VERSION", "if: ${{ inputs.version != '' }}\n        env:\n          RELEASE_VERSION"),
    };
    expect(releaseLockViolations(broken).join("\n")).toContain("assertion is not gated");
  });

  it("an on-demand caller that sets `release_lock` fails the contract", () => {
    const broken = { ...real, ciElectron: `${real.ciElectron}\n      release_lock: true\n` };
    expect(releaseLockViolations(broken).join("\n")).toContain("ci-electron.yml must not set release_lock");
  });
});

// ── Release-gate clause 6: the release path never enables the budget lane ───
// (change: schedule-release-rehearsal, design D5). `pnpm test` stops collecting
// `*.budget.test.*` unless RUN_BUDGET_TESTS=1 (change: stabilize-blocking-test-lanes),
// so the tag gate is only the full suite minus the budget lane for as long as
// nothing on the release path sets it. Only full-line `#` comments are excluded.

const BUDGET_TOKENS = /RUN_BUDGET_TESTS|test:budget/;
const codeLines = (text: string): string[] => text.split("\n").filter((l) => !/^\s*#/.test(l));

/** Root script names a text runs: `pnpm test`, `pnpm|npm run <name>`; a call with `--workspace` is not followed. */
function rootScriptCalls(text: string): string[] {
  const names: string[] = [];
  for (const line of codeLines(text)) {
    for (const m of line.matchAll(/\b(?:pnpm|npm)\s+run\s+([\w:.-]+)([^\n&|;]*)/g)) {
      if (!/--workspace\b/.test(m[2])) names.push(m[1]);
    }
    if (/\bpnpm\s+test\b/.test(line)) names.push("test");
  }
  return names;
}

/**
 * Every place on the release path that mentions the budget lane, as
 * `<file>: <line>` strings. `workflows` maps a file name under `.github/workflows/`
 * to its text and must hold `publish.yml` plus every local reusable workflow it calls.
 */
function budgetLaneViolations(workflows: Record<string, string>, rootScripts: Record<string, string>): string[] {
  const out: string[] = [];
  const names = new Set<string>(["publish.yml"]);
  for (const m of (workflows["publish.yml"] ?? "").matchAll(/^\s*uses:\s*\.\/\.github\/workflows\/([^\s#]+)\s*(?:#.*)?$/gm)) names.add(m[1]);
  const calls: string[] = [];
  for (const name of names) {
    const text = workflows[name];
    if (text === undefined) throw new Error(`release-gate clause 6: ${name} is called by publish.yml but was not provided`);
    for (const line of codeLines(text)) if (BUDGET_TOKENS.test(line)) out.push(`${name}: ${line.trim()}`);
    calls.push(...rootScriptCalls(text));
  }
  const seen = new Set<string>();
  const queue = [...calls, "postinstall"];
  while (queue.length > 0) {
    const name = queue.shift() as string;
    if (seen.has(name) || typeof rootScripts[name] !== "string") continue;
    seen.add(name);
    if (BUDGET_TOKENS.test(rootScripts[name])) out.push(`package.json: script "${name}": ${rootScripts[name]}`);
    queue.push(...rootScriptCalls(rootScripts[name]));
  }
  return out;
}

function assertNoBudgetLane(workflows: Record<string, string>, rootScripts: Record<string, string>): void {
  const bad = budgetLaneViolations(workflows, rootScripts);
  if (bad.length > 0) {
    throw new Error(
      "The release path MUST NOT enable the budget lane: RUN_BUDGET_TESTS / test:budget found in\n" +
        bad.map((b) => `  - ${b}`).join("\n") +
        "\nThe tag gate runs `pnpm test`, which does not collect *.budget.test.* unless RUN_BUDGET_TESTS=1. " +
        "See change: schedule-release-rehearsal (release-gate clause 6).",
    );
  }
}

describe("publish.yml — release-gate clause 6: no budget lane on the release path (schedule-release-rehearsal)", () => {
  const read = (name: string) => fs.readFileSync(path.join(REPO_ROOT, ".github", "workflows", name), "utf8");
  const real = () => {
    const workflows: Record<string, string> = { "publish.yml": read("publish.yml") };
    for (const m of workflows["publish.yml"].matchAll(/^\s*uses:\s*\.\/\.github\/workflows\/([^\s#]+)\s*(?:#.*)?$/gm)) workflows[m[1]] = read(m[1]);
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> };
    return { workflows, scripts: pkg.scripts };
  };
  const base = () => {
    const { workflows, scripts } = real();
    return { workflows: { ...workflows }, scripts: { ...scripts } };
  };

  it("E64: the real publish.yml, its callees and the root scripts pass all six clauses", () => {
    const { workflows, scripts } = real();
    expect(Object.keys(workflows)).toEqual(expect.arrayContaining(["publish.yml", "_smoke.yml", "_electron-build.yml"]));
    expect(() => assertNoBudgetLane(workflows, scripts)).not.toThrow();
  });

  it("E65: the ci-checks comment may name RUN_BUDGET_TESTS on full-line # comments", () => {
    const { workflows, scripts } = base();
    workflows["publish.yml"] += "\n  # RUN_BUDGET_TESTS=1 and *.budget.test.* are not set here\n";
    expect(() => assertNoBudgetLane(workflows, scripts)).not.toThrow();
  });

  it("E66: a trailing comment is code: only full-line # comments are excluded", () => {
    const { workflows, scripts } = base();
    workflows["publish.yml"] += "\n        run: pnpm test  # RUN_BUDGET_TESTS is never set here\n";
    expect(() => assertNoBudgetLane(workflows, scripts)).toThrow(/RUN_BUDGET_TESTS[\s\S]*publish\.yml: run: pnpm test/);
  });

  it("E67: a workflow-level env of RUN_BUDGET_TESTS fails naming publish.yml and the change", () => {
    const { workflows, scripts } = base();
    workflows["publish.yml"] = `env:\n  RUN_BUDGET_TESTS: "1"\n${workflows["publish.yml"]}`;
    expect(() => assertNoBudgetLane(workflows, scripts)).toThrow(/RUN_BUDGET_TESTS[\s\S]*publish\.yml[\s\S]*schedule-release-rehearsal/);
  });

  it("E68: a callee step env fails naming _electron-build.yml", () => {
    const { workflows, scripts } = base();
    workflows["_electron-build.yml"] += "\n        env: { RUN_BUDGET_TESTS: 1 }\n";
    expect(() => assertNoBudgetLane(workflows, scripts)).toThrow(/_electron-build\.yml/);
  });

  it("E69: RUN_BUDGET_TESTS written to GITHUB_ENV in a callee fails naming _smoke.yml", () => {
    const { workflows, scripts } = base();
    workflows["_smoke.yml"] += '\n        run: echo "RUN_BUDGET_TESTS=1" >> "$GITHUB_ENV"\n';
    expect(() => assertNoBudgetLane(workflows, scripts)).toThrow(/_smoke\.yml/);
  });

  it("E70: running test:budget in publish.yml fails naming RUN_BUDGET_TESTS and publish.yml", () => {
    const { workflows, scripts } = base();
    workflows["publish.yml"] += "\n        run: pnpm run test:budget\n";
    expect(() => assertNoBudgetLane(workflows, scripts)).toThrow(/RUN_BUDGET_TESTS[\s\S]*publish\.yml/);
  });

  it("E71: a budget env on a root script the release runs fails naming package.json", () => {
    const { workflows, scripts } = base();
    scripts["test:parallel"] = `RUN_BUDGET_TESTS=1 ${scripts["test:parallel"]}`;
    expect(() => assertNoBudgetLane(workflows, scripts)).toThrow(/package\.json/);
  });

  // change: prevent-flaky-tests (test-plan E9): `test` goes through scripts/test-run.mjs to `test:suite`.
  it("the `test` script still reaches both boundary checks and both test phases", () => {
    const { scripts } = real();
    expect(scripts.test).toBe("node scripts/test-run.mjs npm run test:suite --");
    expect(rootScriptCalls(scripts.test)).toEqual(["test:suite"]);
    expect(scripts["test:suite"]).toContain("node scripts/check-subagent-boundary.mjs && node scripts/check-flows-boundary.mjs");
    expect(rootScriptCalls(scripts["test:suite"])).toEqual(["test:parallel", "test:real-process"]);
  });

  it.each(["test", "test:suite", "test:parallel", "test:real-process"])("a budget env on `%s`, reached from `pnpm test`, fails", (name) => {
    const { scripts } = base();
    scripts[name] = `RUN_BUDGET_TESTS=1 ${scripts[name]}`;
    expect(() => assertNoBudgetLane({ "publish.yml": "run: pnpm test" }, scripts)).toThrow(`script "${name}"`);
  });

  it("E72: the root postinstall is followed", () => {
    const { workflows, scripts } = base();
    scripts.postinstall = `${scripts.postinstall ?? "true"} && npm run test:budget`;
    expect(() => assertNoBudgetLane(workflows, scripts)).toThrow(/package\.json/);
  });

  it("E73: root scripts are followed through npm run", () => {
    const { workflows, scripts } = base();
    scripts.lint = `${scripts.lint} && npm run lint:extra`;
    scripts["lint:extra"] = "RUN_BUDGET_TESTS=1 true";
    expect(() => assertNoBudgetLane(workflows, scripts)).toThrow(/package\.json/);
  });

  it("E74: a script cycle terminates and passes", () => {
    const { workflows, scripts } = base();
    scripts.a = "npm run b";
    scripts.b = "npm run a";
    scripts.lint = "npm run a";
    expect(() => assertNoBudgetLane(workflows, scripts)).not.toThrow();
  });

  it("E75: a script reached only through --workspace is not followed (T-B15 gap 3)", () => {
    const { workflows, scripts } = base();
    scripts["build:app"] = "RUN_BUDGET_TESTS=1 true";
    workflows["publish.yml"] += "\n        run: npm run build:app --workspace=@blackbelt-technology/pi-dashboard-web\n";
    expect(() => assertNoBudgetLane(workflows, scripts)).not.toThrow();
  });

  it("E76: a name that is not a root script is skipped without an exception", () => {
    const { workflows, scripts } = base();
    workflows["publish.yml"] += "\n        run: pnpm run not-a-root-script\n";
    expect(() => assertNoBudgetLane(workflows, scripts)).not.toThrow();
  });

  it("E77: a new local reusable workflow called by publish.yml is scanned", () => {
    const { workflows, scripts } = base();
    workflows["publish.yml"] += "\n    new-callee:\n      uses: ./.github/workflows/_new.yml\n";
    workflows["_new.yml"] = "jobs:\n  x:\n    env:\n      RUN_BUDGET_TESTS: 1\n";
    expect(() => assertNoBudgetLane(workflows, scripts)).toThrow(/_new\.yml/);
  });
});

// ── Runtime-asset callee + release call (change: rehearse-runtime-asset-matrix) ──
// design D1/D6: the release `runtime-asset` job is a `uses:` call of the
// reusable `_runtime-asset.yml` (release mode: no registry_url). The callee
// keeps the release steps (install, build, upload) and never restores a cache.
// Checked on the parsed YAML; violations name the job/step and the field.
const RUNTIME_ASSET_CALLEE_PATH = path.join(REPO_ROOT, ".github", "workflows", "_runtime-asset.yml");
const ELECTRON_BUILD_PATH = path.join(REPO_ROOT, ".github", "workflows", "_electron-build.yml");

type GhStep = { name?: string; uses?: string; run?: string; if?: string; "working-directory"?: string; with?: Record<string, unknown> };

function releaseCallViolations(publishText: string): string[] {
  const out: string[] = [];
  const j = parseYaml(publishText)?.jobs?.["runtime-asset"];
  if (!j) return ["runtime-asset: job missing"];
  const needs: string[] = Array.isArray(j.needs) ? j.needs : j.needs ? [j.needs] : [];
  if (j.uses !== "./.github/workflows/_runtime-asset.yml") out.push(`runtime-asset: uses must be ./.github/workflows/_runtime-asset.yml (got ${JSON.stringify(j.uses)})`);
  if (!needs.includes("publish")) out.push(`runtime-asset: needs must contain publish (got ${JSON.stringify(needs)})`);
  if (j.with?.ref !== "${{ needs.resolve.outputs.tag }}") out.push(`runtime-asset: with.ref must be \${{ needs.resolve.outputs.tag }} (got ${JSON.stringify(j.with?.ref)})`);
  if (j.with?.version !== "${{ needs.resolve.outputs.version }}") out.push(`runtime-asset: with.version must be \${{ needs.resolve.outputs.version }} (got ${JSON.stringify(j.with?.version)})`);
  if (j.with && "registry_url" in j.with) out.push("runtime-asset: release call must not pass registry_url (release mode)");
  if (j.if !== "${{ !cancelled() && needs.publish.result == 'success' }}") out.push(`runtime-asset: if must be \${{ !cancelled() && needs.publish.result == 'success' }} (got ${JSON.stringify(j.if)})`);
  return out;
}

const stepName = (s: GhStep, i: number) => `step ${i} (${s.name ?? s.uses ?? s.run ?? "?"})`;

function calleeStepViolations(calleeText: string): string[] {
  const out: string[] = [];
  const job = parseYaml(calleeText)?.jobs?.build;
  if (!job) return ["_runtime-asset.yml: job build missing"];
  const steps: GhStep[] = job.steps ?? [];
  const expectedTimeout = "${{ inputs.registry_url != '' && 60 || 45 }}";
  if (job["timeout-minutes"] !== expectedTimeout) out.push(`_runtime-asset.yml build: timeout-minutes must be exactly ${expectedTimeout} (got ${JSON.stringify(job["timeout-minutes"])})`);

  const rootInstalls = steps.map((s, i) => [s, i] as const).filter(([s]) => /^pnpm install\b/.test(String(s.run ?? "")) && !s["working-directory"]);
  if (rootInstalls.length !== 1) out.push(`_runtime-asset.yml: expected exactly one root pnpm install step (got ${rootInstalls.length})`);
  for (const [s, i] of rootInstalls) {
    const run = String(s.run).trim();
    for (const flag of ["--frozen-lockfile", "--ignore-scripts"]) if (!run.split(/\s+/).includes(flag)) out.push(`_runtime-asset.yml ${stepName(s, i)}: root install is missing ${flag}`);
    if (run !== "pnpm install --frozen-lockfile --ignore-scripts") out.push(`_runtime-asset.yml ${stepName(s, i)}: root install must be exactly pnpm install --frozen-lockfile --ignore-scripts`);
  }

  const builds = steps.map((s, i) => [s, i] as const).filter(([s]) => String(s.run ?? "").includes("scripts/build-runtime-asset.mjs"));
  const buildLine = "node --import tsx scripts/build-runtime-asset.mjs --version ${{ inputs.version }} --out dist-runtime";
  if (builds.length !== 1) out.push(`_runtime-asset.yml: expected exactly one build-runtime-asset.mjs step (got ${builds.length})`);
  for (const [s, i] of builds) if (String(s.run).trim() !== buildLine) out.push(`_runtime-asset.yml ${stepName(s, i)}: build-runtime-asset.mjs step must run exactly ${buildLine}`);

  const uploads = steps.map((s, i) => [s, i] as const).filter(([s]) => String(s.uses ?? "").startsWith("actions/upload-artifact"));
  if (uploads.length !== 1) out.push(`_runtime-asset.yml: expected exactly one upload step (got ${uploads.length})`);
  for (const [s, i] of uploads) {
    if (s.with?.name !== "electron-runtime-${{ matrix.platform }}-${{ matrix.arch }}") out.push(`_runtime-asset.yml upload ${stepName(s, i)}: name must be electron-runtime-\${{ matrix.platform }}-\${{ matrix.arch }} (got ${JSON.stringify(s.with?.name)})`);
    if (s.with?.["if-no-files-found"] !== "error") out.push(`_runtime-asset.yml upload ${stepName(s, i)}: if-no-files-found must be error`);
  }

  steps.forEach((s, i) => {
    if (/^actions\/cache(\/|@)/.test(String(s.uses ?? ""))) out.push(`_runtime-asset.yml ${stepName(s, i)}: uses a dependency cache (${s.uses})`);
    for (const k of ["cache", "enable-cache", "bundler-cache", "cache-from", "cache-to"]) {
      const v = s.with?.[k];
      if (v !== undefined && v !== null && v !== false && String(v).trim() !== "") out.push(`_runtime-asset.yml ${stepName(s, i)}: carries cache key with.${k}`);
    }
  });
  return out;
}

/** The retired darwin-arm64 runner label, assembled so the repo-wide grep (test-plan #X7) stays clean. */
const RETIRED_MACOS = ["macos", "14"].join("-");
/** Non-comment lines naming the retired runner label. */
function retiredRunnerLines(files: Record<string, string>): string[] {
  const out: string[] = [];
  for (const [file, text] of Object.entries(files))
    text.split("\n").forEach((line, i) => {
      if (/^\s*#/.test(line)) return;
      if (new RegExp(`\\b${RETIRED_MACOS}\\b`).test(line)) out.push(`${file}:${i + 1}: ${line.trim()}`);
    });
  return out;
}

describe("runtime-asset callee + release call (rehearse-runtime-asset-matrix)", () => {
  const publish = fs.readFileSync(WORKFLOW_PATH, "utf8");
  const callee = fs.readFileSync(RUNTIME_ASSET_CALLEE_PATH, "utf8");
  const electron = fs.readFileSync(ELECTRON_BUILD_PATH, "utf8");
  const mutPublish = (fn: (j: Record<string, any>) => void) => {
    const doc = parseYaml(publish);
    fn(doc.jobs["runtime-asset"]);
    return JSON.stringify(doc); // JSON is valid YAML
  };
  const mutCallee = (fn: (steps: GhStep[], job: Record<string, any>) => void) => {
    const doc = parseYaml(callee);
    fn(doc.jobs.build.steps, doc.jobs.build);
    return JSON.stringify(doc);
  };
  const find = (steps: GhStep[], pred: (s: GhStep) => boolean) => steps.find(pred) as GhStep;
  const rootInstall = (steps: GhStep[]) => find(steps, (s) => /^pnpm install\b/.test(String(s.run ?? "")) && !s["working-directory"]);
  const upload = (steps: GhStep[]) => find(steps, (s) => String(s.uses ?? "").startsWith("actions/upload-artifact"));
  const setupNode = (steps: GhStep[]) => find(steps, (s) => String(s.uses ?? "").startsWith("actions/setup-node"));

  it("E5: release job calls the callee in release mode; github-release still gates on it", () => {
    expect(releaseCallViolations(publish)).toEqual([]);
    expect(calleeStepViolations(callee)).toEqual([]);
    const gh = parseYaml(publish).jobs["github-release"];
    expect(gh.needs).toContain("runtime-asset");
    expect(gh.if).toContain("needs.runtime-asset.result == 'success'");
  });

  it("E6: a release call with ref github.sha fails naming runtime-asset and ref", () => {
    const v = releaseCallViolations(mutPublish((j) => (j.with.ref = "${{ github.sha }}")));
    expect(v.join("\n")).toMatch(/runtime-asset: with\.ref/);
  });

  it("E7: a release call passing registry_url fails naming registry_url", () => {
    const v = releaseCallViolations(mutPublish((j) => (j.with.registry_url = "http://localhost:4873")));
    expect(v.join("\n")).toMatch(/runtime-asset: .*registry_url/);
  });

  it("E8: a release call without needs publish fails naming publish", () => {
    const v = releaseCallViolations(mutPublish((j) => (j.needs = ["resolve"])));
    expect(v.join("\n")).toMatch(/runtime-asset: needs must contain publish/);
  });

  it("E9: a release call with if always() fails naming if", () => {
    const v = releaseCallViolations(mutPublish((j) => (j.if = "${{ always() }}")));
    expect(v.join("\n")).toMatch(/runtime-asset: if must be/);
  });

  it("E10: dropping an install flag fails naming the missing flag", () => {
    const a = calleeStepViolations(mutCallee((st) => (rootInstall(st).run = "pnpm install --frozen-lockfile")));
    expect(a.join("\n")).toMatch(/missing --ignore-scripts/);
    const b = calleeStepViolations(mutCallee((st) => (rootInstall(st).run = "pnpm install --ignore-scripts")));
    expect(b.join("\n")).toMatch(/missing --frozen-lockfile/);
  });

  it("E11: a changed build line fails naming the build-runtime-asset.mjs step", () => {
    const v = calleeStepViolations(
      mutCallee((st) => {
        const s = find(st, (x) => String(x.run ?? "").includes("build-runtime-asset.mjs"));
        s.run = String(s.run).replace("--out dist-runtime", "--out dist");
      }),
    );
    expect(v.join("\n")).toMatch(/build-runtime-asset\.mjs step must run exactly/);
  });

  it("E12: upload if-no-files-found warn, or a renamed artifact, fails naming the upload step", () => {
    const a = calleeStepViolations(mutCallee((st) => (upload(st).with!["if-no-files-found"] = "warn")));
    expect(a.join("\n")).toMatch(/upload .*if-no-files-found/);
    const b = calleeStepViolations(mutCallee((st) => (upload(st).with!.name = "runtime-${{ matrix.platform }}-${{ matrix.arch }}")));
    expect(b.join("\n")).toMatch(/upload .*name must be electron-runtime-/);
  });

  it("E13: a cache in the callee (setup-node cache, actions/cache) fails naming the step", () => {
    const a = calleeStepViolations(mutCallee((st) => (setupNode(st).with!.cache = "pnpm")));
    expect(a.join("\n")).toMatch(/actions\/setup-node.*cache key with\.cache/);
    const b = calleeStepViolations(mutCallee((st) => st.splice(2, 0, { uses: "actions/cache@v4", with: { path: "~/.pnpm-store", key: "k" } })));
    expect(b.join("\n")).toMatch(/actions\/cache@v4.*dependency cache/);
  });

  it("E16: the callee timeout is exactly the two-mode expression", () => {
    expect(calleeStepViolations(mutCallee((_s, j) => (j["timeout-minutes"] = 60))).join("\n")).toMatch(/timeout-minutes/);
    expect(calleeStepViolations(mutCallee((_s, j) => (j["timeout-minutes"] = "${{ inputs.registry_url != '' && 60 || 60 }}"))).join("\n")).toMatch(/timeout-minutes/);
    expect(calleeStepViolations(callee).filter((v) => v.includes("timeout"))).toEqual([]);
  });

  it("E17: the retired macOS arm64 label fails naming file and line", () => {
    const files = { "_runtime-asset.yml": callee, "_electron-build.yml": electron, "publish.yml": publish };
    expect(retiredRunnerLines(files)).toEqual([]);
    const bad = electron.replace('"os":"macos-latest","platform":"darwin"', `"os":"${RETIRED_MACOS}","platform":"darwin"`);
    expect(bad).not.toBe(electron);
    const v = retiredRunnerLines({ ...files, "_electron-build.yml": bad });
    expect(v).toHaveLength(1);
    expect(v[0]).toMatch(/^_electron-build\.yml:\d+:/);
  });

  it("E18: a full-line comment naming the retired label is exempt", () => {
    expect(retiredRunnerLines({ "publish.yml": `${publish}\n# was ${RETIRED_MACOS}\n` })).toEqual([]);
  });
});

// ── Windows update metadata: merge + verify before the upload ────────────
// Both Windows legs emit a `latest.yml`; softprops keys assets by basename, so
// they must be merged into one (x64 first) and the merged file verified
// against the installers BEFORE `softprops/action-gh-release` publishes the
// Release. test-plan #X10. See change: release-pipeline-followups-0-12 (D3).
function winMetadataViolations(publishText: string): string[] {
  const out: string[] = [];
  const steps: GhStep[] = parseYaml(publishText).jobs["github-release"].steps ?? [];
  const idx = (pred: (s: GhStep) => boolean) => steps.findIndex(pred);
  const run = (s: GhStep) => String(s.run ?? "");
  const pip = idx((s) => /pip install --quiet pyyaml/.test(run(s)));
  const mac = idx((s) => /merge-latest-yml\.py "\$\{MAC_YML\[@\]\}"/.test(run(s)));
  const win = idx((s) => /merge-latest-yml\.py "\$\{WIN_YML\[@\]\}"/.test(run(s)));
  // The macOS verify (--platform mac) is a separate step; see macMetadataViolations.
  const verify = idx((s) => /merge-latest-yml\.py --verify/.test(run(s)) && !/--platform mac/.test(run(s)));
  const upload = idx((s) => String(s.uses ?? "").startsWith("softprops/action-gh-release"));

  if (pip < 0) out.push("github-release: no `pip install --quiet pyyaml` step");
  else if (!/latest-mac\.yml/.test(run(steps[pip])) || !/latest\.yml/.test(run(steps[pip]).replace(/latest-mac\.yml/g, "")) || !/electron-\*/.test(run(steps[pip])))
    out.push("github-release: pyyaml install must be guarded on any latest-mac.yml or latest.yml under electron-*");
  if (mac < 0) out.push("github-release: macOS merge step must call scripts/merge-latest-yml.py");
  else if (/pip install/.test(run(steps[mac]))) out.push("github-release: macOS merge step must not install pyyaml itself");
  if (win < 0) out.push("github-release: no Windows merge step calling scripts/merge-latest-yml.py");
  else if (!/find electron-win32-\*[^\n]*\|\| true/.test(run(steps[win]))) out.push("github-release: Windows merge step lacks the `|| true` find guard");
  if (verify < 0) out.push("github-release: no Windows verify step (merge-latest-yml.py --verify)");
  else {
    const v = steps[verify] as GhStep & { env?: Record<string, string> };
    if (!/--version "\$RELEASE_VERSION"/.test(run(v))) out.push("github-release: verify step must pass --version \"$RELEASE_VERSION\"");
    if (v.env?.RELEASE_VERSION !== "${{ needs.resolve.outputs.version }}")
      out.push("github-release: verify step env.RELEASE_VERSION must be needs.resolve.outputs.version");
    if (/\$\{\{/.test(run(v))) out.push("github-release: verify step run: must not interpolate ${{ }} (use env)");
  }
  if (pip >= 0 && ((mac >= 0 && pip > mac) || (win >= 0 && pip > win))) out.push("github-release: pyyaml install must precede both merges");
  if (win >= 0 && verify >= 0 && verify < win) out.push("github-release: verify step must run after the Windows merge");
  if (upload < 0) out.push("github-release: no softprops/action-gh-release step");
  else if (verify >= 0 && verify > upload) out.push("github-release: verify step must run before softprops/action-gh-release");
  return out;
}

describe("publish.yml — Windows update metadata merge + verify (release-pipeline-followups-0-12)", () => {
  const publish = fs.readFileSync(WORKFLOW_PATH, "utf8");

  it("X10: the real publish.yml merges and verifies Windows metadata before the upload", () => {
    expect(winMetadataViolations(publish)).toEqual([]);
  });

  it("X10: moving the verify step after softprops fails naming github-release", () => {
    const doc = parseYaml(publish);
    const steps: GhStep[] = doc.jobs["github-release"].steps;
    const vi = steps.findIndex((s) => /merge-latest-yml\.py --verify/.test(String(s.run ?? "")));
    expect(vi).toBeGreaterThan(-1);
    const [v] = steps.splice(vi, 1);
    steps.push(v);
    const out = winMetadataViolations(JSON.stringify(doc));
    expect(out.join("\n")).toMatch(/^github-release: verify step must run before softprops/m);
  });
});

describe("publish.yml — the release gate runs the slow tier (purge-low-signal-tests: E28)", () => {
  const pub = parseYaml(fs.readFileSync(WORKFLOW_PATH, "utf8")) as { jobs: Record<string, { steps?: { run?: string; env?: Record<string, string> }[] }> };
  const testStep = (pub.jobs["ci-checks"].steps ?? []).find((s) => /pnpm test\b/.test(s.run ?? ""));

  it("E28: the ci-checks test step sets the lane switch and its run line is unchanged", () => {
    expect(testStep, "ci-checks has a `pnpm test` step").toBeDefined();
    expect(testStep?.env?.["RUN_SLOW_TESTS"]).toBe("1");
    expect(testStep?.run?.trim()).toBe("pnpm test || node scripts/rerun-failed-tests.mjs");
  });

  it("E28: no other publish.yml job sets the lane switch", () => {
    for (const [name, job] of Object.entries(pub.jobs)) {
      if (name === "ci-checks") continue;
      expect(JSON.stringify(job), name).not.toMatch(/RUN_SLOW_TESTS/);
    }
  });

  it("E28: the budget lane stays out (no RUN_BUDGET_TESTS / test:budget outside comments)", () => {
    const code = fs
      .readFileSync(WORKFLOW_PATH, "utf8")
      .split("\n")
      .filter((l) => !/^\s*#/.test(l))
      .join("\n");
    expect(code).not.toMatch(/RUN_BUDGET_TESTS|test:budget/);
  });
});

// ── macOS update ZIP: build invocations + publish wiring ─────────────────
// MacUpdater throws ERR_UPDATER_ZIP_FILE_NOT_FOUND unless latest-mac.yml lists
// a .zip. The target list lives in electron-builder.yml (mac.target: [dmg, zip]);
// an explicit CLI target (`--mac dmg`) would override it, so both darwin call
// sites must name none. publish.yml merges latest-mac.yml in a sorted,
// locale-independent order and verifies it fail-closed before the upload.
// test-plan #E2, #E14. See change: add-macos-update-zip (D1, D3).
const BUILD_INSTALLER_PATH = path.join(REPO_ROOT, "packages", "electron", "scripts", "build-installer.sh");

/** Every `electron-builder --mac …` invocation (continuation lines joined). */
function macBuilderInvocations(text: string): string[] {
  const joined = text.replace(/\\\r?\n\s*/g, " ");
  return joined
    .split("\n")
    .filter((l) => /electron-builder\s+--mac\b/.test(l) && !/^\s*#/.test(l));
}

describe("darwin electron-builder invocations name no mac target (add-macos-update-zip E2)", () => {
  const ci = fs.readFileSync(REUSABLE_WORKFLOW_PATH, "utf8");
  const local = fs.readFileSync(BUILD_INSTALLER_PATH, "utf8");

  for (const [label, text, artifact] of [
    ["_electron-build.yml", ci, "-c.mac.artifactName='PI-Dashboard-${version}-${{ matrix.arch }}.${ext}'"],
    ["build-installer.sh", local, '-c.mac.artifactName="PI-Dashboard-\\${version}-${target_arch}.\\${ext}"'],
  ] as const) {
    it(`${label}: electron-builder --mac --prepackaged with no dmg/zip token, arch artifactName kept`, () => {
      const inv = macBuilderInvocations(text);
      expect(inv).toHaveLength(1);
      expect(inv[0]).toMatch(/electron-builder\s+--mac\s+--prepackaged\b/);
      expect(inv[0]).not.toMatch(/--mac\s+(dmg|zip)\b/);
      expect(inv[0]).not.toMatch(/\s(dmg|zip)(\s|$)/);
      expect(inv[0]).toContain(artifact);
      expect(inv[0]).toContain("--publish never");
    });
  }
});

function macMetadataViolations(publishText: string): string[] {
  const out: string[] = [];
  const steps: GhStep[] = parseYaml(publishText).jobs["github-release"].steps ?? [];
  const run = (s: GhStep) => String(s.run ?? "");
  const merge = steps.findIndex((s) => /merge-latest-yml\.py "\$\{MAC_YML\[@\]\}"/.test(run(s)));
  const verify = steps.findIndex((s) => /merge-latest-yml\.py --verify[^\n]*--platform mac/.test(run(s)));
  const assert = steps.findIndex((s) => s.name === "Assert update metadata present for each installer");
  const upload = steps.findIndex((s) => String(s.uses ?? "").startsWith("softprops/action-gh-release"));

  if (merge < 0) out.push("github-release: no macOS merge step");
  else if (!/find electron-darwin-\*[^\n]*\|\s*LC_ALL=C sort/.test(run(steps[merge])))
    out.push("github-release: macOS merge find must be piped to LC_ALL=C sort");
  if (verify < 0) out.push("github-release: no macOS verify step (merge-latest-yml.py --verify … --platform mac)");
  else {
    const v = steps[verify] as GhStep & { env?: Record<string, string> };
    if (v.name !== "Verify merged macOS update metadata") out.push("github-release: macOS verify step must be named 'Verify merged macOS update metadata'");
    if (!/--version "\$RELEASE_VERSION"/.test(run(v))) out.push("github-release: macOS verify must pass --version \"$RELEASE_VERSION\"");
    if (v.env?.RELEASE_VERSION !== "${{ needs.resolve.outputs.version }}")
      out.push("github-release: macOS verify env.RELEASE_VERSION must be needs.resolve.outputs.version");
    if (!/electron-darwin-\*/.test(run(v))) out.push("github-release: macOS verify must scope its dirs to electron-darwin-*");
    if (/\$\{\{/.test(run(v))) out.push("github-release: macOS verify run: must not interpolate ${{ }} (use env)");
    if (merge >= 0 && verify < merge) out.push("github-release: macOS verify must run after the macOS merge");
    if (upload >= 0 && verify > upload) out.push("github-release: macOS verify must run before softprops/action-gh-release");
  }
  if (assert < 0) out.push("github-release: no 'Assert update metadata present for each installer' step");
  else if (!/electron-darwin-\*[\s\S]*\*\.dmg[\s\S]*\*\.zip/.test(run(steps[assert])))
    out.push("github-release: assert step needs a dmg⇒zip check scoped to electron-darwin-*");
  if (upload < 0) out.push("github-release: no softprops/action-gh-release step");
  return out;
}

describe("publish.yml — macOS update metadata merge + verify (add-macos-update-zip E14)", () => {
  const publish = fs.readFileSync(WORKFLOW_PATH, "utf8");
  const mutate = (fn: (steps: GhStep[]) => void) => {
    const doc = parseYaml(publish);
    fn(doc.jobs["github-release"].steps);
    return JSON.stringify(doc);
  };
  const isVerify = (s: GhStep) => /--platform mac/.test(String(s.run ?? ""));

  it("the real publish.yml sorts, verifies before the upload and pairs dmg⇒zip", () => {
    expect(macMetadataViolations(publish)).toEqual([]);
  });

  it("an unsorted macOS merge find fails", () => {
    const v = macMetadataViolations(
      mutate((steps) => {
        const s = steps.find((x) => /MAC_YML\[@\]/.test(String(x.run ?? "")) && !isVerify(x))!;
        s.run = String(s.run).replace(/\s*\|\s*LC_ALL=C sort/, "");
      }),
    );
    expect(v.join("\n")).toMatch(/LC_ALL=C sort/);
  });

  it("moving the macOS verify after softprops fails", () => {
    const v = macMetadataViolations(
      mutate((steps) => {
        const i = steps.findIndex(isVerify);
        const [s] = steps.splice(i, 1);
        steps.push(s);
      }),
    );
    expect(v.join("\n")).toMatch(/before softprops/);
  });

  it("dropping the dmg⇒zip pairing fails", () => {
    const v = macMetadataViolations(
      mutate((steps) => {
        const s = steps.find((x) => x.name === "Assert update metadata present for each installer")!;
        s.run = String(s.run).replace(/\*\.zip/g, "*.nope");
      }),
    );
    expect(v.join("\n")).toMatch(/dmg⇒zip/);
  });
});
