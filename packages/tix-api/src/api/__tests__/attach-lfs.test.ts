import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { commandLines, fixedIds, realClock } from "../../../test-support/fakes.js";
import { installGitShim } from "../../../test-support/git-shim.js";
import { enableLfs, LfsServer, pathWithoutLfs, requireGitLfs } from "../../../test-support/lfs.js";
import { changedPaths, fails, type Seed, sha, snapshot, World } from "../../../test-support/world.js";
import { sanitizeFileName } from "../../format/index.js";
import { openTicketsWith } from "../open.js";

const lfs = requireGitLfs();
const SHOT = Buffer.alloc(10_240, "shot ");
const ID = "a-7HM2QX";
const STORED = `tickets/T-1/attachments/${ID}-shot.png`;

const servers: LfsServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await server.stop();
});

/** R with LFS filters on and a file to attach. */
async function withFile(name = "shot.png", content: Uint8Array = SHOT): Promise<{ world: World; file: string }> {
  const world = await World.create({ "T-1": {}, "T-2": {} });
  if (lfs.run) enableLfs(world);
  const file = join(world.base, name);
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, content);
  return { world, file };
}

const attachments = (world: World) => (world.exists("tickets/T-1/attachments") ? readdirSync(world.path("tickets/T-1/attachments")) : undefined);

