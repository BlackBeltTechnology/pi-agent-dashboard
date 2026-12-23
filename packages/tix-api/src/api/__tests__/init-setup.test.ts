import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { fails, snapshot, World } from "../../../test-support/world.js";
import { getSchema } from "../../format/index.js";
import { initTicketsWith } from "../init.js";
import type { InitOptions } from "../types.js";

const packaged = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const KINDS = ["attachments", "binding", "comments", "config", "event", "guide", "relations", "ticket"];
const LFS_LINE = "tickets/*/attachments/** filter=lfs diff=lfs merge=lfs -text";
const EOL_LINE = "tickets/** text eol=lf";
const URL_U = "https://lfs.example.com/o/r.git/info/lfs";

/** A repository without tickets. */
function empty(files: Record<string, string> = {}) {
  const world = new World();
  mkdirSync(world.root);
  world.git("init", "-q", "-b", "develop");
  for (const [path, text] of Object.entries(files)) world.write(path, text);
  const init = (options: Partial<InitOptions> = {}) => initTicketsWith({ root: world.root, prefix: "T", ...options }, {}, world.seams());
  const lfs = (name: string) => world.tryGit("config", "-f", ".lfsconfig", "--get-all", `lfs.${name}`).status === 0 ? world.git("config", "-f", ".lfsconfig", "--get-all", `lfs.${name}`).split("\n") : [];
  return { world, init, lfs };
}

describe("initTickets (E55, E91, E102)", () => {
  it("scaffolds a tree that is valid and carries no version", async () => {
    const { world, init } = empty();
    const result = await init();
    expect(result).toMatchObject({ root: world.root, updated: [], skipped: [], warnings: [] });
    expect(result.created.toSorted()).toEqual([".gitattributes", ".gitignore", ".lfsconfig", "tickets/.frontmatter.yaml", ...KINDS.map((k) => `tickets/.schema/${k}.json`), "tickets/AGENTS.md", "tickets/config.yaml"].toSorted());
    const config = parse(world.read("tickets/config.yaml"));
    expect(config).toMatchObject({ prefix: "T", workflow: { states: ["backlog", "todo", "in-progress", "in-review", "done", "not-planned", "duplicate"], initial: "backlog", start: "in-progress", ready: "todo" } });
    for (const key of ["tix", "attachments", "key_roles"]) expect(config).not.toHaveProperty(key);
    expect(config.workflow).not.toHaveProperty("transitions");
    expect(readdirSync(world.path("tickets/.schema")).toSorted()).toEqual(KINDS.map((k) => `${k}.json`));
    for (const kind of KINDS) expect(world.read(`tickets/.schema/${kind}.json`)).toBe(packaged(`schemas/${kind}.json`));
    expect(world.read("tickets/AGENTS.md")).toBe(packaged("templates/tickets-guide.md"));
    expect(world.read("tickets/.frontmatter.yaml")).toBe(packaged("templates/frontmatter-binding.yaml"));
    expect((await (await world.open()).validate()).diagnostics).toEqual([]);
    const { version } = JSON.parse(packaged("package.json"));
    for (const path of result.created) expect(world.read(path)).not.toContain(version);
  });

  it("keeps what the repo changed since", async () => {
    const { world, init } = empty();
    await init();
    world.write("tickets/config.yaml", `${world.read("tickets/config.yaml")}# ours\n`);
    world.write("tickets/.schema/ticket.json", JSON.stringify(getSchema("ticket")));
    const before = snapshot(world.path("tickets"));
    const result = await init();
    expect(snapshot(world.path("tickets"))).toEqual(before);
    expect(result.created).toEqual([]);
    expect(result.skipped).toEqual(expect.arrayContaining(["tickets/config.yaml", "tickets/.schema/ticket.json"]));
    expect(Object.keys(result).toSorted()).toEqual(["created", "root", "skipped", "updated", "warnings"]);
  });

  it("refuses a submodule, a directory outside git and a bad prefix", async () => {
    const world = await World.create();
    const module = empty({ "a.txt": "x" });
    module.world.commit();
    world.git("-c", "protocol.file.allow=always", "submodule", "add", "-q", module.world.root, "sub");
    const before = snapshot(world.path("sub"));
    await fails(initTicketsWith({ root: join(world.root, "sub"), prefix: "T" }, {}, world.seams()), "usage");
    expect(snapshot(world.path("sub"))).toEqual(before);
    await fails(initTicketsWith({ root: world.base, prefix: "T" }, {}, world.seams()), "not-a-ticket-repo");
    for (const prefix of ["", "t", "T-1", "A B", "T\n"]) await fails(empty().init({ prefix }), "usage");
  });

  it("a prefix YAML reads as something else stays a name", async () => {
    const { world, init } = empty();
    await init({ prefix: "NULL" });
    expect((await (await world.open()).new("Task", "X")).key).toBe("NULL-1");
  });
});

