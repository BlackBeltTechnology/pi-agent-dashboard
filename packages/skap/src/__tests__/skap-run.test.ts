/** skap_run.ts against a fake skap CLI: the result line, the quality gates, lookup and working directory. */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { installLayouts, runSkillScript, writeFakeCommand } from "@blackbelt-technology/pi-dashboard-shared/test-support/run-skill-script.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runSkap } from "../../.pi/skills/skap/scripts/skap_run.js";

const PACKAGE_DIR = fileURLToPath(new URL("../..", import.meta.url));
const SCRIPT = ".pi/skills/skap/scripts/skap_run.ts";

let tmp: string;
beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skap-run-")));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const callFile = () => path.join(tmp, "call.json");

/** A skap stand-in that records its arguments and folder, then runs `body`. */
function fakeSkap(body: string): string {
  const record = `require("node:fs").writeFileSync(${JSON.stringify(callFile())}, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }));`;
  return writeFakeCommand(path.join(tmp, "fake"), "skap.cjs", `${record}\n${body}`);
}

const printing = (text: string, code = 0) => fakeSkap(`process.stdout.write(${JSON.stringify(text)}); process.exitCode = ${code};`);
const call = () => JSON.parse(fs.readFileSync(callFile(), "utf8")) as { args: string[]; cwd: string };

interface RunOptions {
  bin?: string;
  env?: NodeJS.ProcessEnv;
  script?: string;
}

