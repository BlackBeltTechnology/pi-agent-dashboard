/** Git state of the top bar in real repositories (test-plan E24–E26, X7). */
import { execFileSync } from "node:child_process"; // ban:child_process-ok (test: builds the repositories)
import { mkdirSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as runner from "@blackbelt-technology/pi-dashboard-shared/platform/runner.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { editFile, removeTempDirs, tempDir, ticketFile, ticketFolder } from "../../__tests__/fixtures/tickets.js";
import { gitHeader } from "../header.js";
import { boardServer, closeBoards } from "./harness.js";

vi.mock("@blackbelt-technology/pi-dashboard-shared/platform/runner.js", { spy: true });

let cwd: string;
const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd, encoding: "utf8" }).trim();
const commit = (message = "x") => {
  git("add", "-A");
  git("commit", "-q", "-m", message);
};

beforeEach(() => {
  cwd = ticketFolder({ tickets: { "T-1": {}, "T-2": {} } });
  git("init", "-q", "-b", "main");
});
afterEach(async () => {
  vi.restoreAllMocks();
  await closeBoards();
  removeTempDirs();
});

describe("header", () => {
  it("E25: names the branch and every ticket with uncommitted changes", async () => {
    commit();
    editFile(ticketFile(cwd, "T-1"), "A ticket", "Another title");
    mkdirSync(join(cwd, "tickets/T-9"));
    for (const name of ["ticket.md", "events.jsonl"]) writeFileSync(join(cwd, "tickets/T-9", name), "x");
    mkdirSync(join(cwd, "tickets/T-7/attachments"), { recursive: true });
    writeFileSync(join(cwd, "tickets/T-7/attachments/é x.png"), "x");
    writeFileSync(join(cwd, "tickets/README.md"), "x");
    writeFileSync(join(cwd, "T-5"), "x");
    expect(await gitHeader(cwd)).toEqual({ branch: "main", uncommitted: ["T-1", "T-7", "T-9"] });
  });

  it("E25: maps the paths of a folder below the top level", async () => {
    const top = tempDir();
    const sub = join(top, "sub");
    const { renameSync } = await import("node:fs");
    renameSync(cwd, sub);
    renameSync(join(sub, ".git"), join(top, ".git"));
    cwd = sub;
    commit();
    editFile(ticketFile(sub, "T-2"), "A ticket", "Another title");
    expect((await gitHeader(sub)).uncommitted).toEqual(["T-2"]);
  });

  it("E25: an unborn branch by name, a detached HEAD by short id", async () => {
    expect(await gitHeader(cwd)).toEqual({ branch: "main", uncommitted: ["T-1", "T-2"] });
    commit();
    git("checkout", "-q", "--detach");
    expect(await gitHeader(cwd)).toEqual({ branch: git("rev-parse", "--short", "HEAD"), uncommitted: [] });
  });

  it("E25: says whether the default branch has newer ticket changes", async () => {
    commit();
    git("checkout", "-q", "-b", "newer");
    writeFileSync(join(cwd, "other.txt"), "x");
    commit();
    const pointTo = () => {
      git("update-ref", "refs/remotes/origin/main", "newer");
      git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
      git("checkout", "-q", "main");
    };
    pointTo();
    expect((await gitHeader(cwd)).defaultBranchNewer).toBe(false);
    git("checkout", "-q", "newer");
    editFile(ticketFile(cwd, "T-1"), "A ticket", "Another title");
    commit();
    pointTo();
    expect((await gitHeader(cwd)).defaultBranchNewer).toBe(true);
  });

  it("E24, E23: leaves the index alone and starts only git with --no-optional-locks", async () => {
    commit();
    utimesSync(ticketFile(cwd, "T-1"), new Date(1_000_000), new Date(1_000_000));
    const index = join(cwd, ".git/index");
    const before = statSync(index).mtimeMs;
    vi.mocked(runner.runAsync).mockClear();
    expect((await gitHeader(cwd)).uncommitted).toEqual([]);
    expect(statSync(index).mtimeMs).toBe(before);
    const { calls } = vi.mocked(runner.runAsync).mock;
    expect(calls.length).toBeGreaterThan(3);
    for (const [recipe, input] of calls) expect(recipe.argv(input as never).slice(0, 2)).toEqual(["git", "--no-optional-locks"]);
  });

  it("E26: outside git there is only liveUpdates", async () => {
    const plain = ticketFolder();
    const server = boardServer({ known: [plain] });
    expect(await server.get("header", { cwd: plain })).toEqual({ status: 200, body: {}, size: 2 });
    await server.get("board", { cwd: plain });
    expect((await server.get("header", { cwd: plain })).body).toEqual({ liveUpdates: true });
  });

  it.each(["timeout", "not-found"])("X7: a git call that ends in %s leaves everything out", async (kind) => {
    commit();
    vi.mocked(runner.runAsync).mockResolvedValue({ ok: false, error: { kind } as never });
    expect(await gitHeader(cwd)).toEqual({});
  });
});
