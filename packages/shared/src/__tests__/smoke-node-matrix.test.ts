/**
 * Repo-lint — the CI install-smoke matrix covers every SUPPORTED Node major.
 *
 * `_smoke.yml`'s `standalone-install-smoke-linux` is the only Node-major matrix
 * the `server-startup-node-version-guard` spec enforces (`ci.yml` carries a
 * single `node-version: 22` setup-node step and no matrix). Raising the engines
 * cap without adding the matching leg would ship an *asserted* but unvalidated
 * major — exactly the failure mode issue #357 exposed.
 *
 * Since change raise-node-floor-to-26 the supported set is `[26]` (range
 * `>=26.0.0 <27`), plus an exact `26.0.0` floor leg; the Windows leg is pinned
 * to 26 and the EOL-Node-23 boot job is gone (the guard refuses 23).
 *
 * A NEW file rather than an extension of `publish-workflow-contract.test.ts` —
 * that file covers `publish.yml` + `_electron-build.yml` and asserts nothing
 * about `_smoke.yml`.
 *
 * Parsed with the repo's established job-body line-slicing helper, NOT a YAML
 * library: `packages/shared` declares no `yaml` dependency, so an import would
 * resolve only by hoisting from `packages/client` — the exact fragile implicit
 * resolution this change removes for `tsx`. `publish-workflow-contract.test.ts`
 * documents the same deliberate convention for these stable 2-space-indent
 * workflow files.
 *
 * See change: fix-pi-install-node26-and-omit-dev-build (test-plan #E8).
 */
import fs from "node:fs";
import path from "node:path";
import url from "node:url";
import { describe, expect, it } from "vitest";

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..", "..", "..");
const SMOKE_WORKFLOW_PATH = path.join(REPO_ROOT, ".github", "workflows", "_smoke.yml");

const JOB = "standalone-install-smoke-linux";

/**
 * Node majors this repo commits to validating in the install smoke. Update
 * together with root `package.json#engines.node` and the `_smoke.yml` matrix.
 */
const SUPPORTED_NODE_MAJORS = [26];

/** Job-body slice — same helper shape as `publish-workflow-contract.test.ts`. */
function extractJobBlock(yaml: string, jobName: string): string {
  const lines = yaml.split("\n");
  const headerRe = new RegExp(`^  ${jobName}:\\s*$`);
  const start = lines.findIndex((l) => headerRe.test(l));
  if (start === -1) {
    throw new Error(`job '${jobName}' not found in _smoke.yml`);
  }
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

describe("_smoke.yml install matrix covers every supported Node major", () => {
  const yaml = fs.readFileSync(SMOKE_WORKFLOW_PATH, "utf8");
  const jobBlock = extractJobBlock(yaml, JOB);

  const versions = [...jobBlock.matchAll(/^\s*node-version:\s*(\d+(?:\.\d+\.\d+)?)\s*$/gm)].map((m) => m[1]);
  const majors = versions.map((v) => Number(v.split(".")[0]));

  it("declares at least one leg per supported major", () => {
    expect(
      majors.length,
      `No \`node-version:\` scalars found in the ${JOB} matrix. Did the matrix ` +
        "shape change? Update this lint together with the workflow.",
    ).toBeGreaterThan(0);

    expect(
      [...new Set(majors)].sort((a, b) => a - b),
      `The ${JOB} matrix must cover exactly the supported Node majors ` +
        `${SUPPORTED_NODE_MAJORS.join(", ")}. Raising ` +
        "`package.json#engines.node` requires adding the matching smoke legs " +
        "(and this list) in the same change.",
    ).toEqual(SUPPORTED_NODE_MAJORS);
  });

  it("keeps the supported set inside the declared engines range", () => {
    const range = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf-8"),
    ).engines.node;
    const m = String(range).match(/>=(\d+)\.\d+\.\d+\s+<(\d+)/);

    expect(m, `Unexpected engines.node shape: "${range}"`).not.toBeNull();
    const [floorMajor, capMajor] = [Number(m?.[1]), Number(m?.[2])];

    const outside = SUPPORTED_NODE_MAJORS.filter(
      (major) => major < floorMajor || major >= capMajor,
    );

    expect(
      outside,
      `SUPPORTED_NODE_MAJORS lists majors outside package.json#engines.node ` +
        `("${range}"): ${outside.join(", ")}. The smoke matrix must not claim ` +
        "to validate a Node the manifest refuses.",
    ).toEqual([]);
  });
});

// test-plan #E18
describe("_smoke.yml Node 26 only (raise-node-floor-to-26)", () => {
  const yaml = fs.readFileSync(SMOKE_WORKFLOW_PATH, "utf8");

  it("pins an exact 26.0.0 floor leg on Linux", () => {
    expect(extractJobBlock(yaml, JOB)).toMatch(/^\s*node-version:\s*26\.0\.0\s*$/m);
  });

  it("pins the Windows leg to Node 26", () => {
    const win = extractJobBlock(yaml, "standalone-install-smoke-windows");
    expect(win).toMatch(/^\s*node-version:\s*\[26\]\s*$/m);
  });

  it("no longer carries the EOL-Node-23 boot job", () => {
    expect(yaml).not.toMatch(/^  standalone-install-smoke-eol-node23:/m);
  });

  it("no install step relaxes engine-strict", () => {
    const code = yaml.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
    expect(code).not.toContain("engine-strict=false");
  });
});

/**
 * npm 12 defaults `allow-remote=none`, so a published manifest carrying a URL
 * tarball dep fails `npm i -g`. The Node-bundled npm in the legs above may be
 * older, so a dedicated job pins npm 12 and installs the packed tarballs with
 * defaults. See change: fix-npm12-remote-tarball-install.
 */
describe("_smoke.yml installs the packed tarballs under npm 12 defaults", () => {
  const yaml = fs.readFileSync(SMOKE_WORKFLOW_PATH, "utf-8");
  const job = extractJobBlock(yaml, "standalone-install-smoke-npm12");

  it("pins npm 12 and asserts allow-remote is none", () => {
    expect(job).toMatch(/npm i(nstall)? -g npm@12/);
    expect(job).toMatch(/npm config get allow-remote/);
  });

  it("runs the packed-install smoke without overriding allow-remote/allow-git", () => {
    expect(job).toContain("scripts/test-standalone-npm-install.sh");
    expect(job).toContain("--closure-only");
    expect(job).toContain("--resolve-optional");
    expect(job).not.toContain("--legacy-peer-deps");
    expect(job).not.toMatch(/allow-remote\s*=\s*all|--allow-remote|--allow-git|npm_config_allow_(remote|git)/);
  });
});
