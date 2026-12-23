/**
 * ToolResolver.buildSpawnEnv adds the common user bin dirs a GUI-launched
 * process misses, including Homebrew's Apple Silicon prefix (#1367).
 *
 * See change: fix-worktree-init-hooks.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const existing = vi.hoisted(() => new Set<string>());
vi.mock("node:fs", () => ({ existsSync: (p: string) => existing.has(p), realpathSync: (p: string) => p }));

import { ToolResolver } from "../platform/binary-lookup.js";

const GUI_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
const BREW = "/opt/homebrew/bin";
const pathOf = (PATH: string) =>
  (new ToolResolver({}).buildSpawnEnv({ PATH }, { platform: "darwin" }).PATH ?? "").split(":");

describe.skipIf(process.platform === "win32")("ToolResolver.buildSpawnEnv user bin dirs", () => {
  beforeEach(() => existing.clear());

  it("adds /opt/homebrew/bin ahead of the system dirs when it exists", () => {
    existing.add(BREW);
    const dirs = pathOf(GUI_PATH);
    expect(dirs).toContain(BREW);
    expect(dirs.indexOf(BREW)).toBeLessThan(dirs.indexOf("/usr/bin"));
  });

  it("does not add it when the directory is absent", () => {
    expect(pathOf(GUI_PATH)).not.toContain(BREW);
  });

  it("is not fooled by a PATH entry that only starts with the same text", () => {
    existing.add(BREW);
    expect(pathOf(`${BREW}-backup:${GUI_PATH}`)).toContain(BREW);
  });

  it("keeps the inherited position when already on PATH", () => {
    existing.add(BREW);
    const dirs = pathOf(`/custom/bin:${BREW}:${GUI_PATH}`);
    expect(dirs.filter((d) => d === BREW)).toHaveLength(1);
    expect(dirs.indexOf("/custom/bin")).toBeLessThan(dirs.indexOf(BREW));
  });
});
