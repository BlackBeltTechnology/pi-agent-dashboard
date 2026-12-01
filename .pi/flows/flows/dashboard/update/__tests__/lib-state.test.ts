import fs from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { markBuilt, markLaunched, markReported, readStatus, setDetail, stateDir, statusFile } from "../_lib.ts";
import { cleanup, tmpDir } from "./helpers.ts";

afterEach(cleanup);

describe("#E16 status.json writers", () => {
  it("create the state dir and merge keys across writers", () => {
    const cwd = tmpDir();
    expect(fs.existsSync(stateDir(cwd))).toBe(false);
    markBuilt(cwd);
    markLaunched(cwd, "launched-detail");
    setDetail(cwd, "final detail");
    markReported(cwd);
    expect(stateDir(cwd)).toMatch(/\.pi\/flows\/state\/update-dashboard$/);
    const s = JSON.parse(fs.readFileSync(statusFile(cwd), "utf8"));
    expect(s.built).toBe(true);
    expect(s.launched).toBe(true);
    expect(s.detail).toBe("final detail");
    expect(typeof s.reportedAt).toBe("string");
    expect(readStatus(cwd)).toEqual(s);
  });

  it("readStatus is empty when the state dir is absent", () => {
    expect(readStatus(tmpDir())).toEqual({});
  });
});
