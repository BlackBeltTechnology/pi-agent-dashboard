// add-ticket-common-format: what a consumer of @blackbelt-technology/tix-api gets from npm. The tarball is packed
// for real and installed into a scratch project with its dependencies, then used with plain `node`: no TypeScript
// loader, no kb package, no pi extension. The package is published by hand, so CI is the only place this is checked.
//
// ci-level, behind RUN_CI_SCENARIOS=1: it packs, and installs from the registry.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const CI_SCENARIOS = process.env.RUN_CI_SCENARIOS === "1";
const ROOT = join(import.meta.dirname, "..", "..");
const PKG = join(ROOT, "packages", "tix-api");
const NAME = "@blackbelt-technology/tix-api";
const KINDS = ["event", "guide", "ticket", "relations", "comments", "attachments", "config", "binding"];

describe.skipIf(!CI_SCENARIOS)("tix-api package", () => {
  let scratch = "";
  let installed = "";
  /** Paths in the tarball. */
  let files = [];
  const env = { ...process.env, NODE_OPTIONS: "" };
  const node = (code) => execFileSync("node", ["--input-type=module", "-e", code], { cwd: scratch, env, encoding: "utf8" });
  const read = (path) => readFileSync(join(installed, path), "utf8");

  beforeAll(() => {
    scratch = mkdtempSync(join(tmpdir(), "tix-api-pack-"));
    const out = execFileSync("npm", ["pack", "--json", "--pack-destination", scratch], { cwd: PKG, encoding: "utf8" });
    // `prepack` prints before the JSON.
    const [pack] = JSON.parse(out.slice(out.indexOf("[\n")));
    files = pack.files.map((f) => f.path);
    writeFileSync(join(scratch, "package.json"), JSON.stringify({ name: "scratch", private: true }));
    execFileSync("npm", ["install", "--no-audit", "--no-fund", join(scratch, pack.filename)], { cwd: scratch, env, encoding: "utf8" });
    installed = join(scratch, "node_modules", NAME);
  }, 300_000);
  afterAll(() => rmSync(scratch, { recursive: true, force: true }));

  it("resolves every schema by its unversioned path (E1)", () => {
    const code = `
      import { createRequire } from "node:module";
      const require = createRequire(import.meta.url);
      const { readFileSync } = await import("node:fs");
      const ids = ${JSON.stringify([...KINDS, "meta", "rules"])}.map((k) => JSON.parse(readFileSync(require.resolve("${NAME}/schemas/" + k + ".json"), "utf8")).$id);
      let code;
      try { require.resolve("${NAME}/schemas/ticket@1.json"); } catch (e) { code = e.code; }
      console.log(JSON.stringify({ ids, code }));`;
    const { ids, code: missing } = JSON.parse(node(code));
    expect(ids).toEqual([...KINDS, "meta", "rules"].map((k) => `urn:ticket-common:${k}`));
    expect(missing).toBe("MODULE_NOT_FOUND");
  });

  it("loads with plain node and checks a tree (E2)", () => {
    for (const loader of ["tsx", "ts-node", "jiti"]) expect(existsSync(join(scratch, "node_modules", loader))).toBe(false);
    const out = node(`
      const m = await import("${NAME}");
      console.log(JSON.stringify([Object.keys(m).length, import.meta.resolve("${NAME}"), m.checkTree({ read() {}, type() {} }, [])]));`);
    const [count, main, found] = JSON.parse(out);
    expect(count).toBeGreaterThanOrEqual(18);
    expect(main).toMatch(/dist\/format\/index\.js$/);
    expect(found).toEqual([]);
  });

  // add-ticket-api: the operations, with plain `node` and with the Node binary the Electron app bundles, where it was
  // fetched (`packages/electron/resources/node`).
  it("lists, moves and searches a tree without a loader (A7)", () => {
    const script = `
      import { initTickets, openTickets, TicketError } from "${NAME}/api";
      import { execFileSync } from "node:child_process";
      import { mkdtempSync, rmSync } from "node:fs";
      import { tmpdir } from "node:os";
      import { join } from "node:path";
      const root = mkdtempSync(join(tmpdir(), "tix-api-use-"));
      try {
        execFileSync("git", ["init", "-q", root]);
        await initTickets({ root, prefix: "T" });
        const tickets = await openTickets({ root, identity: { login: "ada" } });
        const { key } = await tickets.new("Task", "Fix the login");
        await tickets.move(key, "in-review");
        const { tickets: listed } = await tickets.list({ status: "in-review" });
        const { hits } = await tickets.search("logins");
        const code = await tickets.show("T-9").catch((e) => e instanceof TicketError && e.code);
        console.log(JSON.stringify([listed.map((t) => t.key), hits.map((h) => h.key), code]));
      } finally { rmSync(root, { recursive: true, force: true }); }`;
    const bundled = join(ROOT, "packages", "electron", "resources", "node", "bin", "node");
    for (const binary of ["node", ...(existsSync(bundled) ? [bundled] : [])]) {
      const out = execFileSync(binary, ["--input-type=module", "-e", script], { cwd: scratch, env, encoding: "utf8" });
      expect(JSON.parse(out)).toEqual([["T-1"], ["T-1"], "unknown-key"]);
    }
  });

  it("ships every schema, template and skill file, and no source, test or AGENTS.md (E3)", () => {
    const tracked = execFileSync("git", ["ls-files", "schemas", "templates", ".pi/skills"], { cwd: PKG, encoding: "utf8" })
      .split("\n")
      .filter((p) => p && !p.endsWith("AGENTS.md"));
    expect(tracked).toEqual(expect.arrayContaining(["templates/config.yaml", "templates/frontmatter-binding.yaml", "templates/tickets-guide.md", "templates/gitattributes", "templates/lfsconfig", ".pi/skills/ticket-cycle/SKILL.md"]));
    expect(files).toEqual(expect.arrayContaining([...tracked, "dist/format/index.js", "dist/format/index.d.ts", "dist/api/index.js", "dist/api/index.d.ts"]));
    expect(files.filter((f) => /AGENTS\.md$|__tests__|^src\/|test-support/.test(f))).toEqual([]);
  });

  it("is a library: no kb, no extension, three dependencies (E4)", () => {
    const manifest = JSON.parse(read("package.json"));
    expect(Object.keys(manifest.dependencies).sort()).toEqual(["ajv", "ajv-formats", "yaml"]);
    expect(manifest.dependencies.yaml).toMatch(/^\d+\.\d+\.\d+$/);
    expect(manifest.peerDependencies).toBeUndefined();
    expect(manifest.pi.extensions).toBeUndefined();
    const list = execFileSync("npm", ["ls", "--omit=dev", "--all", "--parseable"], { cwd: scratch, env, encoding: "utf8" });
    expect(list).not.toMatch(/pi-dashboard-kb|pi-coding-agent/);
  });

  it("ships the LFS lines and no server url (E257)", () => {
    expect(read("templates/gitattributes").split("\n")).toContain("tickets/*/attachments/** filter=lfs diff=lfs merge=lfs -text");
    const get = (key) => execFileSync("git", ["config", "-f", join(installed, "templates", "lfsconfig"), "--get", key], { encoding: "utf8", stdio: "pipe" }).trim();
    expect(get("lfs.fetchexclude")).toBe("tickets/**");
    expect(() => get("lfs.url")).toThrow();
  });

  it("states the LFS policy as a recommendation and warns about DOX (E259, E305)", () => {
    const guide = read("templates/tickets-guide.md");
    for (const part of ["tickets/*/attachments/**", "fetchexclude", "lfs.url", "recommend", "backup", "never overwritten", "quota"]) expect(guide).toContain(part);
    expect(guide).toMatch(/scan/i);
    expect(guide).not.toContain("SHALL");
    expect(guide.split("\n").some((l) => l.startsWith("|") && l.includes("ticket_handling") && l.includes("ticket_search"))).toBe(true);
    expect(guide).not.toMatch(/^\| *File *\| *Purpose *\|/m);
    for (const text of [guide, read(".pi/skills/ticket-cycle/SKILL.md")]) expect(text).toMatch(/DOX[\s\S]*--fix[\s\S]*tickets\//);
  });
});
