/**
 * Completeness check of the bundled agent CLI tools, over fake executables that
 * hold only a header. Commands (the tools, otool, codesign) are stubbed.
 *
 * See change: bundle-agent-cli-tools (test-plan E6-E10, E13, E14, X6).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parse as parseYaml } from "yaml";
// @ts-expect-error — plain .mjs module, no type declarations by design.
import { macosMinimumProblem, main, readExecutableTarget } from "../../scripts/assert-cli-tools.mjs";
// @ts-expect-error — plain .mjs module, no type declarations by design.
import { assertToolsTarget, executablePaths, licensePaths, pinnedManifest, readPins } from "../../scripts/lib/cli-tools.mjs";

interface Tool {
  name: string;
  version: string;
  repository: string;
  executables: string[];
}
const pins: Record<string, Tool> = readPins();

/** The first bytes of an executable for `target`. */
function header(target: string): Buffer {
  const [platform, arch] = target.split("-");
  const arm = arch === "arm64";
  const buf = Buffer.alloc(128);
  if (platform === "darwin") {
    buf.writeUInt32LE(0xfeedfacf, 0);
    buf.writeUInt32LE(arm ? 0x0100000c : 0x01000007, 4);
  } else if (platform === "linux") {
    buf.write("\x7fELF", 0, "latin1");
    buf.writeUInt16LE(arm ? 0xb7 : 0x3e, 18);
  } else {
    buf.write("MZ", 0, "latin1");
    buf.writeUInt32LE(64, 0x3c);
    buf.write("PE\0\0", 64, "latin1");
    buf.writeUInt16LE(arm ? 0xaa64 : 0x8664, 68);
  }
  return buf;
}

let dir: string;
let output: string;

/** A complete tools folder for `target`. */
function toolsFolder(target: string): void {
  const [platform, arch] = target.split("-");
  const write = (rel: string, data: Buffer | string) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), data);
  };
  for (const [id, tool] of Object.entries(pins)) {
    for (const rel of executablePaths(tool, platform)) write(rel, header(target));
    for (const rel of licensePaths(id, tool)) write(rel, "licence");
  }
  write("manifest.json", JSON.stringify({ ...pinnedManifest(pins, platform, arch), files: {} }));
}

const versionOf = (name: string) => Object.values(pins).find((t) => t.executables.includes(name))?.version;

type Run = (command: string, args: string[]) => { ok: boolean; out: string };
/** Tools report their pinned version, otool a 13.0 minimum, codesign one team for all. */
const goodRun: Run = (command, args) => {
  if (command === "otool") return { ok: true, out: "Load command 1\n      cmd LC_BUILD_VERSION\n    minos 13.0\n" };
  if (command === "codesign") return { ok: true, out: args.includes("-dv") ? "TeamIdentifier=AAAA\n" : "" };
  return { ok: true, out: `tool ${versionOf(path.basename(command).replace(/\.exe$/, ""))} (build)` };
};

