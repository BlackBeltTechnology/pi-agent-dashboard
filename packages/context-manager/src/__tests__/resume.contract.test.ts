// A session created without the context tools and resumed with the kernel `active`
// gets both tools in `getActiveTools()` after pi's transcript tool restore
// (test-plan #E5).
// See change: context-manager-kernel (task 3.5).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createKernel } from "../extension.js";
import { fauxAssistantMessage, type Harness, startHarness } from "./helpers/agent-session.js";

let home: string;
let loadDir: string;
let prevHome: string | undefined;
let prevEnv: string | undefined;
const open: Harness[] = [];

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "cm-resume-home-"));
  loadDir = mkdtempSync(join(tmpdir(), "cm-resume-load-"));
  prevHome = process.env.HOME;
  prevEnv = process.env.PI_CONTEXT_MANAGER;
  process.env.HOME = home;
  delete process.env.PI_CONTEXT_MANAGER;
  mkdirSync(join(home, ".pi", "dashboard"), { recursive: true });
  writeFileSync(join(home, ".pi", "dashboard", "context_manager.json"), JSON.stringify({ enabled: true }));
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  for (const h of open.splice(0)) h.cleanup();
  vi.restoreAllMocks();
  if (prevHome === undefined) delete process.env.HOME;
  else process.env.HOME = prevHome;
  if (prevEnv === undefined) delete process.env.PI_CONTEXT_MANAGER;
  else process.env.PI_CONTEXT_MANAGER = prevEnv;
  for (const d of [home, loadDir]) rmSync(d, { recursive: true, force: true });
});

describe("resumed session gets the tools (E5)", () => {
  it("both tools are active after the transcript restore, though the session recorded no loadout for them", async () => {
    // Created without the package: the transcript's loadout has no context tools.
    const first = await startHarness({ extensionFactories: [], script: [fauxAssistantMessage("one")], persist: true });
    open.push(first);
    await first.run("first prompt");
    expect(first.sessionFile).toBeDefined();
    expect(first.activeTools()).not.toContain("context_search");
    first.dispose();

    const second = await first.resume({
      extensionFactories: [createKernel({ loadCwd: loadDir })],
      script: [fauxAssistantMessage("two")],
    });
    open.push(second);

    expect(second.activeTools()).toEqual(expect.arrayContaining(["context_search", "context_get"]));
    await second.run("second prompt");
    expect(second.requests[0]?.activeTools).toEqual(expect.arrayContaining(["context_search", "context_get"]));
  });
});
