/** Arguments and variables on their way to the API. */

import type { OpenOptions } from "@blackbelt-technology/tix-api/api";
import { expect, it } from "vitest";
import { openTicketsWith } from "../../../../tix-api/src/api/open.js";
import { World } from "../../../../tix-api/test-support/world.js";
import { run, words } from "../../../test-support/run.js";

/** What a command passes to `openTickets`. */
async function opened(world: World, line: string[], env: Record<string, string>): Promise<{ code: number; stderr: string; options?: OpenOptions }> {
  let options: OpenOptions | undefined;
  const { code, stderr } = await run(world, line, {
    env,
    openTickets: (given) => {
      options = given;
      return openTicketsWith(given, {}, world.seams());
    },
  });
  return { code, stderr, ...(options ? { options } : {}) };
}

it("passes the time limits as arguments, to commands that take the lock only (task 1.3)", async () => {
  const world = await World.create({ "T-1": {} });
  const note = ["note", "T-1", "x"];
  expect((await opened(world, note, { TIX_LOCKED_GIT_TIMEOUT_MS: "5000", TIX_LOCK_TIMEOUT_MS: "0" })).options).toMatchObject({ lockedGitTimeoutMs: 5000, lockTimeoutMs: 0 });
  for (const [name, value] of [["TIX_LOCKED_GIT_TIMEOUT_MS", "0"], ["TIX_LOCKED_GIT_TIMEOUT_MS", ""], ["TIX_LOCK_TIMEOUT_MS", ""], ["TIX_LOCK_TIMEOUT_MS", "-1"], ["TIX_LOCK_TIMEOUT_MS", "1.5"], ["TIX_LOCK_TIMEOUT_MS", "99999999999"]]) {
    const { code, stderr } = await opened(world, note, { [name]: value });
    expect([name, value, code]).toEqual([name, value, 2]);
    expect(stderr).toContain(name);
  }
  expect((await opened(world, words("show T-1"), { TIX_LOCK_TIMEOUT_MS: "abc" })).code).toBe(0);
});

it("prefers --base over TIX_BASE, and reads the variable only where a base counts", async () => {
  const world = await World.create({ "T-1": {} });
  expect((await opened(world, ["new", "Task", "a"], { TIX_BASE: "origin/develop" })).options?.baseRef).toBe("origin/develop");
  const wins = await opened(world, ["new", "Task", "b", "--base", "origin/develop"], { TIX_BASE: "origin/none" });
  expect([wins.code, wins.options?.baseRef]).toEqual([0, undefined]);
  expect((await opened(world, ["new", "Task", "c"], { TIX_BASE: "origin/none" })).code).toBe(2);
  expect((await opened(world, words("show T-1"), { TIX_BASE: "origin/none" })).options?.baseRef).toBeUndefined();
});

it("passes who writes, by variable (task 2.3)", async () => {
  const world = await World.create({ "T-1": {} });
  const uuid = "6f1c0c3e-8f0e-4c55-9d2b-0a1b2c3d4e5f";
  const identity = async (env: Record<string, string>, line = words("show T-1")) => (await opened(world, line, env)).options?.identity;
  expect(await identity({ PI_SESSION_ID: uuid.toUpperCase() })).toEqual({ login: "levente", sessionId: uuid });
  expect(await identity({ PI_SESSION_ID: "abc", USER: "zed" })).toEqual({ login: "zed" });
  expect(await identity({ TIX_PERSON: "Anna Szabó" })).toEqual({ login: "levente", person: "Anna Szabó" });
  expect(await identity({ TIX_PERSON: "" })).toEqual({ login: "levente" });
  expect(await identity({ TIX_PERSON: "Anna Szabó" }, ["show", "T-1", "--as", "Levente Kiss"])).toEqual({ login: "levente", person: "Levente Kiss" });
});

it("maps an i/o failure to exit code 5", async () => {
  const world = await World.create({ "T-1": {} });
  const { code, json } = await run(world, words("note T-1 --body-file missing.md --json"));
  expect([code, json.error.code]).toEqual([5, "io"]);
});

it("answers a crash in the usual form", async () => {
  const world = await World.create({ "T-1": {} });
  const crash = { openTickets: () => Promise.reject(new TypeError("boom")) };
  const { code, json, stderr } = await run(world, words("list --json"), crash);
  expect([code, json.error.code]).toEqual([5, "io"]);
  expect(stderr).toMatch(/TypeError: boom\n.*at /s);
});

it("reads flags anywhere, and texts after `--`", async () => {
  const world = await World.create({ "T-1": {} });
  expect((await run(world, ["--json", "note", "T-1", "--", "--json"])).json.ok).toBe(true);
  expect(world.read("tickets/T-1/comments.md")).toContain("\n--json\n");
  const [plain, extra, unknown, none] = [await run(world, ["note", "T-1", "--", "--json"]), await run(world, words("show T-1 T-2")), await run(world, words("show T-1 --frob")), await run(world, [])];
  expect(plain.stdout).toMatch(/^n-/);
  expect([extra.code, unknown.code, none.code]).toEqual([2, 2, 2]);
  expect(unknown.stderr).toContain("--frob");
});
