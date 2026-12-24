import { execFileSync } from "node:child_process"; // ban:child_process-ok (test: a repository with a submodule)
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { snapshot, World } from "../../../../tix-api/test-support/world.js";
import { run, words } from "../../../test-support/run.js";
import { packageVersion } from "../context.js";

it("lists the superproject's tickets from inside a submodule (E1 a)", async () => {
  const world = await World.create({ "T-1": {} });
  const module = join(world.base, "module");
  execFileSync("git", ["init", "-q", "-b", "develop", module], { env: world.env() });
  execFileSync("git", ["commit", "-q", "--allow-empty", "-m", "m"], { cwd: module, env: world.env() });
  world.git("-c", "protocol.file.allow=always", "submodule", "--quiet", "add", module, "sub");
  const { code, json } = await run(world, words("list --json"), { cwd: world.path("sub") });
  expect(code).toBe(0);
  expect(json.result.tickets.map((t: { key: string }) => t.key)).toEqual(["T-1"]);
});

it("works on a scratch tree without git, by flag and by variable (E1 b)", async () => {
  const world = await World.createTree({ "T-1": {} });
  for (const [line, env, cwd] of [
    [["validate", "--root", world.root], {}, world.base],
    [["validate", "--root=repo"], {}, world.base],
    [["--root", world.root, "validate"], {}, world.base],
    [["validate"], { TIX_ROOT: world.root }, world.home],
  ] as const) {
    const { code, git, stderr } = await run(world, line, { env, cwd });
    expect([line, code, git, stderr]).toEqual([line, 0, [], ""]);
  }
});

it("answers --version and --help anywhere (E1 c)", async () => {
  const world = await World.createTree();
  const nowhere = { cwd: world.home, version: packageVersion() };
  const { version } = JSON.parse(readFileSync(join(import.meta.dirname, "../../../package.json"), "utf8"));
  expect((await run(world, words("--version --json"), nowhere)).json.result).toEqual({ version });
  expect((await run(world, words("move --version"), nowhere)).stdout).toBe(`${version}\n`);
  const help = await run(world, ["--help"], nowhere);
  expect([help.code, help.git]).toEqual([0, []]);
  for (const name of ["init", "search", "validate"]) expect(help.stdout).toMatch(new RegExp(`^  ${name} `, "m"));
  expect((await run(world, words("--help --json"), nowhere)).json.result.help).toBe(help.stdout.trimEnd());
  expect((await run(world, words("resolve --help --json"), nowhere)).json).toMatchObject({ command: "help", result: { help: expect.stringContaining("tix resolve") } });
  expect((await run(world, words("resolve --help"), nowhere)).stdout).toContain("--drop-event <KEY> <id>");
});

it("refuses a repository without tickets and writes nothing (E1 d)", async () => {
  const world = await World.createTree();
  const plain = join(world.base, "plain");
  execFileSync("git", ["init", "-q", plain], { env: world.env() });
  const { code, json } = await run(world, words("show T-1 --json"), { cwd: plain });
  expect([code, json.error.code]).toEqual([1, "not-a-ticket-repo"]);
  expect(readdirSync(plain)).toEqual([".git"]);
});

it("refuses the commands that need git, naming where root mode came from (E2)", async () => {
  const world = await World.createTree({ "T-1": {} });
  const before = snapshot(world.base);
  const { root } = world;
  for (const line of [["fetch", "T-1", "a-7HM2QX"], words("resolve"), words("init --prefix T"), words("validate --base origin/develop"), words("list --base origin/develop"), ["new", "Task", "X", "--base", "origin/develop"]]) {
    const flag = await run(world, [...line, "--root", root, "--json"]);
    expect([line, flag.code, flag.json.error.code]).toEqual([line, 2, "usage"]);
    expect(flag.json.error.message).toContain("--root");
    const variable = await run(world, [...line, "--json"], { env: { TIX_ROOT: root } });
    expect([line, variable.code]).toEqual([line, 2]);
    expect(variable.json.error.message).toContain("TIX_ROOT");
  }
  expect((await run(await World.create(), words("list --base origin/develop --json"))).json.error.message).toContain("does not take --base");
  expect((await run(world, words("list --root= --json"))).json.error.code).toBe("usage");
  expect(snapshot(world.base)).toEqual(before);
});

it("ignores an inherited TIX_BASE in root mode, with a warning (E2)", async () => {
  const world = await World.createTree({ "T-1": {} });
  const { code, stdout, stderr } = await run(world, ["new", "Task", "X"], { env: { TIX_ROOT: world.root, TIX_BASE: "origin/develop" } });
  expect([code, stdout.startsWith("T-2 ")]).toEqual([0, true]);
  expect(stderr).toMatch(/TIX_BASE is ignored/);
  expect(existsSync(world.path("tickets/T-2/ticket.md"))).toBe(true);
});

it("applies former names in root mode without git (E2)", async () => {
  const world = await World.createTree({ "T-1": { static: { priority: "High" } } });
  world.editConfig((c) => {
    c.priorities = [{ name: "P1", formerly: ["High"] }, "Medium", "Low"];
  });
  mkdirSync(join(world.base, "elsewhere"));
  const { code, git, json } = await run(world, ["validate", "--fix", "--root", world.root, "--json"], { cwd: join(world.base, "elsewhere") });
  expect([code, git]).toEqual([0, []]);
  expect(json.result.paths).toContain("tickets/T-1/ticket.md");
  expect(world.front("T-1").priority).toBe("P1");
});
