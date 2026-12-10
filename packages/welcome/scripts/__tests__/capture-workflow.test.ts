// @vitest-environment node
/**
 * Contract of `.github/workflows/ci-welcome-shots.yml` (task 5.7): the visual-drift job is path-filtered on the client
 * and welcome packages, advisory (never blocks a PR), tears its harness down on every path, reports drift as warning
 * annotations through the diff CLI, and uploads the diff as an artifact. Text-level checks: the workflow itself only
 * runs on GitHub.
 * @structural-pin reads the workflow file as text; the assertions pin the advisory-by-construction contract, not behaviour.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { annotation } from "../../capture/diff";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const yaml = readFileSync(path.join(repo, ".github", "workflows", "ci-welcome-shots.yml"), "utf8");

describe("ci-welcome-shots workflow", () => {
  it("is path-filtered on the client + welcome packages (and itself) for pull requests", () => {
    const paths = /pull_request:[\s\S]*?paths:\n((?:\s+- .+\n)+)/.exec(yaml)?.[1] ?? "";
    expect(paths).toContain('"packages/client/**"');
    expect(paths).toContain('"packages/welcome/**"');
    expect(yaml).toMatch(/^ {2}workflow_dispatch:/m);
  });

  it("is advisory: continue-on-error, bounded, read-only token", () => {
    expect(yaml).toMatch(/^ {4}continue-on-error: true$/m);
    expect(yaml).toMatch(/^ {4}timeout-minutes: \d+$/m);
    expect(yaml).toMatch(/^permissions:\n {2}contents: read$/m);
  });

  it("captures through the harness orchestrator and diffs against the committed shipped shots", () => {
    expect(yaml).toContain("packages/welcome/capture/orchestrate.mjs");
    expect(yaml).toContain("packages/welcome/capture/diff.ts");
    expect(yaml).toContain("--baseline packages/server/welcome/shots");
    expect(yaml).toMatch(/TEST_COPY_MODE: "1"/);
  });

  it("always uploads the artifact and always tears the harness down", () => {
    expect(yaml).toMatch(/name: Upload shots \+ diff\n\s+if: \$\{\{ always\(\) \}\}\n\s+uses: actions\/upload-artifact@v4/);
    expect(yaml).toMatch(/name: Tear down the harness\n\s+if: \$\{\{ always\(\) \}\}/);
  });

  it("drift is reported as ::warning annotations (never ::error)", () => {
    expect(annotation({ file: "en/dark/anatomy.webp", kind: "changed", ratio: 0.5 })).toMatch(/^::warning /);
    expect(yaml).not.toContain("::error");
  });
});
