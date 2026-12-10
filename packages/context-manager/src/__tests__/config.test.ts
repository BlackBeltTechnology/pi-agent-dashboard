// Flag resolution (test-plan #E1): env PI_CONTEXT_MANAGER × project file × global file,
// decision table, plus the once-per-process warnings.
// See change: context-manager-kernel (task 3.1).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { DEFAULT_PINNED, resetConfigWarnings, resolveEnabled, resolveSkills } from "../config.js";

type Env = "1" | "0" | "yes" | undefined;
type File = "true" | "false" | "malformed" | "absent";

let home: string;
let project: string;
let prevHome: string | undefined;
let prevEnv: string | undefined;
let warn: MockInstance<typeof console.warn>;

const write = (dir: string, file: File): void => {
  if (file === "absent") return;
  mkdirSync(join(dir, ".pi", "dashboard"), { recursive: true });
  const body = file === "malformed" ? "{ not json" : JSON.stringify({ enabled: file === "true" });
  writeFileSync(join(dir, ".pi", "dashboard", "context_manager.json"), body);
};

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "cm-config-home-"));
  project = mkdtempSync(join(tmpdir(), "cm-config-proj-"));
  prevHome = process.env.HOME;
  prevEnv = process.env.PI_CONTEXT_MANAGER;
  process.env.HOME = home;
  delete process.env.PI_CONTEXT_MANAGER;
  resetConfigWarnings();
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
  if (prevHome === undefined) delete process.env.HOME;
  else process.env.HOME = prevHome;
  if (prevEnv === undefined) delete process.env.PI_CONTEXT_MANAGER;
  else process.env.PI_CONTEXT_MANAGER = prevEnv;
  rmSync(home, { recursive: true, force: true });
  rmSync(project, { recursive: true, force: true });
});

/** Independent oracle: the precedence table of the spec. */
const expected = (env: Env, proj: File, glob: File): boolean => {
  if (env === "1") return true;
  if (env === "0") return false;
  if (proj === "true") return true;
  if (proj === "false") return false;
  if (glob === "true") return true;
  return false; // global false / absent / malformed → default off
};

const envs: Env[] = ["1", "0", "yes", undefined];
const projects: File[] = ["true", "false", "malformed", "absent"];
const globals: File[] = ["true", "false", "malformed", "absent"];