describe("root files (E57)", () => {
  it("gain each line once", async () => {
    const { world, init, lfs } = empty({ ".gitattributes": "*.png binary\n", ".gitignore": "node_modules/" });
    await init();
    const result = await init();
    expect(result.updated).toEqual([]);
    expect(world.read(".gitignore")).toBe("node_modules/\ntickets/.lock\ntickets/**/.*.tix-tmp\ntickets/**/.DS_Store\ntickets/**/Thumbs.db\n");
    expect(world.read(".gitattributes")).toBe(`*.png binary\n${EOL_LINE}\ntickets/*/events.jsonl merge=union\n${LFS_LINE}\n`);
    expect(lfs("fetchexclude")).toEqual(["tickets/**"]);
    const attribute = (name: string, path: string) => world.git("check-attr", name, "--", path).split(": ").at(-1);
    expect(attribute("merge", "tickets/T-1/events.jsonl")).toBe("union");
    expect(attribute("merge", "tickets/T-1/attachments/x")).toBe("lfs");
    expect(attribute("text", "tickets/T-1/attachments/x")).toBe("unset");
    expect(attribute("eol", "tickets/T-1/ticket.md")).toBe("lf");
  });

  it("put the eol line before an LFS line that is there already", async () => {
    const { world, init } = empty({ ".gitattributes": `${LFS_LINE}\n` });
    await init();
    const lines = world.read(".gitattributes").trim().split("\n");
    expect(lines[lines.indexOf(LFS_LINE) - 1]).toBe(EOL_LINE);
    expect(lines).toHaveLength(3);
  });

  it("are put in order when both lines stand the wrong way round", async () => {
    const { world, init } = empty({ ".gitattributes": `a.txt text\n${LFS_LINE}\n${EOL_LINE}\nb.txt text\n` });
    await init();
    expect(world.read(".gitattributes")).toBe(`a.txt text\ntickets/*/events.jsonl merge=union\n${EOL_LINE}\n${LFS_LINE}\nb.txt text\n`);
    expect(world.git("check-attr", "text", "--", "tickets/T-1/attachments/x")).toMatch(/unset$/);
  });

  it("need no git-lfs", async () => {
    const { pathWithoutLfs } = await import("../../../test-support/lfs.js");
    const { world, init, lfs } = empty();
    world.searchPath = pathWithoutLfs(world);
    await init();
    expect([world.read(".gitattributes").includes(LFS_LINE), lfs("fetchexclude")]).toEqual([true, ["tickets/**"]]);
  });
});

