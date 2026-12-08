// kb-extension's bodies run exactly once per event (test-plan #E9): kernel and
// kb-extension in both load orders, with and without `session_start` (so the first
// event meets an unbound slot). A markdown write, 3 consecutive `rg` calls, a
// `gh pr create` and one prompt: 1 reindex, 1 guard firing, 1 forge hint, 1 doctrine
// fragment. With the kernel's handler first on an unbound slot, kb-extension binds
// and handles that event itself; the kernel dispatches its entries from event 2.
// See change: context-manager-kernel (task 6.1).
import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { listConsumers } from "../chassis.js";
import { REGISTRY_KEY } from "../registry.js";
import { useKernelEnv } from "./helpers/chassis-fixtures.js";
import { createFakePi } from "./helpers/fake-pi.js";
import { count, DOCTRINE_MARK, GUARD_TEXT, loadOrders, runTool, searchChain } from "./helpers/kb-rig.js";

const seen = vi.hoisted(() => ({ reindexes: [] as string[], hints: [] as number[] }));

vi.mock("../../../kb-extension/src/reindex.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../kb-extension/src/reindex.js")>();
  return { ...actual, scheduleReindex: (_state: unknown, _cwd: string, path: string) => void seen.reindexes.push(path) };
});

/** The session cwd is a git repo with a remote, so a forge command reaches `GitScope.hint`, which reads the clock once per touch. */
const gitRepo = (dir: string): string => {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" } });
  git("init", "-q", "-b", "main");
  git("remote", "add", "origin", "https://github.com/a/r.git");
  return realpathSync(dir);
};
const gitScope = { now: () => (seen.hints.push(1), Date.now()), log: () => {} };

const env = useKernelEnv();
afterEach(() => {
  seen.reindexes.length = 0;
  seen.hints.length = 0;
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

const cases = [true, false].flatMap((sessionStart) => [0, 1].map((i) => ({ sessionStart, i })));

describe("kb-extension's bodies run exactly once (E9)", () => {
  for (const { sessionStart, i } of cases) {
    const name = ["kernel first", "kb first"][i];
    it(`${name}, ${sessionStart ? "with" : "without"} session_start: one reindex, one guard firing, one hint, one fragment`, async () => {
      const extensions = loadOrders(env.loadDir, { gitScope })[i][1];
      const fake = createFakePi({ cwd: gitRepo(env.cwd), extensions });
      await fake.start("startup", { sessionStart });

      await runTool(fake, "w1", "write", { path: "docs/a.md", content: "# a" });
      expect(seen.reindexes).toEqual(["docs/a.md"]);

      const chain = await searchChain(fake, "rg");
      expect(chain.filter((t) => t.includes(GUARD_TEXT))).toHaveLength(1);
      expect(chain[2]).toContain(GUARD_TEXT); // at the threshold crossing

      await runTool(fake, "gh1", "bash", { command: "gh pr create --fill" });
      expect(seen.hints).toHaveLength(1);

      const prompt = await fake.beforeAgentStart({ messageType: "user", prompt: "hi" });
      expect(count(prompt.systemPrompt, DOCTRINE_MARK)).toBe(1);

      // the totals are unchanged by the events that followed: nothing ran twice
      expect(seen.reindexes).toHaveLength(1);
      expect(seen.hints).toHaveLength(1);
      expect(fake.errors).toEqual([]);
    });
  }

  it("kernel first, unbound slot: kb-extension handles the first event and binds; the kernel dispatches from event 2", async () => {
    const fake = createFakePi({ cwd: env.cwd, extensions: loadOrders(env.loadDir)[0][1] });
    await fake.start("startup", { sessionStart: false });
    expect(listConsumers(fake.ctx.sessionManager)).toEqual([]);

    await runTool(fake, "w1", "write", { path: "docs/a.md", content: "# a" });
    expect(listConsumers(fake.ctx.sessionManager).map((c) => c.owner)).toContain("kb-extension");
    expect(seen.reindexes).toHaveLength(1); // handled by kb-extension itself

    await runTool(fake, "w2", "write", { path: "docs/b.md", content: "# b" });
    expect(seen.reindexes).toEqual(["docs/a.md", "docs/b.md"]); // event 2: dispatched once, by the kernel
  });
});
