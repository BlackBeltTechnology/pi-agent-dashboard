/**
 * `scripts/spec-collateral.mjs` is a wrapper over the package (SEAM-C, S7): the wrapper and
 * `openspec-pipeline spec-collateral` must agree byte-for-byte on stdout and on the exit code.
 * See change: add-portable-openspec-pipeline (test-plan #S7).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ensureDist, REPO_ROOT, runCli } from "./helpers/dist.ts";

const WRAPPER = path.join(REPO_ROOT, "scripts", "spec-collateral.mjs");
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "collateral-wrapper-"));
afterAll(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));
beforeAll(() => ensureDist());

const write = (root: string, rel: string, body: string) => {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body);
};
const spec = (name: string, body: string) =>
  `# ${name}\n\n## Purpose\n\nx\n\n## Requirements\n\n### Requirement: ${name}\n\n${body}\n\n#### Scenario: s\n- **WHEN** a\n- **THEN** b\n`;

/** One active change that names an identifier an unrelated main spec also uses, plus filler capabilities. */
function fixture(): string {
  const root = path.join(tmpRoot, "repo");
  for (let i = 0; i < 30; i++) write(root, `openspec/specs/filler-${i}/spec.md`, spec(`Filler ${i}`, "plain words only"));
  write(root, "openspec/specs/other-cap/spec.md", spec("Uses it", "Calls `sharedHelperName` on every request."));
  write(root, "openspec/changes/the-change/proposal.md", "# p\n\nThis change removes `sharedHelperName` entirely.\n");
  write(root, "openspec/changes/the-change/specs/own-cap/spec.md", spec("Own", "Something else."));
  return root;
}

const wrapper = (cwd: string, args: string[]) => spawnSync(process.execPath, [WRAPPER, ...args], { cwd, encoding: "utf8" });

describe("S7 spec-collateral wrapper", () => {
  it("prints byte-identical stdout and the same exit code as the package subcommand (markdown + --json)", () => {
    const cwd = fixture();
    for (const args of [["--change", "the-change"], ["--change", "the-change", "--json"], ["--change", "the-change", "--top", "1"]]) {
      const w = wrapper(cwd, args);
      const p = runCli(["spec-collateral", ...args], { cwd });
      expect(w.status, w.stderr).toBe(0);
      expect(w.stdout).toBe(p.stdout);
      expect(w.status).toBe(p.status);
    }
    // the scan actually found the fixture's candidate (not a vacuous equality of two empty outputs)
    expect(wrapper(cwd, ["--change", "the-change"]).stdout).toContain("sharedHelperName");
  });

  it("agrees on failures too: unknown change → same exit code (2), same stderr", () => {
    const cwd = fixture();
    const w = wrapper(cwd, ["--change", "nope"]);
    const p = runCli(["spec-collateral", "--change", "nope"], { cwd });
    expect(w.status).toBe(2);
    expect(p.status).toBe(2);
    expect(w.stderr).toBe(p.stderr);
    expect(w.stdout).toBe(p.stdout);
  });

  it("the wrapper still re-exports the pure functions the scan's own tests drive", async () => {
    const mod = await import(WRAPPER);
    expect(Object.keys(mod).sort()).toEqual(
      ["deltaTouchedRequirements", "extractIdentifiers", "parseRequirements", "renderMarkdown", "scanCollateral"],
    );
  });
});
