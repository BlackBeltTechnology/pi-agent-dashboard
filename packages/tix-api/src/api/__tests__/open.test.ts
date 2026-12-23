import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { commandLines } from "../../../test-support/fakes.js";
import { fails, World } from "../../../test-support/world.js";
import { openTicketsWith } from "../open.js";
import type { Identity } from "../types.js";

const SESSION = "0a1b2c3d-1111-4222-8333-abcdefabcdef";

describe("opening (A1)", () => {
  it("uses the given root and person, whatever the environment says", async () => {
    const world = await World.create({ "T-1": {} });
    const other = await World.create({ "T-1": {}, "T-2": {} });
    const before = other.snapshot();
    const saved = { ...process.env };
    Object.assign(process.env, { TIX_ROOT: other.root, TIX_PERSON: "Anna Szabó", TIX_BASE: "nope", TIX_LOCK_TIMEOUT_MS: "abc", PI_SESSION_ID: SESSION, USER: "anna" });
    // What a git hook sets.
    world.extraEnv = { GIT_DIR: join(other.root, ".git"), GIT_INDEX_FILE: join(other.root, ".git/index"), GIT_WORK_TREE: other.root };
    try {
      const tickets = await world.open();
      expect(tickets.root).toBe(world.root);
      await tickets.claim("T-1");
      expect((await tickets.list()).tickets.map((t) => t.key)).toEqual(["T-1"]);
    } finally {
      process.env = saved;
      world.extraEnv = {};
    }
    expect(world.events("T-1").at(-2)).toMatchObject({ op: "assign", assignee: "Levente Kiss", actor: "Levente Kiss" });
    expect(other.snapshot()).toEqual(before);
  });

  it("opens the superproject from inside a submodule, nested ones included", async () => {
    const world = await World.create({ "T-1": {} });
    const inner = await World.create({}, { origin: false });
    const outer = await World.create({}, { origin: false });
    rmSync(join(inner.root, "tickets"), { recursive: true });
    const add = (target: World, source: World, path: string) => target.git("-c", "protocol.file.allow=always", "submodule", "add", "-q", source.root, path);
    add(outer, inner, "deep");
    outer.commit();
    add(world, outer, "sub");
    world.git("-c", "protocol.file.allow=always", "submodule", "update", "-q", "--init", "--recursive");
    for (const directory of ["sub", "sub/deep", "sub/tickets"]) {
      const tickets = await openTicketsWith({ root: join(world.root, directory) }, {}, world.seams());
      expect(tickets.root).toBe(world.root);
    }
  });

  it("takes a path with a line break, and turns a refused look into `io`", async () => {
    const world = await World.create({ "T-1": {} }, { origin: false });
    const odd = join(world.base, "a\nb");
    renameSync(world.root, odd);
    expect((await openTicketsWith({ root: odd }, {}, world.seams())).root).toBe(odd);
    const seams = world.seams({ fs: { stat: () => { throw Object.assign(new Error("denied"), { code: "EACCES" }); } } });
    await fails(openTicketsWith({ root: odd }, {}, seams), "io");
    await fails(openTicketsWith({ root: odd, mode: "tree" }, {}, seams), "io");
  });

  it("starts no git in tree mode", async () => {
    const world = await World.createTree({ "T-1": {} });
    const seams = world.seams();
    const tickets = await world.open({}, seams);
    await tickets.move("T-1", "in-review");
    expect((await tickets.list({ status: "in-review" })).tickets).toHaveLength(1);
    await tickets.validate();
    await tickets.search("ticket");
    expect(commandLines(seams)).toEqual([]);
    expect(world.exists(".git")).toBe(false);
  });

  it("refuses a relative root, a directory without tickets and what tree mode cannot do", async () => {
    const world = await World.createTree({ "T-1": {} });
    const empty = join(world.base, "empty");
    mkdirSync(empty);
    const open = (root: string, mode: "git" | "tree") => openTicketsWith({ root, mode }, {}, world.seams());
    await fails(open("repo", "tree"), "usage");
    await fails(open(empty, "tree"), "not-a-ticket-repo");
    await fails(open(empty, "git"), "not-a-ticket-repo");
    await fails(open(join(world.base, "missing"), "git"), "not-a-ticket-repo");
    await fails(world.open({ baseRef: "origin/develop" }), "usage");
    const tickets = await world.open();
    await fails(tickets.resolve(), "usage");
    await fails(tickets.fetch("T-1", "a-7HM2QX"), "usage");
    await fails(tickets.validate({ base: "develop" }), "usage");
    await fails(tickets.new("Task", "x", { base: "develop" }), "usage");
    // @ts-expect-error an option nobody defined is a mistake
    await fails(world.open({ rooot: "x" }), "usage");
  });
});