describe.skipIf(!lfs.run)("attach (needs git-lfs)", () => {
  it("stores the file, records it and stages its pointer (E34)", async () => {
    const { world, file } = await withFile();
    const { attachment, ticket, warnings } = await (await world.open({}, world.seams({ random: fixedIds("7HM2QX") }))).attach("T-1", file);
    expect(attachment).toEqual({ id: ID, file: "shot.png", location: `attachments/${ID}-shot.png`, size: 10_240, type: "image/png", sha256: sha(SHOT), author: "Levente Kiss", created: "2026-12-03T10:00:00Z" });
    expect(ticket.updated).toBe("2026-12-03");
    expect(warnings).toEqual([]);
    expect(world.git("cat-file", "-p", `:${STORED}`)).toBe(`version https://git-lfs.github.com/spec/v1\noid sha256:${sha(SHOT)}\nsize 10240`);
    expect(world.git("diff", "--cached", "--name-only")).toBe(STORED);
    expect(world.events("T-1")).toHaveLength(2);
    expect((await (await world.open()).validate()).diagnostics).toEqual([]);
  });

  it("never overwrites a file (E34)", async () => {
    const { world, file } = await withFile();
    world.write(STORED, "other");
    const before = world.snapshot();
    await fails((await world.open({}, world.seams({ random: fixedIds("7HM2QX") }))).attach("T-1", file), "exists");
    expect(world.snapshot()).toEqual(before);
  });

  it("stages a file whose name the repository ignores", async () => {
    const { world, file } = await withFile("server.log");
    world.write(".gitignore", `${world.read(".gitignore")}*.log\n`);
    const { attachment } = await (await world.open()).attach("T-1", file);
    const path = `tickets/T-1/${attachment.location}`;
    expect(world.git("diff", "--cached", "--name-only")).toBe(path);
    expect((await (await world.open()).validate()).diagnostics).toEqual([]);

    const failed = { code: 128, stdout: Buffer.alloc(0), stderr: "fatal", timedOut: false, aborted: false, missing: false };
    const seams = world.seams({ exec: (args) => (args[0] === "add" ? Promise.resolve(failed) : undefined) });
    const { details } = await fails((await world.open({}, seams)).attach("T-1", file), "external-tool");
    expect(details.retry).toBe(`git add -f -- ${details.location}`);
    world.git(...(details.retry as string).split(" ").slice(1));
    expect((await (await world.open()).validate()).diagnostics).toEqual([]);
  });

  it("uses no shell for a hostile name, and stages outside the lock without a limit (E36)", async () => {
    const { world, file } = await withFile("docs/a b;$(id).png");
    const lockHeld: Record<string, boolean> = {};
    const seams = world.seams({ exec: (args) => void (lockHeld[args[0]] = world.exists("tickets/.lock")) });
    const { attachment } = await (await world.open({}, seams)).attach("T-1", file);
    expect(attachment.location.endsWith(`-${sanitizeFileName("a b;$(id).png")}`)).toBe(true);
    expect(attachments(world)?.some((n) => n.includes("uid="))).toBe(false);
    expect(lockHeld).toMatchObject({ add: false, "cat-file": false });
    expect(seams.calls.filter((c) => c.options.timeout !== undefined)).toEqual([]);
  });

  it("writes only where it may, with a pushed file fetched in between (E54)", async () => {
    const { world, file } = await withFile();
    const outside = () => {
      const all = { ...snapshot(world.root, "repo"), ...snapshot(world.home, "home") };
      return Object.fromEntries(Object.entries(all).filter(([p]) => !/^repo\/(tickets\/T-1\/attachments\/|tickets\/T-1\/[a-z.]+$|\.git\/(tix|lfs|objects)\/|\.git\/index$)/.test(p)));
    };
    const [head, before] = [world.git("rev-parse", "HEAD"), outside()];
    await (await world.open()).attach("T-1", file);
    expect(changedPaths(before, outside())).toEqual([]);
    expect(world.git("rev-parse", "HEAD")).toBe(head);
  });

  it("fails before it writes when the filter is not configured (X7 a)", async () => {
    const { world, file } = await withFile();
    for (const name of ["filter.lfs.clean", "filter.lfs.process"]) world.tryGit("config", "--unset", name);
    const before = world.snapshot();
    expect((await fails((await world.open()).attach("T-1", file), "external-tool")).message).toContain("git lfs install");
    expect(world.snapshot()).toEqual(before);
    expect(attachments(world)).toBeUndefined();
    expect(world.git("ls-files", "tickets/T-1/attachments")).toBe("");
  });

  it("names both commands when raw bytes stay staged (X7 b)", async () => {
    const { world, file } = await withFile();
    const done = (stdout: string, code = 0) => Promise.resolve({ code, stdout: Buffer.from(stdout), stderr: "index.lock exists", timedOut: false, aborted: false, missing: false });
    const seams = world.seams({
      random: fixedIds("7HM2QX"),
      exec: (args) => (args[0] === "cat-file" ? done(args[1] === "-s" ? "10" : "raw bytes!") : args[0] === "rm" ? done("", 128) : undefined),
    });
    const { details } = await fails((await world.open({}, seams)).attach("T-1", file), "external-tool");
    expect(details).toEqual({ location: STORED, retry: `git add -- ${STORED}`, unstage: `git restore --staged ${STORED}` });
  });

  it("takes raw bytes out of the index again", async () => {
    const { world, file } = await withFile();
    // The filter is configured and does nothing.
    world.git("config", "--unset", "filter.lfs.process");
    world.git("config", "filter.lfs.clean", "cat");
    const error = await fails((await world.open()).attach("T-1", file), "external-tool");
    expect(error.message).toContain("git lfs install");
    expect(error.details.unstage).toBeUndefined();
    expect(world.git("ls-files", "tickets/T-1/attachments")).toBe("");
    expect(attachments(world)).toHaveLength(1);
  });

  it("keeps file and row when staging fails (X7 c)", async () => {
    const { world, file } = await withFile();
    const failed = { code: 128, stdout: Buffer.alloc(0), stderr: "fatal", timedOut: false, aborted: false, missing: false };
    const seams = world.seams({ random: fixedIds("7HM2QX"), exec: (args) => (args[0] === "add" ? Promise.resolve(failed) : undefined) });
    const { details } = await fails((await world.open({}, seams)).attach("T-1", file), "external-tool");
    expect(details).toEqual({ location: STORED, retry: `git add -- ${STORED}` });
    expect(attachments(world)).toEqual([`${ID}-shot.png`]);
    expect(world.git("ls-files", "--cached", "tickets/T-1/attachments")).toBe("");
    expect(world.exists("tickets/.lock")).toBe(false);
    expect((await (await world.open()).validate()).diagnostics).toEqual([]);
  });

  it("does not hold other writers up while git stages (X14 b)", async () => {
    const { world, file } = await withFile();
    const shim = installGitShim(world, { when: 'args[0] === "add"', sleepMs: 1500 });
    const attaching = (await world.open({ lockedGitTimeoutMs: 300 }, world.seams({ clock: realClock() }))).attach("T-1", file);
    while (!shim()) await new Promise((resolve) => setTimeout(resolve, 10));
    await (await world.open({ lockTimeoutMs: 0 })).note("T-2", "x");
    const { attachment } = await attaching;
    expect(world.git("cat-file", "-p", `:tickets/T-1/${attachment.location}`)).toContain(`oid sha256:${sha(SHOT)}`);
  });

  it("warns when a push would not send the file (X8)", async () => {
    const { world, file } = await withFile();
    world.git("config", "core.hooksPath", ".githooks");
    const [warning] = (await (await world.open()).attach("T-1", file)).warnings;
    expect(warning.code).toBe("lfs-hook-missing");
    expect(warning.message).toMatch(/\.githooks.*git lfs install/);

    const untracked = await withFile();
    untracked.world.replace(".gitattributes", /^tickets\/\*\/attachments.*\n/m, "");
    const before = untracked.world.snapshot();
    expect((await fails((await untracked.world.open()).attach("T-1", untracked.file), "external-tool")).message).toContain("git lfs install");
    expect(untracked.world.snapshot()).toEqual(before);
  });

  it("a cancelled copy leaves nothing", async () => {
    const { world, file } = await withFile();
    const controller = new AbortController();
    const seams = world.seams();
    const { copy } = seams.fs;
    seams.fs.copy = (from, to, signal) => {
      controller.abort();
      return copy(from, to, signal);
    };
    const before = world.snapshot();
    await fails((await world.open({}, seams)).attach("T-1", file, {}, { signal: controller.signal }), "cancelled");
    expect(world.snapshot()).toEqual(before);
    expect(attachments(world)).toBeUndefined();
  });
});

