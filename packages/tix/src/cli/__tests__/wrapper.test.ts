/** Every command is one operation of the API: same tree, same result, same error (E107). */
import { cpSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { TicketError, Tickets } from "@blackbelt-technology/tix-api/api";
import { expect, it } from "vitest";
import { initTicketsWith } from "../../../../tix-api/src/api/init.js";
import { openTicketsWith } from "../../../../tix-api/src/api/open.js";
import { fixedIds } from "../../../../tix-api/test-support/fakes.js";
import { enableLfs, LfsServer, requireGitLfs } from "../../../../tix-api/test-support/lfs.js";
import { branches, merge } from "../../../../tix-api/test-support/merge.js";
import { type Seed, snapshot, World } from "../../../../tix-api/test-support/world.js";
import { checkAnswer, run, words } from "../../../test-support/run.js";
import { COMMANDS } from "../commands.js";
import { exitCodeOf } from "../main.js";

const SHA = "a".repeat(40);

interface Case {
  line: string[];
  api: (tickets: Tickets, world: World) => Promise<unknown>;
  seeds?: Record<string, Seed>;
  prepare?: (world: World) => Promise<void> | void;
}

const SEEDS: Record<string, Seed> = {
  "T-1": { status: "todo", static: { labels: "[a]" } },
  "T-2": { status: "todo", links: { blocks: ["T-3"] } },
  "T-3": { status: "todo", links: { is_blocked_by: ["T-2"] } },
  "T-4": { status: "in-review", assignee: "Anna Szabó" },
};
const mine: Record<string, Seed> = { "T-1": { status: "in-progress", assignee: "Levente Kiss" } };

/** For each command: a line that succeeds, and one that fails. */
const CASES: Record<string, Case[]> = {
  init: [
    { line: ["init", "--prefix", "T"], api: (_, world) => initTicketsWith({ root: world.root, prefix: "T" }, {}, world.seams()) },
    { line: ["init", "--prefix", "t"], api: (_, world) => initTicketsWith({ root: world.root, prefix: "t" }, {}, world.seams()) },
  ],
  new: [
    {
      line: ["new", "Bug", "A title", ...words("--parent T-1 --priority High --component api --component ui --module judo-core --label x --base origin/develop")],
      api: (t) => t.new("Bug", "A title", { parent: "T-1", priority: "High", components: ["api", "ui"], modules: ["judo-core"], labels: ["x"], base: "origin/develop" }),
    },
    { line: ["new", "Bug", "Old", ...words("--status done --resolution Fixed --confirm-done")], api: (t) => t.new("Bug", "Old", { status: "done", resolution: "Fixed", confirmDone: true }) },
    { line: ["new", "Bug", "Old", ...words("--status done")], api: (t) => t.new("Bug", "Old", { status: "done" }) },
  ],
  list: [
    { line: words("list --status todo --type Task"), api: (t) => t.list({ status: "todo", type: "Task" }) },
    { line: words("list --filter rank:gte:x"), api: (t) => t.list({ filters: [{ field: "rank", op: "gte", value: "x" }] }) },
  ],
  search: [
    { line: words("search ticket --type Task --limit 2"), api: (t) => t.search("ticket", { limit: 2, filters: [{ field: "type", op: "eq", value: "Task" }] }) },
    { line: words("search ticket --limit 0"), api: (t) => t.search("ticket", { limit: 0 }) },
  ],
  show: [
    { line: words("show T-2"), api: (t) => t.show("T-2") },
    { line: words("show T-9"), api: (t) => t.show("T-9") },
  ],
  next: [
    { line: words("next"), api: (t) => t.next() },
    { line: words("next --component none"), api: (t) => t.next({ component: "none" }) },
    { line: words("next"), api: (t) => t.next(), prepare: (w) => w.editConfig((c) => Object.assign(c.workflow, { start: "backlog" })) },
  ],
  claim: [
    { line: words("claim T-1"), api: (t) => t.claim("T-1") },
    { line: words("claim T-4 --force --backward"), api: (t) => t.claim("T-4", { force: true, backward: true }) },
    { line: words("claim T-4 --backward"), api: (t) => t.claim("T-4", { backward: true }) },
  ],
  release: [
    { line: words("release T-1"), api: (t) => t.release("T-1"), seeds: mine },
    { line: words("release T-4"), api: (t) => t.release("T-4") },
  ],
  move: [
    { line: ["move", "T-1", "not-planned", "--reason", "no need", "--resolution", "Obsolete"], api: (t) => t.move("T-1", "not-planned", { reason: "no need", resolution: "Obsolete" }) },
    { line: words("move T-1 duplicate --of T-2"), api: (t) => t.move("T-1", "duplicate", { of: "T-2" }) },
    { line: words("move T-4 todo"), api: (t) => t.move("T-4", "todo") },
    { line: words("move T-1 shipped"), api: (t) => t.move("T-1", "shipped") },
  ],
  link: [
    { line: words("link T-1 T-2 --rel blocks"), api: (t) => t.link("T-1", { rel: "blocks", key: "T-2" }) },
    { line: words("link T-1 X-9 --rel blocks --url https://example.com/X-9"), api: (t) => t.link("T-1", { rel: "blocks", key: "X-9", url: "https://example.com/X-9" }) },
    { line: words("link T-1 --pr https://example.com/pr/1"), api: (t) => t.link("T-1", { pr: "https://example.com/pr/1" }) },
    { line: words(`link T-1 --commit repo@${SHA} --url https://example.com/c`), api: (t) => t.link("T-1", { commit: `repo@${SHA}`, url: "https://example.com/c" }) },
    { line: words("link T-1 --change none"), api: (t) => t.link("T-1", { change: "none" }) },
    { line: words("link T-1 T-2"), api: (t) => t.link("T-1", { key: "T-2" } as never) },
  ],
  unlink: [
    { line: words("unlink T-2 T-3 --rel blocks"), api: (t) => t.unlink("T-2", { rel: "blocks", key: "T-3" }) },
    { line: words("unlink T-1 --pr https://example.com/pr/1"), api: (t) => t.unlink("T-1", { pr: "https://example.com/pr/1" }) },
    { line: words("unlink T-1 T-2 --rel parent"), api: (t) => t.unlink("T-1", { rel: "parent", key: "T-2" }) },
  ],
  note: [
    { line: ["note", "T-1", "looks good", "--theme", "decision"], api: (t) => t.note("T-1", "looks good", { themes: ["decision"] }) },
    { line: words("note T-1 x --theme legacy"), api: (t) => t.note("T-1", "x", { themes: ["legacy"] }) },
  ],
  attach: [
    { line: words("attach T-1 https://example.com/a.png --type image/x"), api: (t) => t.attach("T-1", "https://example.com/a.png", { type: "image/x" }) },
    { line: words(`attach T-1 repo:docs/a.md@${SHA}`), api: (t) => t.attach("T-1", `repo:docs/a.md@${SHA}`) },
    { line: words("attach T-1 missing.png"), api: (t, w) => t.attach("T-1", w.path("missing.png")) },
    { line: words("attach T-1 http://example.com/a.png"), api: (t) => t.attach("T-1", "http://example.com/a.png") },
  ],
  fetch: [{ line: words("fetch T-1 a-7HM2QX"), api: (t) => t.fetch("T-1", "a-7HM2QX") }],
  edit: [
    {
      line: [...words("edit T-1 --type Bug --priority High --rank 7 --module judo-core --add-label b --remove-label a --fix-version 1.2 --set components=[api,ui] --title"), "New"],
      api: (t) => t.edit("T-1", { title: "New", type: "Bug", priority: "High", rank: 7, modules: ["judo-core"], addLabels: ["b"], removeLabels: ["a"], fixVersions: ["1.2"], set: { components: ["api", "ui"] } }),
    },
    { line: words("edit T-1 --unset team"), api: (t) => t.edit("T-1", { unset: ["team"] }) },
  ],
  resolve: [
    {
      line: words("resolve"),
      api: (t) => t.resolve(),
      prepare: async (world) => {
        const write = (text: string) => async () => void (await (await world.open()).new("Task", text));
        await branches(world, { feature: write("mine"), develop: write("theirs") });
        merge(world);
      },
    },
    { line: words("resolve --base origin/none"), api: (t) => t.resolve({ base: "origin/none" }) },
    { line: words("resolve --drop-event T-1 AAAAAA --reid T-2 BBBBBB"), api: (t) => t.resolve({ dropEvents: [{ key: "T-1", id: "AAAAAA" }], reid: [{ key: "T-2", id: "BBBBBB" }] }) },
  ],
  validate: [
    { line: words("validate"), api: (t) => t.validate() },
    { line: words("validate T-1 --base origin/develop --allow-import"), api: (t) => t.validate({ key: "T-1", base: "origin/develop", allowImport: true }) },
    { line: words("validate --fix-derived --drop-torn-line T-1"), api: (t) => t.validate({ fixDerived: true, dropTornLine: ["T-1"] }), prepare: (w) => w.write("tickets/T-1/events.jsonl", `${w.read("tickets/T-1/events.jsonl")}{"id"`) },
    { line: words("validate --fix --rename-key priority=urgency"), api: (t) => t.validate({ fix: true, renameKey: { priority: "urgency" } }) },
    { line: words("validate"), api: (t) => t.validate(), prepare: (w) => w.replace("tickets/T-2/ticket.md", "status: todo", "status: done") },
  ],
};

it("has cases for every command", () => {
  expect(Object.keys(CASES).sort()).toEqual(Object.keys(COMMANDS).sort());
});

/** The same tree in another place, with the same ids and time ahead. */
function copyOf(world: World, name: string): World {
  const copy = Object.create(world, { root: { value: join(world.base, name) } }) as World;
  cpSync(world.root, copy.root, { recursive: true });
  return copy;
}

const sameIds = (world: World) => world.seams({ random: fixedIds() });
const inRoot = (value: unknown, from: World) => JSON.parse(JSON.stringify(value).replaceAll(from.root, "<root>"));

async function compare(world: World, { line, api }: Case): Promise<number> {
  const [byApi, asText] = [copyOf(world, "by-api"), copyOf(world, "as-text")];
  const tickets = await openTicketsWith({ root: byApi.root, identity: { login: "levente" } }, {}, sameIds(byApi));
  const outcome = await api(tickets, byApi).then(
    (result) => ({ result }),
    (error: TicketError) => ({ error }),
  );
  const ran = await run(world, [...line, "--json"], { seams: sameIds(world) });
  const text = await run(asText, line, { seams: sameIds(asText) });

  const plain = (w: World) => snapshot(w.path("tickets"));
  expect(plain(world)).toEqual(plain(byApi));
  expect(plain(asText)).toEqual(plain(byApi));
  expect(text.code).toBe(ran.code);
  if ("error" in outcome) {
    const { code, message, details } = outcome.error;
    expect(ran.code).toBe(exitCodeOf(code));
    expect(ran.json.error.code).toBe(code);
    // The command names the flag, or refuses the value before the API sees it.
    if (code !== "usage") expect(inRoot(ran.json.error, world)).toEqual(inRoot({ code, message, ...(Object.keys(details).length > 0 ? { details } : {}) }, byApi));
    expect([text.stdout, text.stderr]).toEqual(["", expect.stringContaining(`(${code})`)]);
    return ran.code;
  }
  const { warnings = [] } = outcome.result as { warnings?: { code: string }[] };
  expect(inRoot(ran.json.result, world)).toEqual(inRoot(outcome.result, byApi));
  expect(text.stdout.trim()).not.toBe("");
  for (const { stderr } of [ran, text]) {
    expect(stderr.split("\n").filter(Boolean)).toHaveLength(warnings.length);
    expect(stderr === "" || stderr.startsWith("warning: ")).toBe(true);
  }
  return ran.code;
}

for (const [name, cases] of Object.entries(CASES)) {
  it(`${name} does what the operation does (E107)`, { timeout: 60_000 }, async () => {
    const codes: number[] = [];
    for (const one of cases) {
      const world = await World.create(one.seeds ?? SEEDS);
      await one.prepare?.(world);
      codes.push(await compare(world, one));
    }
    expect(codes.some((code) => code !== 0)).toBe(true);
    if (name !== "fetch") expect(codes).toContain(0);
  });
}

it("names in details what lets a person go on", async () => {
  const world = await World.create({ "T-1": {} });
  world.write("tickets/T-1/events.jsonl", `${world.read("tickets/T-1/events.jsonl")}{"id"`);
  expect((await run(world, words("note T-1 x"))).stderr).toContain("--drop-torn-line T-1");
  const other = await World.create({ "T-1": {} });
  const holder = other.path("tickets/.lock");
  writeFileSync(holder, JSON.stringify({ pid: process.pid, host: other.seams().host, started: new Date().toISOString(), token: "x" }));
  const busy = await run(other, words("note T-1 x --json"), { env: { TIX_LOCK_TIMEOUT_MS: "0" } });
  expect([busy.code, busy.json.error.code]).toEqual([3, "lock-busy"]);
});

const lfs = requireGitLfs();
it.skipIf(!lfs.run)(`attaches a file named from the working directory, and fetches it${lfs.run ? "" : ` (${lfs.reason})`}`, async () => {
  const world = await World.create({ "T-1": {} });
  const server = await LfsServer.start();
  try {
    writeFileSync(join(world.base, "shot.png"), "bytes");
    enableLfs(world);
    world.git("config", "lfs.url", server.url);
    const attached = await run(world, words("attach T-1 ../shot.png --json"));
    expect(attached.code).toBe(0);
    const { id, location } = attached.json.result.attachment;
    world.git("commit", "-q", "-m", "attach");
    await world.gitAsync("lfs", "push", "--all", "origin");
    expect(server.objects.size).toBe(1);
    const fetched = await run(world, ["fetch", "T-1", id, "--json"]);
    expect([fetched.code, fetched.json.result.path]).toEqual([0, `tickets/T-1/${location}`]);
  } finally {
    await server.stop();
  }
});

it("keeps the answer of a process equal to the one in here", () => {
  // `checkAnswer` is what every test above relies on.
  expect(() => checkAnswer(`{"v":1,"ok":true,"command":"version","result":{}}\n`, 0)).toThrow();
  expect(() => checkAnswer(`{"v":1,"ok":false,"command":"x","error":{"code":"usage","message":"m"}}\n`, 1)).toThrow();
  expect(() => checkAnswer(`{}\n{}\n`, 0)).toThrow();
});
