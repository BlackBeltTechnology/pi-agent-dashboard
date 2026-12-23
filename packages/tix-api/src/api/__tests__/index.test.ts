import { spawnSync } from "node:child_process"; // ban:child_process-ok (test: a wait that blocks)
import { chmodSync, renameSync, rmSync, statSync, truncateSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { NOW } from "../../../test-support/fakes.js";
import { runProcess } from "../../../test-support/processes.js";
import { fails, type Seed, World } from "../../../test-support/world.js";

const titled = (title: string, more: Seed = {}): Seed => ({ ...more, static: { title } });
const file = (world: World) => join(world.sharedDirectory, "search.db");
const find = async (world: World, query: string) => (await (await world.open()).search(query)).hits.map((h) => h.key);

describe("the index follows the files (S4)", () => {
  it("after every kind of change", async () => {
    const world = await World.create({ "T-1": titled("one"), "T-2": titled("two"), "T-9": titled("nine") }, { origin: false });
    const tickets = await world.open();
    expect(await find(world, "one")).toEqual(["T-1"]);
    await tickets.note("T-1", "a zebra");
    expect(await find(world, "zebra")).toEqual(["T-1"]);
    world.replace("tickets/T-2/ticket.md", "Text.", "An uncommitted giraffe.");
    expect(await find(world, "giraffe")).toEqual(["T-2"]);
    expect(await find(world, "text")).not.toContain("T-2");
    world.git("stash", "-q");
    expect(await find(world, "giraffe")).toEqual([]);

    world.git("switch", "-qc", "without");
    world.git("rm", "-rq", "tickets/T-9");
    world.git("commit", "-qm", "gone");
    expect(await find(world, "nine")).toEqual([]);
    world.git("switch", "-q", "develop");
    expect(await find(world, "nine")).toEqual(["T-9"]);

    // A renamed folder keeps the signatures of its files.
    renameSync(world.path("tickets/T-9"), world.path("tickets/T-10"));
    expect(await find(world, "nine")).toEqual(["T-10"]);
    rmSync(world.path("tickets/T-10"), { recursive: true });
    expect(await find(world, "nine")).toEqual([]);
    expect(world.git("status", "--porcelain")).not.toContain("search");
  });

  it("weights and links are read from the files each time", async () => {
    const world = await World.create({ "T-1": titled("same"), "T-2": titled("same") }, { origin: false });
    const tickets = await world.open();
    expect(await find(world, "same")).toEqual(["T-2", "T-1"]);
    world.editConfig((c) => (c.search_weights = [{ when: { changes: { exists: true } }, factor: 0.5 }]));
    world.write("openspec/changes/x/proposal.md", "x");
    await tickets.link("T-2", { change: "x" });
    expect(await find(world, "same")).toEqual(["T-1", "T-2"]);
    expect((await tickets.search("same", { filters: [{ field: "changes", op: "exists", value: true }] })).hits.map((h) => h.key)).toEqual(["T-2"]);
  });

  it("says so when the files keep changing", async () => {
    const world = await World.create({ "T-1": titled("one") }, { origin: false });
    const seams = world.seams();
    const { list } = seams.fs;
    let n = 0;
    seams.fs.list = (path) => {
      if (path.endsWith("/tickets")) world.write(`tickets/T-${100 + n++}/ticket.md`, "x");
      return list(path);
    };
    const { hits, notices } = await (await world.open({}, seams)).search("one");
    expect(hits.map((h) => h.key)).toEqual(["T-1"]);
    expect(notices).toEqual([expect.objectContaining({ code: "index-stale" })]);
  });
});

it("changes are written to the file, not only to the answer", async () => {
  const world = await World.create({ "T-1": titled("one"), "T-2": titled("two"), "T-3": titled("three") }, { origin: false });
  await find(world, "one");
  const tickets = await world.open();
  await tickets.edit("T-1", { title: "zebra" });
  await tickets.note("T-2", "giraffe");
  rmSync(world.path("tickets/T-3"), { recursive: true });
  expect(await find(world, "zebra")).toEqual(["T-1"]);
  const database = new DatabaseSync(file(world));
  expect(database.prepare("SELECT key, title, comments FROM stemmed ORDER BY key").all()).toEqual([
    { key: "T-1", title: "zebra", comments: "" },
    { key: "T-2", title: "two", comments: "giraffe" },
  ]);
  expect(database.prepare("SELECT count(*) AS n FROM typed WHERE typed MATCH 'one OR three'").get()).toEqual({ n: 0 });
  database.close();
});

describe("the index needs no setup (S5)", () => {
  it.each<[string, (w: World) => void]>([
    ["truncated", (w) => truncateSync(file(w), 5000)],
    ["no database", (w) => w.write(".git/tix/search.db", "nonsense ".repeat(2000))],
    ["another layout", (w) => {
      const database = new DatabaseSync(file(w));
      database.exec("PRAGMA user_version = 99; DROP TABLE ticket; CREATE TABLE ticket (x)");
      database.close();
    }],
    ["a table missing", (w) => {
      const database = new DatabaseSync(file(w));
      database.exec("DROP TABLE typed");
      database.close();
    }],
  ])("rebuilds a file that is %s", async (_name, damage) => {
    const world = await World.create({ "T-1": titled("one") }, { origin: false });
    expect(await find(world, "one")).toEqual(["T-1"]);
    for (const suffix of ["-wal", "-shm"]) rmSync(`${file(world)}${suffix}`, { force: true });
    damage(world);
    expect(await find(world, "one")).toEqual(["T-1"]);
    const database = new DatabaseSync(file(world));
    expect(database.prepare("SELECT key FROM ticket").all()).toEqual([{ key: "T-1" }]);
    database.close();
  });

  it.skipIf(process.getuid?.() === 0)("answers from memory when the git directory is read-only", async () => {
    const world = await World.create({ "T-1": titled("one") }, { origin: false });
    chmodSync(join(world.root, ".git"), 0o555);
    try {
      expect(await find(world, "one")).toEqual(["T-1"]);
    } finally {
      chmodSync(join(world.root, ".git"), 0o755);
    }
    expect(world.exists(".git/tix")).toBe(false);
  });

  it("and leaves no file in tree mode", async () => {
    const world = await World.createTree({ "T-1": titled("one") });
    const before = world.snapshot();
    expect(await find(world, "one")).toEqual(["T-1"]);
    expect(world.snapshot()).toEqual(before);
  });

  it("each worktree has its own", async () => {
    const world = await World.create({ "T-1": titled("one") }, { origin: false });
    const second = join(world.base, "wt2");
    world.git("worktree", "add", "-q", second, "HEAD", "-b", "second");
    await find(world, "one");
    const { outcome } = runProcess(world, { root: second, call: ["search", "one"] });
    expect(await outcome).toMatchObject({ ok: true, result: { hits: [{ key: "T-1" }] } });
    expect(world.exists(".git/worktrees/wt2/tix/search.db")).toBe(true);
  });
});

describe("others at the index (S6)", () => {
  /** Hold the write transaction, as an indexing process does. */
  function hold(world: World): () => void {
    const database = new DatabaseSync(file(world));
    database.exec("BEGIN IMMEDIATE");
    return () => database.close();
  }

  it("it answers from the old index after two seconds, and never delays a write", async () => {
    const world = await World.create({ "T-1": titled("one") }, { origin: false });
    await find(world, "one");
    const release = hold(world);
    try {
      const seams = world.seams();
      const tickets = await world.open({}, seams);
      await tickets.note("T-1", "zebra");
      expect(seams.clock.now()).toBe(NOW);
      const { hits, notices } = await tickets.search("one");
      expect(hits.map((h) => h.key)).toEqual(["T-1"]);
      expect(notices).toEqual([expect.objectContaining({ code: "index-stale" })]);
      expect(seams.clock.now() - NOW).toBe(2_000);
      expect(new Set(seams.clock.sleeps)).toEqual(new Set([25]));
      const controller = new AbortController();
      const waiting = tickets.search("one", {}, { signal: controller.signal });
      controller.abort();
      await fails(waiting, "cancelled");
    } finally {
      release();
    }
    expect(await find(world, "zebra")).toEqual(["T-1"]);
  });

  it("it needs no lock when nothing changed", async () => {
    const world = await World.create({ "T-1": titled("one") }, { origin: false });
    await find(world, "one");
    const release = hold(world);
    try {
      const seams = world.seams();
      expect((await (await world.open({}, seams)).search("one")).notices).toEqual([]);
      expect(seams.clock.now()).toBe(NOW);
    } finally {
      release();
    }
  });

  it("it builds a private one when there is none yet", async () => {
    const world = await World.create({ "T-1": titled("one") }, { origin: false });
    world.writeRegistry("claims", []);
    const release = hold(world);
    try {
      const { hits, notices } = await (await world.open()).search("one");
      expect([hits.map((h) => h.key), notices]).toEqual([["T-1"], []]);
    } finally {
      release();
    }
  });

  it("another search may renew entries between ranking and snippets", async () => {
    const world = await World.create({ "T-1": titled("zebra one"), "T-2": titled("zebra two") }, { origin: false });
    await find(world, "zebra");
    const seams = world.seams();
    const { read } = seams.fs;
    let other: string | undefined;
    seams.fs.read = (path) => {
      // The states of the matches are read after ranking and before the snippets. Meanwhile both tickets change, and
      // another process indexes them to the end.
      if (path.endsWith("T-1/ticket.md") && other === undefined) {
        for (const key of ["T-1", "T-2"]) world.write(`tickets/${key}/ticket.md`, `${world.read(`tickets/${key}/ticket.md`)}\nmore\n`);
        const args = ["--import", "tsx", fileURLToPath(new URL("../../../test-support/runner.ts", import.meta.url)), JSON.stringify({ root: world.root, call: ["search", "zebra"] })];
        other = spawnSync(process.execPath, args, { env: { ...world.env(), NODE_OPTIONS: "" }, encoding: "utf8" }).stdout;
      }
      return read(path);
    };
    const { hits } = await (await world.open({}, seams)).search("zebra");
    expect(hits.map((h) => h.snippet).toSorted()).toEqual(["zebra one", "zebra two"]);
    expect(JSON.parse(other ?? "")).toMatchObject({ ok: true, result: { notices: [] } });
  });

  it("three processes build it at once", async () => {
    const world = await World.create(Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`T-${i + 1}`, titled(`word ${i}`)])), { origin: false });
    const outcomes = await Promise.all([1, 2, 3].map(() => runProcess(world, { call: ["search", "word 77"] }).outcome));
    for (const outcome of outcomes) expect(outcome).toMatchObject({ ok: true, result: { notices: [] } });
    expect(new Set(outcomes.map((o) => o.ok && o.result.hits[0].key))).toEqual(new Set(["T-78"]));
    expect(statSync(file(world)).size).toBeGreaterThan(0);
  });

  it("a cancelled build is rolled back, and the next search is right", async () => {
    const world = await World.create(Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`T-${i + 1}`, titled("word")])), { origin: false });
    const controller = new AbortController();
    const seams = world.seams();
    const { read } = seams.fs;
    let reads = 0;
    seams.fs.read = (path) => {
      if (++reads === 250) controller.abort();
      return read(path);
    };
    await fails((await world.open({}, seams)).search("word", {}, { signal: controller.signal }), "cancelled");
    const database = new DatabaseSync(file(world));
    expect(database.prepare("SELECT count(*) AS n FROM ticket").get()).toEqual({ n: 0 });
    database.close();
    expect((await (await world.open()).search("word", { limit: 1000 })).hits).toHaveLength(300);
  });
});