describe("attach without git-lfs", () => {
  it("records references, and stores files in tree mode (E35)", async () => {
    const world = await World.create({ "T-1": {} });
    world.searchPath = pathWithoutLfs(world);
    const tickets = await world.open();
    const repo = await tickets.attach("T-1", "repo:models/a.model@3f2c1d0");
    expect(repo.attachment).toMatchObject({ file: "a.model", location: "repo:models/a.model@3f2c1d0", size: null, sha256: "" });
    expect((await tickets.attach("T-1", "https://example.com/spec.pdf")).attachment).toMatchObject({ file: "spec.pdf", type: "application/pdf" });
    expect(attachments(world)).toBeUndefined();
    expect((await tickets.validate()).diagnostics).toEqual([]);

    const tree = await World.createTree({ "T-1": {} });
    writeFileSync(join(tree.base, "shot.png"), SHOT);
    const seams = tree.seams();
    const { attachment } = await (await tree.open({}, seams)).attach("T-1", join(tree.base, "shot.png"));
    expect(readFileSync(tree.path(`tickets/T-1/${attachment.location}`)).equals(SHOT)).toBe(true);
    expect(commandLines(seams)).toEqual([]);
    expect((await (await tree.open()).validate()).diagnostics).toEqual([]);
  });

  it("names git-lfs, and everything else works (X6)", async () => {
    const world = await World.create({ "T-1": { attachments: [[ID, "shot.png", `attachments/${ID}-shot.png`, "10240", "image/png", sha(SHOT), "Levente Kiss", "2026-12-02T10:00:00Z"]] } });
    world.write(STORED, `version https://git-lfs.github.com/spec/v1\noid sha256:${sha(SHOT)}\nsize 10240\n`);
    writeFileSync(join(world.base, "shot.png"), SHOT);
    world.searchPath = pathWithoutLfs(world);
    const tickets = await world.open();
    const before = world.snapshot();
    expect((await fails(tickets.attach("T-1", join(world.base, "shot.png")), "external-tool")).message).toContain("git-lfs");
    expect((await fails(tickets.fetch("T-1", ID), "external-tool")).message).toContain("git-lfs");
    expect(world.snapshot()).toEqual(before);
    expect((await tickets.validate()).diagnostics).toEqual([]);
    expect((await tickets.show("T-1")).attachments).toHaveLength(1);
  });

  it("refuses what is no source", async () => {
    const world = await World.create({ "T-1": {} });
    const tickets = await world.open();
    for (const source of ["shot.png", "repo:../x@3f2c1d0", "repo:x", "http://h/x", "ftp://h/x", world.base]) await fails(tickets.attach("T-1", source), "usage");
    await fails(tickets.attach("T-1", join(world.base, "missing")), "not-found");
  });
});