function check(target: string, { run = goodRun, runnable = true, app, mustRun }: { run?: Run; runnable?: boolean; app?: string; mustRun?: boolean } = {}) {
  const [platform, arch] = target.split("-");
  output = "";
  return main([dir, "--platform", platform, "--arch", arch, ...(app ? ["--app", app] : []), ...(mustRun ? ["--must-run"] : [])], {
    deps: { run, canExecute: () => runnable },
  });
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "assert-cli-tools-"));
  for (const method of ["log", "error"] as const) {
    vi.spyOn(console, method).mockImplementation((m) => {
      output += `${m}\n`;
    });
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("executable header (E6)", () => {
  const all = ["darwin-arm64", "darwin-x64", "linux-arm64", "linux-x64", "win32-arm64", "win32-x64"];

  it("reads platform and architecture", () => {
    expect(all.map((t) => readExecutableTarget(header(t)))).toEqual(all);
    expect(readExecutableTarget(Buffer.from("#!/bin/sh\n"))).toBe("unknown");
  });

  it.each(all)("rg built for %s in a win32-arm64 bundle", (built) => {
    toolsFolder("win32-arm64");
    fs.writeFileSync(path.join(dir, "bin", "rg.exe"), header(built));
    const code = check("win32-arm64", { runnable: false });
    if (built === "win32-arm64") expect(code, output).toBe(0);
    else {
      expect(code).toBe(1);
      expect(output).toContain(`rg: built for ${built}`);
    }
  });
});

describe("macOS minimum (E7)", () => {
  it.each([
    ["10.12", true],
    ["13.0", true],
    ["13.0.1", false],
    ["13.1", false],
    ["14.0", false],
    ["n/a", false],
  ])("%s with the app at 13.0 → ok=%s", (value, ok) => {
    const problem = macosMinimumProblem("jq", [value], "13.0");
    if (ok) expect(problem).toBeNull();
    else expect(problem).toMatch(/^jq: .*13\.0/);
  });

  it("fails when no value can be read, and when any slice is above", () => {
    expect(macosMinimumProblem("jq", [], "13.0")).toMatch(/^jq: cannot read/);
    expect(macosMinimumProblem("jq", ["11.0", "14.0"], "13.0")).toContain("14.0");
  });

  it("is part of the check", () => {
    toolsFolder("darwin-arm64");
    const run: Run = (c, a) => (c === "otool" && a[1].endsWith("jq") ? { ok: true, out: "" } : goodRun(c, a));
    expect(check("darwin-arm64")).toBe(0);
    expect(check("darwin-arm64", { run })).toBe(1);
    expect(output).toContain("jq: cannot read its minimum macOS version");
  });
});

it("lists every missing path (E8)", () => {
  toolsFolder("linux-x64");
  fs.rmSync(path.join(dir, "bin", "uvx"));
  fs.rmSync(path.join(dir, "licenses", "fd", "LICENSE-MIT"));
  expect(check("linux-x64")).toBe(1);
  expect(output).toContain("bin/uvx");
  expect(output).toContain("licenses/fd/LICENSE-MIT");
});

it("fails when the whole folder is absent", () => {
  dir = path.join(dir, "gone");
  expect(check("linux-x64")).toBe(1);
  expect(output).toContain("bin/rg");
});

it("refuses to package tools of another target", () => {
  toolsFolder("darwin-x64");
  expect(() => assertToolsTarget("darwin", "x64", dir)).not.toThrow();
  expect(() => assertToolsTarget("darwin", "arm64", dir)).toThrow(/holds darwin-x64 tools, packaging darwin-arm64/);
  expect(() => assertToolsTarget("darwin", "arm64", path.join(dir, "gone"))).not.toThrow();
});

it("rejects a file that belongs to no tool", () => {
  toolsFolder("linux-x64");
  fs.writeFileSync(path.join(dir, "bin", "rg.exe"), header("win32-x64"));
  expect(check("linux-x64")).toBe(1);
  expect(output).toContain("unexpected file: bin/rg.exe");
});

describe("reported version (E9)", () => {
  beforeEach(() => toolsFolder("linux-x64"));

  it("passes on the pinned version", () => {
    expect(check("linux-x64"), output).toBe(0);
    expect(output).not.toContain("skipped");
  });

  it("fails on another version and names the tool", () => {
    const run: Run = (c, a) => (path.basename(c) === "fd" ? { ok: true, out: "fd 9.9.9" } : goodRun(c, a));
    expect(check("linux-x64", { run })).toBe(1);
    expect(output).toMatch(/fd: reports 9\.9\.9/);
  });

  it("is skipped for a target that cannot run here, but missing files still fail", () => {
    expect(check("linux-x64", { runnable: false })).toBe(0);
    expect(output.match(/skipped/g)).toHaveLength(5);
    expect(check("linux-x64", { runnable: false, mustRun: true })).toBe(1);
    fs.rmSync(path.join(dir, "bin", "jq"));
    expect(check("linux-x64", { runnable: false })).toBe(1);
    expect(output).toContain("bin/jq");
  });
});

it("needs a non-empty licence and lists version and repository (E10)", () => {
  toolsFolder("linux-x64");
  expect(check("linux-x64")).toBe(0);
  for (const tool of Object.values(pins)) {
    expect(output).toMatch(new RegExp(`${tool.name} ${tool.version} .*${tool.repository}`));
  }
  fs.writeFileSync(path.join(dir, "licenses", "jq", "COPYING"), "");
  expect(check("linux-x64")).toBe(1);
  expect(output).toContain("licenses/jq/COPYING");
});

describe("signature with --app (X6)", () => {
  beforeEach(() => toolsFolder("darwin-arm64"));
  const signed =
    (team: string): Run =>
    (c, a) =>
      c === "codesign" && a.includes("-dv") && path.basename(a[2]) === "uv" ? { ok: true, out: `TeamIdentifier=${team}\n` } : goodRun(c, a);

  it("passes when every tool has the app's team", () => {
    expect(check("darwin-arm64", { app: "/x/PI.app", run: signed("AAAA") }), output).toBe(0);
  });

  it("fails and names the tool signed by another team", () => {
    expect(check("darwin-arm64", { app: "/x/PI.app", run: signed("BBBB") })).toBe(1);
    expect(output).toContain("uv: signed by team BBBB");
    expect(output).not.toContain("uvx: signed");
  });

  it("fails when a signature does not verify or the app has no team", () => {
    const broken: Run = (c, a) => (c === "codesign" && a.includes("--verify") ? { ok: false, out: "invalid signature" } : goodRun(c, a));
    expect(check("darwin-arm64", { app: "/x/PI.app", run: broken })).toBe(1);
    expect(output).toContain("rg: signature does not verify: invalid signature");
    const adHoc: Run = (c, a) => (c === "codesign" ? { ok: true, out: "TeamIdentifier=not set\n" } : goodRun(c, a));
    expect(check("darwin-arm64", { app: "/x/PI.app", run: adHoc })).toBe(1);
  });
});

describe("_electron-build.yml (E13, E14)", () => {
  const file = path.resolve(import.meta.dirname, "../../../../.github/workflows/_electron-build.yml");
  const { jobs } = parseYaml(fs.readFileSync(file, "utf8"));

  it("checks the packaged app on every leg unless the bundle is source-only", () => {
    const steps = jobs.build.steps.filter((s: { run?: string }) => s.run?.includes("assert-cli-tools.mjs"));
    expect(steps.map((s: { if: string }) => s.if)).toEqual([
      "matrix.platform == 'darwin'",
      "${{ inputs.source_only_bundle == false && matrix.platform != 'darwin' }}",
    ]);
    expect(steps[0].run).toContain('if [ "${{ inputs.source_only_bundle }}" = "true" ]; then');
    for (const s of steps) expect(s.run).toMatch(/out\/PI-Dashboard-/);
  });

  it("runs the Windows arm64 tools on arm64 hardware, only for that leg", () => {
    const job = jobs["cli-tools-win32-arm64"];
    expect(job["runs-on"]).toBe("windows-11-arm");
    expect(job.if).toBe("${{ needs.resolve.outputs.win32_arm64 == 'true' && inputs.source_only_bundle == false }}");
    expect(job.steps.at(-1).run).toMatch(/--platform win32 --arch arm64 --must-run$/);
  });
});
