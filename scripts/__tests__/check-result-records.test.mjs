/**
 * `ci-result`: rerun records and the stress job (change: prevent-flaky-tests, test-plan E20, E21, E29, X13).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cleanEnv, tempDir } from "./helpers/test-runs.mjs";

const CLI = path.resolve(import.meta.dirname, "..", "test-selection", "check-result.mjs");
const complete = (shard, files = [], extra = {}) => ({ version: 1, shard, status: "complete", excused: files.map((file) => ({ file })), load: null, ...extra });
const ALL = [["a.test.ts"], ["b.test.ts"], ["c.test.ts"], ["d.test.ts"]];
const FOUR = Object.fromEntries([1, 2, 3, 4].map((n) => [`${n}-attempt-1`, complete(n)]));

/** `records`: `<shard>-attempt-<n>` -> record, or raw text. */
function check({ records = FOUR, shards = ALL, enumerated = true, event = "pull_request", stress = "success" }) {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, "selection.json"), JSON.stringify({ mode: "affected", enumerated, shards, realProcess: [], osPool: [] }));
  for (const [name, record] of Object.entries(records)) {
    const folder = path.join(dir, "rerun-records", `rerun-record-unit-${name}`);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "rerun-record.json"), typeof record === "string" ? record : JSON.stringify(record));
  }
  const needs = { select: { result: "success" }, unit: { result: "success" }, stress: { result: stress } };
  for (const job of ["real-process", "ci-scenarios", "unit-macos", "unit-windows"]) needs[job] = { result: enumerated ? "skipped" : "success" };
  const r = spawnSync(process.execPath, [CLI, "selection.json", "rerun-records"], {
    cwd: dir,
    env: cleanEnv({ NEEDS_JSON: JSON.stringify(needs), EVENT_NAME: event }),
    encoding: "utf8",
  });
  return { code: r.status, errors: r.stdout.split("\n").filter((l) => l.startsWith("::error::")) };
}

const passes = { code: 0, errors: [] };

describe("limit across shards (E20)", () => {
  it("3 excused files pass", () => {
    const records = { ...FOUR, "1-attempt-1": complete(1, ["a1", "a2"]), "2-attempt-1": complete(2, ["b1"]) };
    expect(check({ records })).toEqual(passes);
  });

  it("2 + 2 fail, naming all four", () => {
    const records = { ...FOUR, "1-attempt-1": complete(1, ["a1", "a2"]), "3-attempt-1": complete(3, ["c1", "c2"]) };
    const { code, errors } = check({ records });
    expect(code).toBe(1);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("a1, a2, c1, c2");
  });
});

describe("which records are needed (E21)", () => {
  it("an empty shard needs none", () => {
    const { "4-attempt-1": _none, ...records } = FOUR;
    expect(check({ records, shards: [...ALL.slice(0, 3), []] })).toEqual(passes);
  });

  it("a selection that could not list tests needs all four", () => {
    const { "3-attempt-1": _none, ...records } = FOUR;
    const { code, errors } = check({ records, enumerated: false, shards: [[], [], [], []] });
    expect(code).toBe(1);
    expect(errors).toEqual([expect.stringMatching(/unit-3: its rerun record is missing/)]);
  });

  it("a push needs none", () => {
    expect(check({ records: {}, event: "push", stress: "skipped" })).toEqual(passes);
  });
});

describe("unusable records (X13)", () => {
  it.each([
    ["missing", {}, "is missing"],
    ["malformed", { "2-attempt-1": "{oops" }, "cannot be read"],
    ["without its list", { "2-attempt-1": { ...complete(2), excused: null } }, "cannot be read"],
    ["of another shard", { "2-attempt-1": complete(1) }, "cannot be read"],
    ["incomplete", { "2-attempt-1": complete(2, [], { status: "incomplete" }) }, "is incomplete"],
    ["incomplete in attempt 2", { "2-attempt-1": complete(2), "2-attempt-2": complete(2, [], { status: "incomplete" }) }, "is incomplete"],
    ["incomplete in attempt 10, complete in 9", { "2-attempt-9": complete(2), "2-attempt-10": complete(2, [], { status: "incomplete" }) }, "is incomplete"],
  ])("%s: fails naming the shard", (_name, own, what) => {
    const { "2-attempt-1": _replaced, ...others } = FOUR;
    const { code, errors } = check({ records: { ...others, ...own } });
    expect(code).toBe(1);
    expect(errors).toEqual([expect.stringContaining(`unit-2: its rerun record ${what}`)]);
  });

  it("a complete record without load data passes, and attempt 2 replaces attempt 1", () => {
    const records = { ...FOUR, "1-attempt-1": complete(1, ["x1", "x2", "x3", "x4"]), "1-attempt-2": complete(1) };
    expect(check({ records })).toEqual(passes);
  });
});

describe("stress job (E29)", () => {
  it.each([
    ["pull_request", { success: 0, failure: 1, cancelled: 1, skipped: 1 }],
    ["push", { success: 0, failure: 1, cancelled: 1, skipped: 0 }],
  ])("%s", (event, expected) => {
    for (const [stress, code] of Object.entries(expected)) {
      const r = check({ event, stress });
      expect(r.code, stress).toBe(code);
      if (code) expect(r.errors).toEqual([expect.stringContaining(`stress: ${stress}`)]);
    }
  });
});