describe("identity of a write (A2)", () => {
  const cases: { name: string; identity: Identity | undefined; git?: string; actor?: string; person?: string; warns?: boolean; code?: "usage" | "no-identity" | "unknown-value" }[] = [
    { name: "canonical person", identity: { person: "Anna Szabó", sessionId: SESSION }, actor: "Anna Szabó", person: "Anna Szabó" },
    { name: "bot", identity: { person: "pi-agent" }, actor: "pi-agent", person: "pi-agent" },
    { name: "alias as person", identity: { person: "levente" }, code: "unknown-value" },
    { name: "unknown person", identity: { person: "Bob" }, code: "unknown-value" },
    { name: "login alias", identity: { login: "levente" }, git: "anna", actor: "Levente Kiss", person: "Levente Kiss" },
    { name: "session for a login", identity: { login: "levente", sessionId: SESSION }, actor: SESSION, person: "Levente Kiss" },
    { name: "unknown login, git alias", identity: { login: "bob" }, git: "anna", actor: "Anna Szabó", person: "Anna Szabó" },
    { name: "empty identity, git alias", identity: {}, git: "levente", actor: "Levente Kiss", person: "Levente Kiss" },
    { name: "unknown git name wins over the login", identity: { login: "bob" }, git: "Carol C", actor: "Carol C", person: "Carol C", warns: true },
    { name: "unknown login alone", identity: { login: "bob" }, actor: "bob", person: "bob", warns: true },
    { name: "email", identity: { login: "bob" }, git: "a@b", code: "no-identity" },
    { name: "nothing", identity: {}, code: "no-identity" },
    { name: "empty session id", identity: { login: "levente", sessionId: "" }, code: "usage" },
    { name: "uppercase session id", identity: { login: "levente", sessionId: SESSION.toUpperCase() }, code: "usage" },
  ];

  it.each(cases)("$name", async ({ identity, git, actor, person, warns = false, code }) => {
    const world = await World.create({ "T-1": {} }, { origin: false });
    if (git) world.git("config", "user.name", git);
    const before = world.snapshot();
    const tickets = await world.open({ identity });
    if (code) {
      await fails(tickets.claim("T-1"), code);
      expect(world.snapshot()).toEqual(before);
      return;
    }
    const { warnings, ticket } = await tickets.claim("T-1");
    expect(world.events("T-1").at(-2)).toMatchObject({ op: "assign", actor, assignee: person });
    expect(ticket.assignee).toBe(person);
    expect(warnings).toEqual(warns ? [expect.objectContaining({ code: "person-unverified", person })] : []);
  });

  it("looks nothing up without an identity", async () => {
    const world = await World.create({ "T-1": {} }, { origin: false });
    const seams = world.seams();
    const tickets = await world.open({ identity: undefined }, seams);
    seams.calls.length = 0;
    await fails(tickets.move("T-1", "done"), "no-identity");
    expect(commandLines(seams)).toEqual([]);
  });

  it("reads need no identity", async () => {
    const world = await World.create({ "T-1": {} }, { origin: false });
    const tickets = await world.open({ identity: undefined });
    expect((await tickets.show("T-1")).key).toBe("T-1");
    expect((await tickets.validate()).diagnostics).toEqual([]);
  });

  it("a config that is no YAML stops every operation with its diagnostics", async () => {
    const world = await World.create({ "T-1": {} }, { origin: false });
    writeFileSync(world.path("tickets/config.yaml"), "a: [");
    const tickets = await world.open();
    const error = await fails(tickets.list(), "validation-failed");
    expect(error.details).toMatchObject({ cause: "config-unparseable", diagnostics: [{ file: "tickets/config.yaml" }] });
  });
});
