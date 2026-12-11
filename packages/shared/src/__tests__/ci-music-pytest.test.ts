/**
 * Repo-lint (#E15, Python half): the quick-tier pytest suites of music-production, video-production
 * footage-redaction and the document-converter engine run as pooled vitest wrappers inside the `unit`
 * shards, not in a `music-pytest` job. A shard installs uv + ffmpeg (and restores the uv cache) only when it
 * runs a `pytest-*.test.ts` wrapper or the selection is unenumerated, and requires the toolchain
 * (`PI_PYTEST_REQUIRED=1`). See change: pool-satellite-ci-jobs (D1, D3); formerly add-music-production-skills D10.
 *
 * @structural-pin the wrappers' install arguments (requirements file, deep-tier ignore) are the contract; they live only as source literals
 */
import fs from "node:fs";
import path from "node:path";
import url from "node:url";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

const here = path.dirname(url.fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(here, "..", "..", "..", "..");
type Step = { id?: string; name?: string; uses?: string; run?: string; if?: string; env?: Record<string, string>; with?: Record<string, string> };
const CI = parseYaml(fs.readFileSync(path.join(REPO_ROOT, ".github", "workflows", "ci.yml"), "utf8")) as { jobs: Record<string, { steps: Step[] }> };
const unit = CI.jobs.unit.steps;
const poolStep = unit.find((s) => s.id === "pool");

describe("ci.yml — pytest wrappers run in the unit shards", () => {
  it("there is no music-pytest job any more", () => {
    expect(CI.jobs).not.toHaveProperty("music-pytest");
  });

  it("the pool step sets `pytest=true` on a pytest-* wrapper in assigned.txt or an unenumerated selection", () => {
    expect(poolStep?.run).toMatch(/grep -qE '\/pytest-\[\^\/\]\*\\\.test\\\.ts\$' assigned\.txt/);
    expect(poolStep?.run).toMatch(/UNENUMERATED.*pytest=true/s);
    expect(poolStep?.run).toContain('echo "pytest=true" >> "$GITHUB_OUTPUT"');
  });

  it("setup-uv, ffmpeg and the pi-uv-cache restore are gated on the pool's pytest flag", () => {
    const gated = (pred: (s: Step) => boolean) => unit.find(pred)?.if;
    expect(gated((s) => s.uses?.startsWith("astral-sh/setup-uv@") ?? false)).toBe("steps.pool.outputs.pytest == 'true'");
    expect(gated((s) => /apt-get install[^\n]*ffmpeg/.test(s.run ?? ""))).toBe("steps.pool.outputs.pytest == 'true'");
    const cache = unit.find((s) => s.uses?.startsWith("actions/cache@") && s.with?.key?.startsWith("pi-uv-"));
    expect(cache?.if).toBe("steps.pool.outputs.pytest == 'true'");
    expect(cache?.with?.path).toBe("${{ steps.pool.outputs.uv_cache }}");
    expect(poolStep?.run).toContain("'pi-uv-cache'");
  });

  it("the vitest step requires the pytest toolchain", () => {
    const vitest = unit.find((s) => s.name === "vitest (assigned files)");
    expect(vitest?.env?.PI_PYTEST_REQUIRED).toBe("1");
  });

  it("the music, video and document-converter wrappers exist", () => {
    for (const f of [
      "packages/music-production/src/__tests__/pytest-quick-tier.test.ts",
      "packages/video-production/src/__tests__/pytest-redaction.test.ts",
      "packages/document-converter/src/__tests__/pytest-engine.test.ts",
    ]) {
      expect(fs.existsSync(path.join(REPO_ROOT, f)), f).toBe(true);
    }
  });

  it("the music wrapper deselects the deep tier and never installs it", () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, "packages/music-production/src/__tests__/pytest-quick-tier.test.ts"), "utf8");
    expect(src).toContain('"test_analysis_deep.py"');
    expect(src).toContain('"requirements-core.txt"');
    expect(src).not.toMatch(/requirements-mir/);
  });
});
