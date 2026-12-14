/**
 * `driver.init` chooses `init --yes` or `index` from the FOLDER'S OWN initialization: `status` walks up to an
 * initialized ancestor (reporting the ANCESTOR's `projectPath`), while `index` does not.
 * See change: codegraph-project-config-wizard (test-plan #E19, task 2.4).
 */
import { mkdirSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createDriver } from "../index.js";
import { makeFake, statusJson, tmp } from "./fake-codegraph.js";

const posix = process.platform !== "win32";

/** A fake whose `status` is computed from the (root, folder) pair, and the verbs it was asked to run. */
function setup(folderName: string, status: (root: string, cwd: string) => unknown) {
  const root = realpathSync(tmp());
  const cwd = path.join(root, folderName);
  mkdirSync(cwd, { recursive: true });
  const logFile = path.join(root, "log.jsonl");
  const bin = makeFake(path.join(root, "b"), { logFile, status: status(root, cwd) });
  const driver = createDriver({ resolve: { env: { PATH: "" }, override: bin, npmPrefix: async () => undefined } });
  const verbs = (): string[] =>
    readFileSync(logFile, "utf8")
      .trim()
      .split("\n")
      .map((l) => (JSON.parse(l) as { args: string[] }).args[0] as string)
      .filter((v) => v !== "version");
  return { cwd, driver, verbs };
}

describe.skipIf(!posix)("driver.init follows the folder's own index (E19)", () => {
  it("uninitialized folder beneath an initialized ancestor → `init --yes`, never `index`", async () => {
    // status walks up: initialized, but reporting the ANCESTOR's project path
    const { cwd, driver, verbs } = setup("sub", (root) => ({ ...statusJson(), projectPath: root }));
    expect((await driver.init(cwd)).kind).toBe("ok");
    expect(verbs()).toEqual(["status", "init"]);
  });

  it("the folder's own initialized (interrupted) index still rebuilds with `index`", async () => {
    const { cwd, driver, verbs } = setup("own", (_root, c) => ({ ...statusJson({ state: "building" }), projectPath: c }));
    await driver.init(cwd);
    expect(verbs()).toEqual(["status", "index"]);
  });

  it("a different spelling of the same folder (trailing separator) is still the folder's own", async () => {
    const { cwd, driver, verbs } = setup("own", (_root, c) => ({ ...statusJson({ state: "building" }), projectPath: `${c}${path.sep}` }));
    await driver.init(cwd);
    expect(verbs()).toEqual(["status", "index"]);
  });
});
