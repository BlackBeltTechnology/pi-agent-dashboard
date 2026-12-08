/**
 * `dist/cli.js` dispatcher (SEAM-C, S2): the bin runs under plain `node` (no tsx),
 * every subcommand answers `--help` with exit 0 naming itself, and an unknown
 * subcommand fails listing the valid ones. See change: add-portable-openspec-pipeline (test-plan #S2).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { ensureDist, runCli } from "./helpers/dist.ts";

const SUBCOMMANDS = [
  "config",
  "deps-gate",
  "review-prompt",
  "stale-dirs",
  "manifest",
  "ledger",
  "exec",
  "trust",
  "isolate",
  "review",
  "detect",
  "spec-collateral",
];

beforeAll(() => ensureDist());

describe("S2 cli dispatch", () => {
  it("--help exits 0 and lists all twelve subcommands", () => {
    const r = runCli(["--help"]);
    expect(r.status).toBe(0);
    for (const s of SUBCOMMANDS) expect(r.stdout).toContain(s);
  });

  it.each(SUBCOMMANDS)("%s --help exits 0 and names the subcommand", (sub) => {
    const r = runCli([sub, "--help"]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain(sub);
  });

  it("an unknown subcommand exits non-zero listing every valid subcommand", () => {
    const r = runCli(["frobnicate"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("frobnicate");
    for (const s of SUBCOMMANDS) expect(r.stderr).toContain(s);
  });

  it("no subcommand exits non-zero with the usage text", () => {
    const r = runCli([]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("usage: openspec-pipeline");
  });

  it("an inherited Object property is not a subcommand", () => {
    const r = runCli(["constructor"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("unknown subcommand");
  });
});