describe("flag precedence (E1)", () => {
  const rows = envs.flatMap((e) => projects.flatMap((p) => globals.map((g) => [e, p, g] as const)));

  it.each(rows)("env=%s project=%s global=%s", (env, proj, glob) => {
    if (env !== undefined) process.env.PI_CONTEXT_MANAGER = env;
    write(project, proj);
    write(home, glob);

    expect(resolveEnabled(project)).toBe(expected(env, proj, glob));

    const expectedWarnings = (env === "yes" ? 1 : 0) + (proj === "malformed" ? 1 : 0) + (glob === "malformed" ? 1 : 0);
    expect(warn).toHaveBeenCalledTimes(expectedWarnings);
    for (const call of warn.mock.calls) expect(String(call[0])).toMatch(/^\[context-manager\]/);
  });

  it("warns once per ignored value and file per process, however often it resolves", () => {
    process.env.PI_CONTEXT_MANAGER = "yes";
    write(project, "malformed");
    for (let i = 0; i < 5; i++) resolveEnabled(project);

    expect(warn).toHaveBeenCalledTimes(2);
    const text = warn.mock.calls.map((c) => String(c[0])).join("\n");
    expect(text).toContain("yes");
    expect(text).toContain(join(project, ".pi", "dashboard", "context_manager.json"));
  });

  it("a malformed project layer counts as absent: the global layer decides", () => {
    write(project, "malformed");
    write(home, "true");
    expect(resolveEnabled(project)).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("a layer without a boolean `enabled` does not decide", () => {
    mkdirSync(join(project, ".pi", "dashboard"), { recursive: true });
    writeFileSync(join(project, ".pi", "dashboard", "context_manager.json"), JSON.stringify({ enabled: "yes" }));
    write(home, "true");
    expect(resolveEnabled(project)).toBe(true);
  });

  it("the default is off", () => {
    expect(resolveEnabled(project)).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });
});

// Skills settings resolution (test-plan #E1, #E2, #E5, #E6, #X4).
// See change: add-context-manager-skill-search (group 1).
describe("resolveSkills", () => {
  let prevSkillsEnv: string | undefined;
  beforeEach(() => {
    prevSkillsEnv = process.env.PI_CONTEXT_MANAGER_SKILLS;
    delete process.env.PI_CONTEXT_MANAGER_SKILLS;
  });
  afterEach(() => {
    if (prevSkillsEnv === undefined) delete process.env.PI_CONTEXT_MANAGER_SKILLS;
    else process.env.PI_CONTEXT_MANAGER_SKILLS = prevSkillsEnv;
  });
  const writeRaw = (dir: string, body: string): void => {
    mkdirSync(join(dir, ".pi", "dashboard"), { recursive: true });
    writeFileSync(join(dir, ".pi", "dashboard", "context_manager.json"), body);
  };
  const writeJson = (dir: string, value: unknown): void => writeRaw(dir, JSON.stringify(value));

  it("layers per key: project pinned over global enabled, hint default (E1)", () => {
    writeJson(home, { skills: { enabled: true, pinned: ["a"] } });
    writeJson(project, { skills: { pinned: ["b"] } });
    const r = resolveSkills(project);
    expect(r).toMatchObject({ enabled: true, pinned: ["b"], hint: true });
    expect(r.sources).toEqual({ enabled: "global", pinned: "project", hint: "default" });
  });

  it("defaults: off, DEFAULT_PINNED, hint on, all sources default", () => {
    const r = resolveSkills(project);
    expect(r).toMatchObject({ enabled: false, pinned: DEFAULT_PINNED, hint: true });
    expect(r.sources).toEqual({ enabled: "default", pinned: "default", hint: "default" });
    expect(DEFAULT_PINNED).toEqual(["plan-proposal", "ship-it", "ship-change", "doubt-driven-review", "scenario-design", "review-code", "systematic-debugging", "pi-dashboard", "browser"]);
  });

  it("env PI_CONTEXT_MANAGER_SKILLS beats files: 0 / 1 / false / unset (E2)", () => {
    writeJson(home, { skills: { enabled: true } });
    const run = (v: string | undefined) => {
      if (v === undefined) delete process.env.PI_CONTEXT_MANAGER_SKILLS;
      else process.env.PI_CONTEXT_MANAGER_SKILLS = v;
      return resolveSkills(project);
    };
    const results = [run("0"), run("1"), run("false"), run(undefined)];
    expect(results.map((r) => r.enabled)).toEqual([false, true, false, true]);
    expect(results.map((r) => r.sources.enabled)).toEqual(["env", "env", "env", "global"]);
  });

  it("wrong-typed project enabled is absent: falls to global, one warning (E5)", () => {
    writeJson(project, { skills: { enabled: "yes" } });
    writeJson(home, { skills: { enabled: true } });
    expect(resolveSkills(project).enabled).toBe(true);
    expect(resolveSkills(project).enabled).toBe(true);
    const hits = warn.mock.calls.filter((c) => String(c[0]).includes("skills.enabled"));
    expect(hits).toHaveLength(1);
    expect(String(hits[0][0])).toContain(project);
  });

  it("invalid pinned falls through with one warning each; unknown keys are silent (E6)", () => {
    writeJson(project, { skills: { pinned: "ship-it", foo: 1 } });
    expect(resolveSkills(project).pinned).toEqual(DEFAULT_PINNED);
    writeJson(project, { skills: { pinned: [1], foo: 1 } });
    expect(resolveSkills(project).pinned).toEqual(DEFAULT_PINNED);
    const hits = warn.mock.calls.filter((c) => String(c[0]).includes("skills.pinned"));
    expect(hits).toHaveLength(2);
    expect(warn.mock.calls.some((c) => String(c[0]).includes("foo"))).toBe(false);
  });

  it("invalid JSON project file is an absent layer, no throw (X4)", () => {
    writeRaw(project, "{bad");
    writeJson(home, { skills: { enabled: true } });
    expect(() => resolveSkills(project)).not.toThrow();
    expect(resolveSkills(project).enabled).toBe(true);
  });
});
