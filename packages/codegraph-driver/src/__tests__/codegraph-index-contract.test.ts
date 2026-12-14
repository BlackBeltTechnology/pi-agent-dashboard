/**
 * `index` re-reads codegraph.json and drops newly excluded files (test-plan X22; tasks 1.5, 1.20).
 *
 * - Fake-codegraph contract (always runs, POSIX): a fake CLI that mimics the two behaviours the wizard
 *   relies on — `init` refuses an initialised folder, `index` refuses an uninitialised one and both read
 *   `codegraph.json` — proves the driver rebuilds with `index` after a config save.
 * - Installed-CLI check (task 1.5; skipped only when `codegraph` does not resolve): the same contract against
 *   the real binary, plus "`index` fails while a long-lived MCP writer owns the index".
 *
 * See change: codegraph-project-config-wizard (tasks 1.5, 1.20).
 */
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createDriver, run, writeConfig } from "../index.js";
import { tmp } from "./fake-codegraph.js";
import { findRealCodegraph, REAL_SKIP_REASON } from "./real-codegraph.js";

const posix = process.platform !== "win32";
const real = await findRealCodegraph();

/** A fake CLI whose "index" is `.codegraph/files.json`, rebuilt from the tree minus `codegraph.json`'s exclude. */
const FAKE = `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
const cwd = process.cwd();
const dir = path.join(cwd, ".codegraph");
const idx = path.join(dir, "files.json");
fs.appendFileSync(path.join(__dirname, "calls.log"), args[0] + "\\n");
function build() {
  let exclude = [];
  try { exclude = JSON.parse(fs.readFileSync(path.join(cwd, "codegraph.json"), "utf8")).exclude || []; } catch {}
  const out = [];
  (function walk(rel) {
    for (const e of fs.readdirSync(path.join(cwd, rel), { withFileTypes: true })) {
      const r = rel ? rel + "/" + e.name : e.name;
      if (e.name === ".codegraph" || e.name === "codegraph.json" || e.name === ".git") continue;
      if (e.isDirectory()) { if (!exclude.includes(r + "/")) walk(r); } else out.push(r);
    }
  })("");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(idx, JSON.stringify(out.sort()));
}
if (args[0] === "version") { console.log("1.6.7"); }
else if (args[0] === "status") {
  const initialized = fs.existsSync(idx);
  console.log(JSON.stringify(initialized ? { initialized, version: "1.6.7", fileCount: JSON.parse(fs.readFileSync(idx, "utf8")).length, rebuildInProgress: false, index: { state: "complete" } } : { initialized }));
}
else if (args[0] === "init") {
  if (fs.existsSync(idx)) { console.error("Already initialized"); process.exit(1); }
  build();
}
else if (args[0] === "index") {
  if (!fs.existsSync(idx)) { console.error("not initialized"); process.exit(1); }
  build();
}
else { console.error("unknown " + args[0]); process.exit(2); }
`;

function write(root: string, rel: string, text = "export const x = 1;\n"): void {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), text);
}

describe.skipIf(!posix)("fake-codegraph contract: index after an exclude edit (X22, task 1.20)", () => {
  it("a config save followed by driver.init rebuilds with `index`; newly excluded files leave the index", async () => {
    const bin = tmp("cg-fake-idx-");
    const fake = path.join(bin, "codegraph");
    writeFileSync(fake, FAKE);
    chmodSync(fake, 0o755);
    const cwd = tmp("cg-idx-proj-");
    write(cwd, "src/a.ts");
    write(cwd, "keep/b.ts");
    write(cwd, "drop/c.ts");
    const driver = createDriver({ resolve: { env: { PATH: "" }, override: fake, npmPrefix: async () => undefined } });
    const filesJson = () => JSON.parse(readFileSync(path.join(cwd, ".codegraph", "files.json"), "utf8")) as string[];
    const calls = () => readFileSync(path.join(bin, "calls.log"), "utf8").trim().split("\n").filter((c) => c !== "version");

    expect((await driver.init(cwd)).kind).toBe("ok");
    expect(filesJson()).toEqual(["drop/c.ts", "keep/b.ts", "src/a.ts"]);

    expect((await writeConfig(cwd, { exclude: ["drop/"] })).ok).toBe(true);
    expect((await driver.init(cwd)).kind).toBe("ok");
    expect(filesJson()).toEqual(["keep/b.ts", "src/a.ts"]);
    expect(calls().filter((c) => c === "init" || c === "index")).toEqual(["init", "index"]);
  });
});

