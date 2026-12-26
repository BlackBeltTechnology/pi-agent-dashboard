// @vitest-environment node
/**
 * The plugin may start sessions: a fake `spawnSession` in the other suites hides the host's priority gate.
 * Folded from openspec/changes/redesign-sim-page-and-agent-checks/test-plan.md: #E23.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createPluginSpawnHook, type PluginSpawnHookDeps } from "../../../../server/src/spawn-process/plugin-spawn-worktree.js";

const manifest = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8"))["pi-dashboard-plugin"] as { id: string; priority: number };

const spawnAs = async (priority: number) => {
  const spawnPi = vi.fn(async () => ({ success: true }));
  const hook = createPluginSpawnHook({
    plugin: { id: manifest.id, priority },
    defaultModel: () => undefined,
    mintSpawnToken: () => "t",
    validateAcp: () => null,
    pendingPluginRefRegistry: { has: () => false, file: () => {}, remove: () => {} },
    pendingInitialPromptRegistry: { enqueue: () => {}, withdraw: () => {} },
    pendingAttachRegistry: { enqueue: () => true, withdraw: () => {} },
    spawnPi,
    armWatchdog: () => {},
  } as unknown as PluginSpawnHookDeps);
  return { result: await hook({ cwd: "/tmp" }), spawnPi };
};

describe("E23 the plugin is trusted to start sessions", () => {
  it("priority is at most 100 and the host's own check accepts it", async () => {
    expect(manifest.priority).toBeLessThanOrEqual(100);
    const ok = await spawnAs(manifest.priority);
    expect(ok.result.success).toBe(true);
    expect(ok.spawnPi).toHaveBeenCalled();
    expect((await spawnAs(110)).result.success).toBe(false); // the gate is real
  });
});
