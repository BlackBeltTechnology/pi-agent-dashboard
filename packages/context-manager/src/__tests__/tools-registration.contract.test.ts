// Tool registration follows the activation state, on pi's real AgentSession
// (test-plan #E4): `active` has both tools registered and active; `disabled` and
// `refused` have them neither registered nor active, and no loadout change for
// them in the transcript.
// See change: context-manager-kernel (task 3.4).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createKernel } from "../extension.js";
import { fauxAssistantMessage, type Harness, startHarness } from "./helpers/agent-session.js";
import { writeOldPackage } from "./helpers/old-package.js";

const TOOLS = ["context_search", "context_get"];
let home: string;
let loadDir: string;
let prevHome: string | undefined;
let prevEnv: string | undefined;
const open: Harness[] = [];

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "cm-tools-home-"));
  loadDir = mkdtempSync(join(tmpdir(), "cm-tools-load-"));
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

const start = async (opts: Partial<Parameters<typeof startHarness>[0]> = {}): Promise<Harness> => {
  const h = await startHarness({
    extensionFactories: [createKernel({ loadCwd: loadDir })],
    script: [fauxAssistantMessage("ok")],
    ...opts,
  });
  open.push(h);
  return h;
};

const names = (h: Harness): string[] => h.session.getAllTools().map((t) => t.name);

/** Everything the model and the transcript saw: request system text, request messages, session messages. */
const everything = (h: Harness): string => JSON.stringify([h.requests, h.session.messages]);

describe("tool registration follows the state (E4)", () => {
  it("`active`: both tools are registered and active", async () => {
    const h = await start();
    await h.run("hello");
    for (const t of TOOLS) {
      expect(names(h)).toContain(t);
      expect(h.activeTools()).toContain(t);
      expect(h.requests[0]?.activeTools).toContain(t);
    }
  });

  it("`disabled`: neither registered nor active, and no loadout change for them", async () => {
    const h = await start({ projectFiles: { ".pi/dashboard/context_manager.json": JSON.stringify({ enabled: false }) } });
    await h.run("hello");
    for (const t of TOOLS) {
      expect(names(h)).not.toContain(t);
      expect(h.activeTools()).not.toContain(t);
    }
    expect(everything(h)).not.toContain("context_search");
    expect(everything(h)).not.toContain("context_get");
  });

  it("`refused`: neither registered nor active, and no loadout change for them", async () => {
    const old = writeOldPackage(loadDir, "node_modules/context-mode", "context-mode", "ctx_execute");
    const h = await start({ extensionPaths: [old] });
    await h.run("hello");
    expect(names(h)).toContain("ctx_execute"); // the old package really is loaded
    for (const t of TOOLS) {
      expect(names(h)).not.toContain(t);
      expect(h.activeTools()).not.toContain(t);
    }
    expect(everything(h)).not.toContain("context_search");
    expect(everything(h)).not.toContain("context_get");
  });

  it("the `active` run differs from the others only by the tool loadout (the check is not vacuous)", async () => {
    const h = await start();
    await h.run("hello");
    expect(everything(h)).toContain("context_search");
  });
});
