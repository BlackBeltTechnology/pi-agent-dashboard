/**
 * Repo-lint (#X-ci): `ci.yml` runs the quick-tier Python suite of the omni-embed
 * sidecar in an `omni-pytest` job, and never installs the torch/transformers deep
 * tier there. Mirrors `ci-music-pytest.test.ts`.
 * See change: add-omni-embedding-retrieval.
 */
import fs from "node:fs";
import path from "node:path";
import url from "node:url";
import { describe, expect, it } from "vitest";

const here = path.dirname(url.fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(here, "..", "..", "..", "..");
const CI = fs.readFileSync(path.join(REPO_ROOT, ".github", "workflows", "ci.yml"), "utf8");

/** The `omni-pytest:` job block (to the next top-level job or EOF). */
function job(): string {
  const start = CI.search(/^ {2}omni-pytest:\s*$/m);
  expect(start, "ci.yml must define an omni-pytest job").toBeGreaterThan(-1);
  const rest = CI.slice(start + 1);
  const next = rest.search(/^ {2}[A-Za-z0-9_-]+:\s*$/m);
  return next === -1 ? CI.slice(start) : CI.slice(start, start + 1 + next);
}

describe("ci.yml — omni-pytest job", () => {
  it("is parsed as a job with steps", () => {
    const j = job();
    expect(j).toMatch(/^ {4}runs-on:\s*\S+/m);
    expect(j).toMatch(/^ {4}steps:\s*$/m);
  });

  it("installs uv and the quick-tier requirements", () => {
    const j = job();
    expect(j).toMatch(/uses:\s*astral-sh\/setup-uv@/);
    expect(j).toMatch(/uv venv -p 3\.14/);
    expect(j).toMatch(/uv pip install -r packages\/omni-embed\/requirements-core\.txt pytest/);
  });

  it("runs pytest on the omni-embed suite", () => {
    expect(job()).toMatch(/pytest[^\n]*packages\/omni-embed\/tests/);
  });

  it("never installs the deep tier", () => {
    const j = job();
    expect(j).not.toMatch(/requirements-deep/);
    expect(j).not.toMatch(/\btorch\b/);
    expect(j).not.toMatch(/transformers/);
    expect(j).not.toMatch(/--extra\s+deep/);
  });
});