describe("fetch input (E38)", () => {
  it("never hands a hostile location to git", async () => {
    const row = (id: string, file: string, location: string) => [id, file, location, "1", "image/png", "0".repeat(64), "Levente Kiss", "2026-12-02T10:00:00Z"];
    const seed: Seed = {
      attachments: [
        ["a-9K2M4P", "a.model", "repo:models/a.model@3f2c1d0", "", "application/x", "", "Levente Kiss", "2026-12-02T09:00:00Z"],
      ],
    };
    const world = await World.create({ "T-1": seed });
    const bad = [row(ID, "x", `attachments/${ID}-*`), row("a-8AAAAA", "x", "attachments/../../.bashrc"), row("a-8BBBBB", "a,b.png", "attachments/a-8BBBBB-a,b.png")];
    world.write("tickets/T-1/attachments.md", `${world.read("tickets/T-1/attachments.md")}${bad.map((r) => `| ${r.join(" | ")} |\n`).join("")}`);
    const seams = world.seams();
    const tickets = await world.open({}, seams);
    for (const [id] of bad) expect((await fails(tickets.fetch("T-1", id), "validation-failed")).message).toContain(id);
    await fails(tickets.fetch("T-1", "a-9K2M4P"), "usage");
    await fails(tickets.fetch("T-1", "a-ZZZZZZ"), "not-found");
    expect(commandLines(seams).filter((c) => c.startsWith("lfs"))).toEqual([]);
    const error = await fails(tickets.validate(), "validation-failed");
    for (const [id] of bad) expect(error.details.diagnostics?.some((d) => d.message.includes(id))).toBe(true);
  });
});

