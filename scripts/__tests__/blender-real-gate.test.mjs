/**
 * `blender-real` CI gate (change: rehearse-runtime-asset-matrix, D3b;
 * test-plan #E39–#E42). A recording fake stands in for git.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { SKIP_NOTICE, runGate } from "../blender-real-gate.mjs";

let dir;
let outputFile;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "blender-gate-"));
  outputFile = path.join(dir, "github_output");
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

/** Recording git fake: `fetch` returns "", `diff` returns the given file list. */
function fakeGit(files) {
  const calls = [];
  const git = (args) => {
    calls.push(args);
    return args[0] === "diff" ? `${files.join("\n")}\n` : "";
  };
  return { git, calls };
}

const pr = (files) => {
  const { git, calls } = fakeGit(files);
  const log = vi.fn();
  const run = runGate({ event: "pull_request", baseRef: "develop", outputFile, git, log });
  return { run, calls, log, out: fs.readFileSync(outputFile, "utf8") };
};

describe("blender-real gate", () => {
  it("#E39: PR diff touching packages/blender → run=true", () => {
    const { run, calls, log, out } = pr(["packages/blender/src/a.ts"]);
    expect(run).toBe(true);
    expect(out.trimEnd().endsWith("run=true")).toBe(true);
    expect(log).not.toHaveBeenCalled();
    expect(calls).toEqual([
      ["fetch", "--no-tags", "origin", "develop"],
      ["diff", "--name-only", "origin/develop...HEAD"],
    ]);
  });

  it("#E40: PR diff touching only docs → run=false + skip notice", () => {
    const { run, log, out } = pr(["docs/x.md"]);
    expect(run).toBe(false);
    expect(out.trimEnd().endsWith("run=false")).toBe(true);
    expect(log).toHaveBeenCalledWith(SKIP_NOTICE);
    expect(SKIP_NOTICE).toBe("::notice::diff does not touch packages/blender or its inputs; real-runtime leg skipped");
  });

  it("#E41: PR diff touching the assert script → run=true", () => {
    expect(pr(["scripts/assert-blender-real-executed.mjs"]).run).toBe(true);
    expect(pr(["scripts/blender-real-gate.mjs"]).run).toBe(true);
  });

  it("#E42: push event → run=true without running git", () => {
    const { git, calls } = fakeGit(["docs/x.md"]);
    const run = runGate({ event: "push", baseRef: "", outputFile, git, log: vi.fn() });
    expect(run).toBe(true);
    expect(calls).toEqual([]);
    expect(fs.readFileSync(outputFile, "utf8")).toBe("run=true\n");
  });
});
