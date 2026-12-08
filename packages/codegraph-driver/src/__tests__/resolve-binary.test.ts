/** Ladder precedence, npm-prefix rung, impostor rejection, presence scope. See change: add-codegraph-code-plane (test-plan E6–E10). */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createDriver, resolveBinary } from "../index.js";
import { makeFake, statusJson, tmp } from "./fake-codegraph.js";

const posix = process.platform !== "win32";

describe.skipIf(!posix)("resolveBinary ladder", () => {
  /** Build a world with each rung optionally populated. */
  function world(present: { override?: boolean; path?: boolean; prefix?: boolean }) {
    const root = tmp();
    const pathDir = path.join(root, "pathbin");
    mkdirSync(pathDir, { recursive: true });
    const prefix = path.join(root, "prefix");
    const env: NodeJS.ProcessEnv = { PATH: pathDir };
    let override: string | undefined;
    if (present.override) {
      override = makeFake(path.join(root, "override"), { version: "1.0.1" });
      env.CODEGRAPH_BIN = override;
    }
    if (present.path) makeFake(pathDir, { version: "2.0.2" });
    if (present.prefix) makeFake(path.join(prefix, "bin"), { version: "3.0.3" });
    return { env, npmPrefix: async () => prefix };
  }

  const table: Array<[string, { override?: boolean; path?: boolean; prefix?: boolean }, string | "none"]> = [
    ["override+path+prefix → override", { override: true, path: true, prefix: true }, "override"],
    ["path+prefix → path", { path: true, prefix: true }, "path"],
    ["prefix only → npm-prefix", { prefix: true }, "npm-prefix"],
    ["override only → override", { override: true }, "override"],
    ["nothing → none", {}, "none"],
  ];
  it.each(table)("E6: %s", async (_name, present, expected) => {
    const { env, npmPrefix } = world(present);
    const r = await resolveBinary({ env, npmPrefix });
    if (expected === "none") {
      expect(r.kind).toBe("unavailable");
      if (r.kind === "unavailable") expect(r.installHint).toMatch(/npm install -g @colbymchenry\/codegraph@/);
    } else {
      expect(r.kind === "ok" && r.binary.rung).toBe(expected);
    }
  });

  it("E7: rung 3 reads the npm prefix directly while PATH is empty", async () => {
    const { env, npmPrefix } = world({ prefix: true });
    expect(env.PATH).not.toContain("prefix");
    const r = await resolveBinary({ env, npmPrefix });
    expect(r.kind === "ok" && r.binary.rung).toBe("npm-prefix");
    expect(r.kind === "ok" && r.binary.version).toBe("3.0.3");
  });

  it("E8: an impostor named codegraph that fails the version probe is skipped for the next rung", async () => {
    const root = tmp();
    const pathDir = path.join(root, "pathbin");
    makeFake(pathDir, { version: "totally-not-a-version" }); // impostor on PATH
    const prefix = path.join(root, "prefix");
    makeFake(path.join(prefix, "bin"), { version: "3.0.3" });
    const r = await resolveBinary({ env: { PATH: pathDir }, npmPrefix: async () => prefix });
    expect(r.kind === "ok" && r.binary.rung).toBe("npm-prefix");
    expect(r.rejected.map((c) => c.rung)).toEqual(["path"]);
  });

  it("E8: an impostor that exits non-zero on `version` is rejected and, alone, yields unavailable", async () => {
    const root = tmp();
    const pathDir = path.join(root, "pathbin");
    makeFake(pathDir, { version: "1.2.3", versionExit: 1 });
    const r = await resolveBinary({ env: { PATH: pathDir }, npmPrefix: async () => undefined });
    expect(r.kind).toBe("unavailable");
  });

  it("E9: presence().binaryResolved uses the full ladder, not a PATH probe (override only, PATH empty)", async () => {
    const { env, npmPrefix } = world({ override: true });
    const driver = createDriver({ resolve: { env, npmPrefix } });
    const cwd = tmp();
    expect((await driver.presence(cwd)).binaryResolved).toBe(true);
  });
});

describe.skipIf(!posix)("presence readiness comes from status, not .codegraph/ existing (E10, X7)", () => {
  const cases: Array<[string, unknown, boolean]> = [
    ["complete", statusJson(), true],
    ["interrupted build (state building)", statusJson({ state: "building" }), false],
    ["rebuild in progress", statusJson({ rebuildInProgress: true }), false],
    ["not initialized", { initialized: false }, false],
  ];
  it.each(cases)("%s → indexed=%s", async (_n, status, indexed) => {
    const root = tmp();
    const bin = makeFake(path.join(root, "b"), { status });
    const cwd = tmp();
    mkdirSync(path.join(cwd, ".codegraph")); // directory present in every case
    const driver = createDriver({ resolve: { env: { PATH: "" }, override: bin, npmPrefix: async () => undefined } });
    expect(await driver.presence(cwd)).toEqual({ binaryResolved: true, indexed });
  });
});
