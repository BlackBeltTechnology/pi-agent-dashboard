import { expect, it } from "vitest";
import { World } from "../../../../tix-api/test-support/world.js";
import { type RunOptions, run, words } from "../../../test-support/run.js";

const SESSION = "6f1c0c3e-8f0e-4c55-9d2b-0a1b2c3d4e5f";
const last = (world: World) => world.events("T-1").at(-1);
/** The author line of the newest comment. */
const author = (world: World) => /^### .* · (.*) · n-/m.exec(world.read("tickets/T-1/comments.md"))?.[1];

it("records the session as actor and the person as assignee (E14 a)", async () => {
  const world = await World.create({ "T-1": {} });
  const { code } = await run(world, words("claim T-1"), { env: { PI_SESSION_ID: SESSION } });
  expect(code).toBe(0);
  const assign = world.events("T-1").find((e) => e.op === "assign");
  expect([assign?.actor, assign?.assignee]).toEqual([SESSION, "Levente Kiss"]);
});

it("lets an explicit person win over the session (E14 b, c, d, e)", async () => {
  for (const [line, env, actor] of [
    [[], { TIX_PERSON: "Anna Szabó" }, "Anna Szabó"],
    [["--as", "Anna Szabó"], {}, "Anna Szabó"],
    [[], { PI_SESSION_ID: "abc" }, "Levente Kiss"],
  ] as const) {
    const world = await World.create({ "T-1": {} });
    await run(world, [...words("move T-1 in-review"), ...line], { env: { PI_SESSION_ID: SESSION, ...env } });
    expect(last(world)).toMatchObject({ op: "move", actor });
  }
  const world = await World.create({ "T-1": {} });
  const { code, json } = await run(world, [...words("move T-1 in-review --json --as"), "Nobody"]);
  expect([code, json.error.code]).toEqual([1, "unknown-value"]);
});

it("falls back to the git user name, then to the login name (E14 f, g, h, i, j)", async () => {
  const noted = async (gitName: string | undefined, options: RunOptions, tree = false) => {
    const world = tree ? await World.createTree({ "T-1": {} }) : await World.create({ "T-1": {} });
    if (gitName) world.git("config", "user.name", gitName);
    const before = world.snapshot();
    const ran = await run(world, ["note", "T-1", "x", ...(tree ? ["--root", world.root] : []), "--json"], options);
    return { world, before, ...ran };
  };
  const alias = await noted("levente", { env: { USER: "zed" } });
  expect([author(alias.world), alias.stderr]).toEqual(["Levente Kiss", ""]);
  const asIs = await noted("Zed Q", { env: { USER: "zed" } });
  expect(author(asIs.world)).toBe("Zed Q");
  expect(asIs.stderr).toMatch(/^warning: .*Zed Q/);
  const email = await noted("anna@example.com", { env: { USER: "zed" } });
  expect([email.code, email.json.error.code]).toEqual([1, "no-identity"]);
  expect(email.world.snapshot()).toEqual(email.before);
  const root = await noted(undefined, { env: { USER: "zed" } }, true);
  expect([author(root.world), root.git]).toEqual(["zed", []]);
  expect(root.stderr).toMatch(/^warning: .*zed/);
  const windows = await noted(undefined, { env: { USER: undefined, USERNAME: "levente" }, platform: "win32" });
  expect(author(windows.world)).toBe("Levente Kiss");
});
