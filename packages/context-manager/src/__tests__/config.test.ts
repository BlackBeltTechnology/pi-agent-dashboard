// Flag resolution (test-plan #E1): env PI_CONTEXT_MANAGER × project file × global file,
// decision table, plus the once-per-process warnings.
// See change: context-manager-kernel (task 3.1).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { resetConfigWarnings, resolveEnabled } from "../config.js";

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
