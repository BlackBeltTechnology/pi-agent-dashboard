// Which tree a search opens (test-plan E8, E9, E35, E36).
import { execFileSync } from "node:child_process"; // ban:child_process-ok (test fixture: a real git repository)
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { openTickets } from "@blackbelt-technology/tix-api/api";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { search, stubSearch, textOf } from "./helpers/tool.js";
import { ticketTree, titled } from "./helpers/tree.js";

vi.mock("@blackbelt-technology/tix-api/api", async (original) => {
  const api = await original<typeof import("@blackbelt-technology/tix-api/api")>();
  return { ...api, openTickets: vi.fn(api.openTickets) };
});

let base: string;
beforeEach(() => {
  vi.stubEnv("TIX_ROOT", undefined);
  base = realpathSync(mkdtempSync(join(tmpdir(), "ticket-scope-")));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.mocked(openTickets).mockReset();
  rmSync(base, { recursive: true, force: true, maxRetries: 3 });
});

function gitRepo(): string {
  const repo = join(base, "repo");
  mkdirSync(join(repo, "tickets"), { recursive: true });
  execFileSync("git", ["init", "-q", repo]);
  return repo;
}

it.each([undefined, ""])("E8: with TIX_ROOT=%j the session cwd is opened in git mode without an identity", async (value) => {
  vi.stubEnv("TIX_ROOT", value);
  stubSearch();
  const { details } = await search({ query: "a" }, base);
  expect(vi.mocked(openTickets).mock.calls[0][0]).toEqual({ root: base, mode: "git" });
  expect(details).toMatchObject({ root: base, rootMode: "git" });
});

it("E9: a repository without tickets/config.yaml is an answer, not an error", async () => {
  const result = await search({ query: "a" }, gitRepo());
  expect(result.isError).toBeUndefined();
  expect(textOf(result)).toMatch(/^not a ticket repository \(.+\)$/);
  expect(textOf(result)).not.toContain("TIX_ROOT");
  expect(result.details.hits).toEqual([]);
});

it("E35: TIX_ROOT is read on every call, and a relative one starts at the session cwd", async () => {
  const { root } = await ticketTree({ "JNG-1": titled("Walrus migration"), "JNG-2": titled("Other") });
  const cwd = gitRepo();
  for (const value of [root, relative(cwd, root)]) {
    vi.stubEnv("TIX_ROOT", value);
    const { details } = await search({ query: "walrus migration" }, cwd);
    expect(details).toMatchObject({ hits: [{ key: "JNG-1" }], root, rootMode: "TIX_ROOT" });
  }
  vi.stubEnv("TIX_ROOT", undefined);
  expect(textOf(await search({ query: "walrus migration" }, cwd))).toMatch(/^not a ticket repository/);
});

it("E36: a TIX_ROOT without a tree is named in the answer", async () => {
  vi.stubEnv("TIX_ROOT", base);
  const result = await search({ query: "a" });
  expect(result.isError).toBeUndefined();
  expect(textOf(result)).toMatch(/^not a ticket repository \(.*TIX_ROOT.*\)$/);
  expect(textOf(result)).toContain(base);
  expect(result.details.hits).toEqual([]);
});
