/**
 * This repo's own `worktreeInit` gate (`.pi/settings.json`), run as the server
 * runs it. The gate exits 0 when init is needed; `||` and `&&` have equal
 * precedence in the shell, so the skills check must stay grouped.
 *
 * See change: upgrade-openspec-cli-2 (D4, test-plan #E6).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { evaluateGate, readInitHook } from "../git-worktree/worktree-init.js";

const REPO = path.resolve(__dirname, "../../../..");

const LAYOUTS: Record<string, string[]> = {
  neither: [],
  ".pi": [".pi"],
  ".agents": [".agents"],
  both: [".pi", ".agents"],
};

describe.skipIf(process.platform === "win32")("this repo's worktreeInit gate", () => {
  let tmp: string;
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  for (const [layout, dirs] of Object.entries(LAYOUTS)) {
    for (const installed of [true, false]) {
      const needsInit = !installed || dirs.length === 0;
      it(`skills in ${layout}, dependencies ${installed ? "installed" : "absent"} → needsInit ${needsInit}`, async () => {
        const hook = readInitHook(REPO);
        if (!hook) throw new Error("this repo has no worktreeInit hook");
        tmp = fs.mkdtempSync(path.join(os.tmpdir(), "repo-gate-"));
        const put = (rel: string) => {
          fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
          fs.writeFileSync(path.join(tmp, rel), "");
        };
        put(".pi/dashboard/kb/index.db");
        if (installed) put("node_modules/.modules.yaml");
        for (const d of dirs) put(`${d}/skills/openspec-explore/SKILL.md`);
        expect(await evaluateGate(tmp, hook)).toEqual({ needsInit });
      });
    }
  }
});
