import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(__dirname, "../../../../../..");

describe("#E19 gitignore contract", () => {
  it.each([
    [".pi/flows/agents/other.md", 0],
    [".pi/flows/agents/dashboard-update-resolver.md", 1],
    [".pi/flows/state/update-dashboard/status.json", 0],
  ])("%s → check-ignore exit %d", (p, code) => {
    const r = spawnSync("git", ["check-ignore", "--no-index", "-q", p], { cwd: repoRoot });
    expect(r.status).toBe(code);
  });
});