describe.skipIf(!lfs.run)("fetch (needs git-lfs)", () => {
  /** A clone that holds pointers only, of a repository with two pushed attachments. */
  async function clone(store: "file" | "server" = "file") {
    const { world, file } = await withFile();
    const server = store === "server" ? await LfsServer.start() : undefined;
    if (server) {
      servers.push(server);
      world.git("config", "-f", ".lfsconfig", "lfs.url", server.url);
    }
    writeFileSync(join(world.base, "two.png"), "two");
    const tickets = await world.open();
    const [one, two] = [await tickets.attach("T-1", file), await tickets.attach("T-1", join(world.base, "two.png"))];
    world.commit("attachments");
    await world.gitAsync("push", "-q", "origin", "develop");
    const copy = new World();
    rmSync(copy.root, { recursive: true, force: true });
    mkdirSync(copy.root);
    const run = (...args: string[]) => copy.git(...args);
    run("init", "-q", "-b", "develop");
    enableLfs(copy);
    run("remote", "add", "origin", `file://${join(world.base, "origin.git")}`);
    run("fetch", "-q", "origin");
    run("reset", "-q", "--hard", "origin/develop");
    const seams = copy.seams();
    const cloned = await openTicketsWith({ root: copy.root, identity: { login: "levente" } }, {}, seams);
    return { copy, cloned, seams, server, one: one.attachment, two: two.attachment, origin: world };
  }

  it("brings one file in place and leaves the other a pointer (E37, E58)", async () => {
    const { copy, cloned, one, two } = await clone();
    const path = `tickets/T-1/${one.location}`;
    const other = copy.read(`tickets/T-1/${two.location}`);
    expect(copy.read(path)).toMatch(/^version https:\/\/git-lfs\.github\.com\/spec\/v1/);
    expect((await cloned.validate()).diagnostics).toEqual([]);
    const home = snapshot(copy.home);
    expect(await cloned.fetch("T-1", one.id)).toEqual({ key: "T-1", id: one.id, path, sha256: one.sha256, size: SHOT.length, warnings: [] });
    expect(readFileSync(copy.path(path)).equals(SHOT)).toBe(true);
    expect(copy.read(`tickets/T-1/${two.location}`)).toBe(other);
    expect(copy.git("diff", "--cached", "--name-only")).toBe("");
    expect(snapshot(copy.home)).toEqual(home);
    // Again: the file is there, nothing to pull.
    expect((await cloned.fetch("T-1", one.id)).sha256).toBe(one.sha256);
  });

  it("uses a separate server without passing credentials (E39 a)", async () => {
    const { cloned, one, server, seams } = await clone("server");
    await cloned.fetch("T-1", one.id);
    expect(server?.downloads).toEqual([one.sha256]);
    const pull = commandLines(seams).filter((c) => c.startsWith("lfs pull"));
    expect(pull).toEqual([`lfs pull --include tickets/T-1/${one.location} --exclude `]);
    expect(commandLines(seams).join("\n")).not.toMatch(/credential|extraHeader|:\/\/[^/]*@/);
  });

  it("validates pointers without the server (E39 b)", async () => {
    const { copy, cloned, seams } = await clone();
    copy.git("config", "-f", ".lfsconfig", "lfs.url", "http://127.0.0.1:1/r.git/info/lfs");
    expect((await cloned.validate()).diagnostics).toEqual([]);
    expect(commandLines(seams).filter((c) => c.startsWith("lfs"))).toEqual([]);
  });

  it("restores the pointer when the row disagrees (X9)", async () => {
    const { copy, cloned, one } = await clone();
    const path = `tickets/T-1/${one.location}`;
    const pointer = copy.read(path);
    copy.replace("tickets/T-1/attachments.md", one.sha256, "0".repeat(64));
    const { message } = await fails(cloned.fetch("T-1", one.id), "validation-failed");
    for (const part of [path, one.sha256, "0".repeat(64)]) expect(message).toContain(part);
    expect(copy.read(path)).toBe(pointer);
  });

  it("leaves a pointer too when the file was missing altogether", async () => {
    const { copy, cloned, one } = await clone();
    const path = `tickets/T-1/${one.location}`;
    const pointer = copy.read(path);
    rmSync(copy.path(path));
    copy.replace("tickets/T-1/attachments.md", one.sha256, "0".repeat(64));
    await fails(cloned.fetch("T-1", one.id), "validation-failed");
    expect(copy.read(path)).toBe(pointer);
  });

  it("reports a server that is away or refuses (X10)", async () => {
    const refusing = await LfsServer.start(401);
    servers.push(refusing);
    const { copy, cloned, one } = await clone();
    const path = `tickets/T-1/${one.location}`;
    const pointer = copy.read(path);
    for (const url of ["http://127.0.0.1:1/r.git/info/lfs", refusing.url]) {
      copy.git("config", "-f", ".lfsconfig", "lfs.url", url);
      await fails(cloned.fetch("T-1", one.id), "external-tool");
      expect(copy.read(path)).toBe(pointer);
      expect(copy.git("diff", "--cached", "--name-only")).toBe("");
    }
  });

  it("is not limited in time, and stops when cancelled (X14 c)", async () => {
    const { copy, one } = await clone();
    const shim = installGitShim(copy, { when: 'args[0] === "lfs" && args[1] === "pull"', sleepMs: 1000 });
    const open = () => openTicketsWith({ root: copy.root, lockedGitTimeoutMs: 300 }, {}, copy.seams());
    expect((await (await open()).fetch("T-1", one.id)).sha256).toBe(one.sha256);
    expect(shim()).toBeDefined();
    rmSync(join(copy.base, "shim.json"));
    copy.git("checkout", "--", `tickets/T-1/${one.location}`);
    copy.write(`tickets/T-1/${one.location}`, `${copy.git("cat-file", "-p", `HEAD:tickets/T-1/${one.location}`)}\n`);
    const controller = new AbortController();
    const fetching = (await open()).fetch("T-1", one.id, { signal: controller.signal });
    while (!shim()) await new Promise((resolve) => setTimeout(resolve, 10));
    controller.abort();
    await fails(fetching, "cancelled");
  });
});

