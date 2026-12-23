import { describe, expect, it } from "vitest";
import { pathWithoutLfs, requireGitLfs } from "../../../test-support/lfs.js";
import { World } from "../../../test-support/world.js";

describe("requireGitLfs (E85)", () => {
  it("fails in CI and skips with a reason elsewhere when git-lfs is missing", async () => {
    const world = await World.create();
    const PATH = pathWithoutLfs(world);
    expect(() => requireGitLfs({ CI: "true", PATH })).toThrow(/git-lfs.*CI/);
    expect(requireGitLfs({ PATH })).toEqual({ run: false, reason: expect.stringContaining("git-lfs") });
  });

  const here = requireGitLfs();
  it.skipIf(!here.run)("runs where git-lfs is installed", () => {
    expect(requireGitLfs({ CI: "true", PATH: process.env.PATH })).toEqual({ run: true });
  });
});