describe("the LFS server (E59, E60, E61)", () => {
  it("is written beside what is there", async () => {
    const fresh = empty();
    await fresh.init({ lfsUrl: URL_U });
    expect([fresh.lfs("url"), fresh.lfs("fetchexclude")]).toEqual([[URL_U], ["tickets/**"]]);
    const plain = empty();
    await plain.init();
    expect(plain.world.read(".lfsconfig")).toBe("[lfs]\n\tfetchexclude = tickets/**\n");
    const merged = empty({ ".lfsconfig": "[lfs]\n\tconcurrenttransfers = 8\n\tfetchinclude = big/**\n" });
    await merged.init({ lfsUrl: URL_U });
    expect(["concurrenttransfers", "fetchinclude", "url", "fetchexclude"].map(merged.lfs)).toEqual([["8"], ["big/**"], [URL_U], ["tickets/**"]]);
    const extended = empty({ ".lfsconfig": "[lfs]\n\tfetchexclude = big/**\n" });
    await extended.init();
    expect(extended.lfs("fetchexclude")).toEqual(["big/**,tickets/**"]);
  });

  it("a file git cannot read stops init before it writes", async () => {
    const { world, init } = empty({ ".lfsconfig": "[lfs\nurl" });
    await fails(init(), "external-tool");
    expect([world.exists("tickets"), world.exists(".gitignore"), world.exists(".gitattributes")]).toEqual([false, false, false]);
  });

  it("is kept, and never replaced by another one", async () => {
    const text = (url: string) => `[lfs]\n\turl = ${url}\n\tfetchexclude = tickets/**\n`;
    for (const [existing, options] of [["https://lfs.example.com/r.git/info/lfs", {}], [URL_U, { lfsUrl: URL_U }]] as const) {
      const { world, init } = empty({ ".lfsconfig": text(existing) });
      await init(options);
      expect(world.read(".lfsconfig")).toBe(text(existing));
    }
    const { world, init } = empty({ ".lfsconfig": text("https://a.example.com/r.git/info/lfs") });
    const error = await fails(init({ lfsUrl: "https://b.example.com/r.git/info/lfs" }), "conflict");
    expect(error.details.cause).toBe("lfs-url");
    expect(error.message).toMatch(/a\.example\.com.*b\.example\.com/);
    expect(world.exists("tickets")).toBe(false);
    expect(world.read(".lfsconfig")).toBe(text("https://a.example.com/r.git/info/lfs"));
  });

  it.each([
    "https://lfs.example.com/x#frag",
    "https://lfs.example.com/x\n[core]",
    "https://h/x y",
    "https://h/x;y",
    'https://h/x"y',
    "https://h/x\\y",
    "https://h/x\ty",
    "ftp://h/r",
    "lfs.example.com/r",
    "http://lfs.example.com/r.git/info/lfs",
    "http://127.0.0.2:8080/r.git/info/lfs",
    "http://127.1:8080/r.git/info/lfs",
    "http://localhost.example.com/r",
    "https://user:secret@h/x",
  ])("refuses %j", async (lfsUrl) => {
    const { world, init } = empty();
    expect((await fails(init({ lfsUrl }), "usage")).message).toContain(JSON.stringify(lfsUrl));
    expect([world.exists(".lfsconfig"), world.exists("tickets")]).toEqual([false, false]);
  });

  it.each(["http://127.0.0.1:8080/r.git/info/lfs", "http://localhost:8080/r.git/info/lfs", "http://[::1]:8080/r.git/info/lfs"])("accepts %s", async (lfsUrl) => {
    const { init, lfs } = empty();
    await init({ lfsUrl });
    expect(lfs("url")).toEqual([lfsUrl]);
  });

  it("warns about other files that move with it", async () => {
    const { init } = empty({ ".gitattributes": "*.psd filter=lfs diff=lfs merge=lfs -text\n" });
    const [warning] = (await init({ lfsUrl: "https://lfs.example.com/r.git/info/lfs" })).warnings;
    expect(warning).toMatchObject({ code: "lfs-paths-outside", patterns: ["*.psd"] });
    expect(warning.message).toMatch(/\*\.psd.*https:\/\/lfs\.example\.com.*unfetchable/);
  });
});