describe.skipIf(!real)(`installed CLI: index re-reads codegraph.json (task 1.5) — ${REAL_SKIP_REASON}`, () => {
  const bin = real as NonNullable<typeof real>;
  const cli = (cwd: string, args: string[], timeoutMs = 60_000) => run(bin, args, { cwd, timeoutMs });
  const indexed = async (cwd: string): Promise<string[]> => {
    const out = await cli(cwd, ["files", "--json", "--path", cwd]);
    if (out.kind !== "done") throw new Error(`files: ${out.kind}`);
    return (JSON.parse(out.stdout) as Array<{ path: string }>).map((f) => f.path).sort();
  };
  function gitProject(): string {
    const cwd = tmp("cg-real-idx-");
    write(cwd, "src/a.ts");
    write(cwd, "keep/b.ts");
    write(cwd, "drop/c.ts");
    execFileSync("git", ["init", "-q"], { cwd });
    return cwd;
  }

  it("`index` after an `exclude` edit drops the newly excluded files and keeps the rest", async () => {
    const cwd = gitProject();
    const init = await cli(cwd, ["init", cwd, "--yes"]);
    expect(init).toMatchObject({ kind: "done", exitCode: 0 });
    expect(await indexed(cwd)).toEqual(["drop/c.ts", "keep/b.ts", "src/a.ts"]);

    expect((await writeConfig(cwd, { exclude: ["drop/"] })).ok).toBe(true);
    expect(await cli(cwd, ["index", cwd])).toMatchObject({ kind: "done", exitCode: 0 });
    expect(await indexed(cwd)).toEqual(["keep/b.ts", "src/a.ts"]);
  }, 120_000);

  it("a bare `index` exits non-zero on an uninitialised folder (why driver.init picks init --yes there)", async () => {
    const cwd = gitProject();
    const out = await cli(cwd, ["index", cwd]);
    expect(out.kind).toBe("done");
    if (out.kind === "done") expect(out.exitCode).not.toBe(0);
  }, 60_000);

  it("`index` fails while a long-lived MCP writer owns the index", async () => {
    const cwd = gitProject();
    expect(await cli(cwd, ["init", cwd, "--yes"])).toMatchObject({ kind: "done", exitCode: 0 });
    // `serve --mcp` with NO_DAEMON serves in-process and holds writer.pid (mode "direct") until stdin closes.
    const server = spawn(bin.command, [...bin.prefixArgs, "serve", "--mcp", "--path", cwd], {
      cwd,
      env: { ...process.env, CODEGRAPH_NO_DAEMON: "1", CODEGRAPH_TELEMETRY: "0" },
      stdio: ["pipe", "ignore", "ignore"],
    });
    try {
      const writerPid = path.join(cwd, ".codegraph", "writer.pid");
      const deadline = Date.now() + 20_000;
      while (!existsSync(writerPid) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
      expect(existsSync(writerPid), "the MCP server wrote writer.pid").toBe(true);
      const out = await cli(cwd, ["index", cwd]);
      expect(out.kind).toBe("done");
      if (out.kind === "done") {
        expect(out.exitCode).not.toBe(0);
        expect(`${out.stdout}${out.stderr}`).toMatch(/writer lock held/i);
      }
    } finally {
      server.stdin?.end();
      server.kill("SIGTERM");
    }
  }, 120_000);
});
