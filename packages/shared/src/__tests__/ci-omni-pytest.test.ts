/**
 * Repo-lint (#E15, Python half): the omni-embed sidecar's quick-tier pytest runs as a pooled vitest wrapper
 * (not an `omni-pytest` job) and never installs the torch / transformers deep tier.
 * See change: pool-satellite-ci-jobs (D1); formerly add-omni-embedding-retrieval D10.
 *
 * @structural-pin the wrapper's install arguments (quick-tier requirements, no deep tier) are the contract; they live only as source literals
 */
import fs from "node:fs";
import path from "node:path";
import url from "node:url";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

const here = path.dirname(url.fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(here, "..", "..", "..", "..");
const CI = parseYaml(fs.readFileSync(path.join(REPO_ROOT, ".github", "workflows", "ci.yml"), "utf8")) as { jobs: Record<string, unknown> };
const WRAPPER = path.join(REPO_ROOT, "packages/omni-embed/src/__tests__/pytest-quick-tier.test.ts");

describe("omni-embed quick tier — pooled wrapper", () => {
  it("there is no omni-pytest job any more", () => {
    expect(CI.jobs).not.toHaveProperty("omni-pytest");
  });

  it("the wrapper exists and installs the quick-tier requirements through the shared helper", () => {
    const src = fs.readFileSync(WRAPPER, "utf8");
    expect(src).toContain("test-support/run-pytest.js");
    expect(src).toContain('"requirements-core.txt"');
  });

  it("never installs the deep tier", () => {
    const src = fs.readFileSync(WRAPPER, "utf8");
    expect(src).not.toMatch(/requirements-deep/);
    // Install arguments are string literals; the doc comment may name the deep tier in prose.
    expect(src).not.toMatch(/["'`](torch|transformers)\b/);
    expect(src).not.toMatch(/--extra\s+deep|["'`]deep["'`]/);
  });
});
