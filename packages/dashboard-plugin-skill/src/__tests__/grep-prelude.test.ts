/**
 * Mode `augment` grep-prelude test.
 *
 * Spins up a tmp dir with a fixture pi-extension source, runs grep-tui-surface.ts,
 * asserts the JSON output names every callsite category.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as url from "node:url";
import { runSkillScript } from "@blackbelt-technology/pi-dashboard-shared/test-support/run-skill-script.js";
import { beforeAll, describe, expect, it } from "vitest";
import { findCallsites } from "../scripts/grep-tui-surface.js";

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(__dirname, "..", "scripts", "grep-tui-surface.ts");

const SAMPLE_TS = `
import { Pi, Ctx } from "pi-coding-agent";

export async function run(ctx: Ctx, pi: Pi) {
  const choice = await ctx.ui.select({ title: "pick" });
  const detail = await ctx.ui.custom<{ name: string }>({ component: "X" });
  pi.registerTool({ name: "Doit", parameters: {}, handler: async () => ({}) });
  // Banned in dashboard:
  ctx.fork({ from: "head" });
}
`;

let workdir: string;
let output: { callsites: Array<{ file: string; line: number; callsite: string; category: string }> };

beforeAll(() => {
  if (!fs.existsSync(SCRIPT)) {
    throw new Error(`script missing: ${SCRIPT}`);
  }
  workdir = fs.mkdtempSync(path.join(os.tmpdir(), "grep-prelude-test-"));
  fs.mkdirSync(path.join(workdir, "src"), { recursive: true });
  fs.writeFileSync(path.join(workdir, "src", "foo.ts"), SAMPLE_TS);

  const result = runSkillScript(SCRIPT, [], { cwd: workdir });
  if (result.status !== 0) {
    throw new Error(`grep-tui-surface.ts exit ${result.status}: ${result.stderr}`);
  }
  output = JSON.parse(result.stdout);
});

describe("grep-tui-surface.ts", () => {
  it("emits the JSON envelope", () => {
    expect(output).toBeTruthy();
    expect(Array.isArray(output.callsites)).toBe(true);
  });

  it("captures tui-prompt callsite (ctx.ui.select)", () => {
    const hit = output.callsites.find((c) => c.category === "tui-prompt");
    expect(hit).toBeDefined();
    expect(hit!.callsite).toMatch(/ctx\.ui\.select/);
  });

  it("captures tui-custom callsite (ctx.ui.custom)", () => {
    const hit = output.callsites.find((c) => c.category === "tui-custom");
    expect(hit).toBeDefined();
    expect(hit!.callsite).toMatch(/ctx\.ui\.custom/);
  });

  it("captures tool-register callsite (pi.registerTool)", () => {
    const hit = output.callsites.find((c) => c.category === "tool-register");
    expect(hit).toBeDefined();
    expect(hit!.callsite).toMatch(/pi\.registerTool/);
  });

  it("captures banned callsite (ctx.fork)", () => {
    const hit = output.callsites.find((c) => c.category === "banned");
    expect(hit).toBeDefined();
    expect(hit!.callsite).toMatch(/ctx\.fork/);
  });

  it("is deterministic — second invocation produces identical JSON", () => {
    const second = runSkillScript(SCRIPT, [], { cwd: workdir });
    expect(second.status).toBe(0);
    expect(second.stdout).toBe(`${JSON.stringify(output)}\n`);
  });
});

describe("grep-tui-surface.ts — empty project", () => {
  it("emits an empty callsites array", () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), "grep-prelude-empty-"));
    fs.mkdirSync(path.join(empty, "src"));
    fs.writeFileSync(path.join(empty, "src", "noop.ts"), "export const x = 1;\n");
    const result = runSkillScript(SCRIPT, [], { cwd: empty });
    expect(result.status).toBe(0);
    const parsed = JSON.parse(result.stdout) as { callsites: unknown[] };
    expect(parsed.callsites).toEqual([]);
  });
});

describe("grep-tui-surface.ts — file reading", () => {
  const project = (files: Record<string, string>) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "grep-prelude-files-"));
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
    return dir;
  };

  it("E1: counts CR, CRLF and LF as line breaks and keeps them out of the callsite", () => {
    const dir = project({ "a.ts": "x\rctx.ui.select(a)\r\nctx.fork(1)" });
    const result = runSkillScript(SCRIPT, [], { cwd: dir });
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      callsites: [
        { file: "a.ts", line: 2, callsite: "ctx.ui.select(a)", category: "tui-prompt" },
        { file: "a.ts", line: 3, callsite: "ctx.fork(1)", category: "banned" },
      ],
    });
  });

  it("E2: reads a symlinked file and does not follow a symlinked folder", () => {
    const outside = project({ "real.ts": "ctx.ui.input(1)" });
    fs.mkdirSync(path.join(outside, "folder"));
    fs.writeFileSync(path.join(outside, "folder", "other.ts"), "ctx.ui.input(2)");
    const dir = project({});
    fs.symlinkSync(path.join(outside, "real.ts"), path.join(dir, "link.ts"));
    fs.symlinkSync(path.join(outside, "folder"), path.join(dir, "linked-folder"), "dir");
    const result = runSkillScript(SCRIPT, [], { cwd: dir });
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout).callsites).toEqual([
      { file: "link.ts", line: 1, callsite: "ctx.ui.input(1)", category: "tui-prompt" },
    ]);
    expect(findCallsites(dir)).toHaveLength(1);
  });

  it("does not take a longer identifier with a non-ASCII letter for a callsite", () => {
    const dir = project({ "a.ts": "registerExtensionUIé(1)\nregisterExtensionUI(1)" });
    expect(findCallsites(dir).map((c) => c.line)).toEqual([2]);
  });

  it("E3: writes non-ASCII characters as they are, identically on every run", () => {
    const dir = project({ "a.ts": 'ctx.ui.select("é—")\n' });
    const [first, second] = [1, 2].map(() => runSkillScript(SCRIPT, [], { cwd: dir }).stdout);
    expect(first).toContain("é—");
    expect(second).toBe(first);
  });
});
