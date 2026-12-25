/**
 * Budget lane (`RUN_BUDGET_TESTS=1`; keeps the `describeReal` runtime gate): P1, the runner's own cost per call on a warm
 * session, against a bare `blender_python`; the wall-clock half of X4.
 *
 * See change: port-blender-craft-skills (test-plan P1, X4).
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { afterEach, expect, it } from "vitest";
import { startCraft } from "../craft/runner.js";
import { resolveLimits } from "../mcp/workspace.js";
import { entry, request, skillsWith } from "./helpers/craft-kit.js";
import { cleanupAll } from "./helpers/fake-host-kit.js";
import { closeRealCraft, realCraft } from "./helpers/real-craft.js";
import { describeReal } from "./helpers/runtime.js";

afterEach(async () => {
  await closeRealCraft();
  await cleanupAll();
});

describeReal("craft runner overhead", () => {
  it("P1: p95 overhead of 20 paired calls with a 20-file, 1 MiB closure is at most 1000 ms", async () => {
    const extra = Array.from({ length: 12 }, (_, i) => `demo/data/f${i}.bin`);
    const dir = skillsWith({ run: [entry({ closure: extra }), "from bx import io\nio.result(ok=True)\n"] });
    fs.mkdirSync(path.join(dir, "demo/data"));
    for (const f of extra) fs.writeFileSync(path.join(dir, f), Buffer.alloc(85_000, f));
    const s = realCraft({ run: [entry(), "pass\n"] });
    const deps = { root: s.root, limits: resolveLimits({}), supervisor: s.supervisor, skillsDir: dir };
    const time = async (fn: () => Promise<unknown>): Promise<number> => {
      const t = performance.now();
      await fn();
      return performance.now() - t;
    };
    const craft = async (): Promise<void> => {
      const o = await startCraft(request(), deps).promise;
      if ("cancelled" in o || !o.ok) throw new Error(JSON.stringify(o));
    };
    const bare = (): Promise<unknown> => s.call("blender_python", { code: "pass" });
    for (let i = 0; i < 3; i++) {
      await craft();
      await bare();
    }
    const over: number[] = [];
    for (let i = 0; i < 20; i++) over.push((await time(craft)) - (await time(bare)));
    over.sort((a, b) => a - b);
    expect(over[18], `overheads: ${over.map(Math.round).join(" ")}`).toBeLessThanOrEqual(1000);
  });

  it("X4: an endless script with timeoutSec 5 answers `timeout` within 10 s", async () => {
    const s = realCraft({ loop: [entry(), "while True:\n    pass\n"] });
    await s.call("blender_scene");
    const started = Date.now();
    expect((await s.craft("loop", { timeoutSec: 5 })).data.code).toBe("timeout");
    expect(Date.now() - started).toBeLessThan(10_000);
  });
});