function skapRun(args: string[], { bin, env = {}, script = path.join(PACKAGE_DIR, SCRIPT) }: RunOptions) {
  const { SKAP_BIN: _bin, SKAP_CLI_TIMEOUT: _timeout, ...inherited } = process.env;
  const run = runSkillScript(script, args, { cwd: tmp, env: { ...inherited, ...(bin ? { SKAP_BIN: bin } : {}), ...env } });
  const lines = run.stdout.split("\n").filter(Boolean);
  expect(lines, run.stderr).toHaveLength(1);
  expect(lines[0]).toMatch(/^SKAP_RESULT \{/);
  return { code: run.status, result: JSON.parse(lines[0].slice("SKAP_RESULT ".length)) };
}

const OK_OUTPUT = "status: ok\n1,234 tris\nwrote exports/a.glb\n";

describe("skap_run result line", () => {
  it("E6: reports status, triangles and paths", () => {
    const { code, result } = skapRun(["check", "a.asset.js"], { bin: printing(OK_OUTPUT) });
    expect(code).toBe(0);
    expect(result).toEqual({
      ok: true,
      status: "ok",
      cmd: ["check"],
      paths: ["exports/a.glb"],
      tris: 1234,
      lines: ["status: ok", "1,234 tris", "wrote exports/a.glb"],
      error: null,
    });
  });

  it("E10: keeps the last 12 lines of a 2 MB output with CR progress updates", () => {
    const bin = fakeSkap(
      `process.stdout.write("frame progress update\\r".repeat(100_000) + "THREE.WebGLRenderer: warning\\nlast\\n");`,
    );
    const { result } = skapRun(["render", "a.asset.js"], { bin });
    expect(result.ok).toBe(true);
    expect(result.lines).toHaveLength(12);
    expect(result.lines.at(-1)).toBe("last");
    expect(result.lines.join("\n")).not.toContain("THREE.");
  });

  it("X4: reports the end of a failing command's output", () => {
    const text = "0123456789".repeat(100);
    const { code, result } = skapRun(["check", "a.asset.js"], { bin: printing(text, 2) });
    expect(code).toBe(1);
    expect(result).toMatchObject({ ok: false, error: text.slice(-600) });
  });

  it("X5: a timeout ends the run although a grandchild keeps the output open", () => {
    const bin = fakeSkap(
      `const { pid } = require("node:child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 10000)"], { stdio: "inherit" });
       require("node:fs").writeFileSync(${JSON.stringify(path.join(tmp, "grandchild"))}, String(pid));`,
    );
    const { code, result } = skapRun(["check", "a.asset.js"], { bin, env: { SKAP_CLI_TIMEOUT: "1" } });
    // Throws when the grandchild is gone, so the script did not wait the 10 s for it.
    process.kill(Number(fs.readFileSync(path.join(tmp, "grandchild"), "utf8")), "SIGKILL");
    expect(code).toBe(1);
    expect(result).toMatchObject({ ok: false, error: "skap timed out after 1 s" });
  });

  it("X7: still runs skap when the asset does not exist", () => {
    const { result } = skapRun(["check", "missing.asset.js"], { bin: printing("no such asset", 1) });
    expect(call()).toEqual({ args: ["check", path.join(tmp, "missing.asset.js")], cwd: tmp });
    expect(result.error).toBe("no such asset");
  });
});

describe("skap_run quality gates", () => {
  it.each([
    ["1233", 1, "tris 1234 > max 1233"],
    ["1234", 0, null],
    ["1235", 0, null],
  ])("E7: --max-tris %s exits %i", (max, exit, error) => {
    const { code, result } = skapRun(["check", "a.asset.js", "--max-tris", max], { bin: printing(OK_OUTPUT) });
    expect(code).toBe(exit);
    expect(result.error).toBe(error);
    expect(call().args).toEqual(["check", path.join(tmp, "a.asset.js")]);
  });

  it.each([
    ["check", "status: broken", 1, "asset status broken"],
    ["export", "mesh is not watertight", 1, "export not watertight"],
    ["export", "3 open edges", 1, "export not watertight"],
    ["check", "3 open edges", 0, null],
  ])("E8: %s printing '%s' exits %i", (subcommand, output, exit, error) => {
    const { code, result } = skapRun([subcommand, "a.asset.js"], { bin: printing(output) });
    expect(code).toBe(exit);
    expect(result.error).toBe(error);
  });

  it.each([[["--max-tris"]], [["--max-tris", "abc"]]])("X6: rejects %j before starting skap", (flags) => {
    const { code, result } = skapRun(["check", "a.asset.js", ...flags], { bin: printing(OK_OUTPUT) });
    expect(code).toBe(1);
    expect(result.error).toContain("--max-tris");
    expect(fs.existsSync(callFile())).toBe(false);
  });
});

describe("skap_run lookup and working directory", () => {
  it("E9: runs in the real asset folder and passes the path as one argument", () => {
    const folder = path.join(tmp, "my dir");
    const asset = path.join(folder, "$(touch PWNED).asset.js");
    fs.mkdirSync(folder);
    fs.writeFileSync(asset, "");
    fs.symlinkSync(asset, path.join(tmp, "link.asset.js"));
    const bin = printing(OK_OUTPUT);
    for (const relative of ["my dir/$(touch PWNED).asset.js", "link.asset.js"]) {
      skapRun(["render", relative], { bin });
      expect(call()).toEqual({ args: ["render", asset], cwd: folder });
    }
    expect([...fs.readdirSync(tmp), ...fs.readdirSync(folder)]).not.toContain("PWNED");
  });

  it("X3: names the setup script when skap is not installed", () => {
    const home = path.join(tmp, "home");
    fs.mkdirSync(home);
    const { code, result } = skapRun(["check", "a.asset.js"], { env: { PATH: home, HOME: home, USERPROFILE: home } });
    expect(code).toBe(1);
    expect(result).toMatchObject({ ok: false, cmd: ["check"] });
    expect(result.error).toContain("setup_skap.sh");
  });

  it("an empty PATH entry stands for the current folder", () => {
    writeFakeCommand(tmp, "skap", 'process.stdout.write("status: ok");');
    const { code, result } = skapRun(["check", "a.asset.js"], { env: { PATH: `${path.join(tmp, "nowhere")}${path.delimiter}` } });
    expect(code).toBe(0);
    expect(result.status).toBe("ok");
  });

  it("reports a missing subcommand", async () => {
    const previous = process.env.SKAP_BIN;
    process.env.SKAP_BIN = printing(OK_OUTPUT);
    try {
      expect(await runSkap([])).toMatchObject({ ok: false, error: "no subcommand" });
    } finally {
      if (previous === undefined) delete process.env.SKAP_BIN;
      else process.env.SKAP_BIN = previous;
    }
  });

  it("X8: works from every install layout without Python", () => {
    const emptyBin = path.join(tmp, "bin");
    fs.mkdirSync(emptyBin);
    const bin = printing(OK_OUTPUT);
    for (const [layout, script] of installLayouts(tmp, PACKAGE_DIR, SCRIPT)) {
      const { code, result } = skapRun(["check", "a.asset.js"], { bin, script, env: { PATH: emptyBin } });
      expect(code, layout).toBe(0);
      expect(result.ok, layout).toBe(true);
    }
  });
});
