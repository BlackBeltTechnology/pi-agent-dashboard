// Self-test of the real-AgentSession contract harness (task 2.2): one prompt and
// one resume run on pi's real SDK with a stub model and no network call, and a
// reload issued mid-stream is deferred until idle rather than failing.
// See change: context-manager-kernel.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DOX_DELIMITER } from "../../../kb-extension/src/doctrine.js";
import kbExtension from "../../../kb-extension/src/extension.js";
import { fauxAssistantMessage, type Harness, startHarness } from "./helpers/agent-session.js";

type Pi = { on: (event: string, fn: (e: Record<string, unknown>) => unknown) => void };

let home: string;
let prevHome: string | undefined;
const open: Harness[] = [];
const events: string[] = [];
let factoryRuns = 0;

/** Records the lifecycle events it sees and how often pi re-ran its factory. */
const recorder = (pi: Pi): void => {
  factoryRuns += 1;
  pi.on("session_start", (e) => void events.push(`start:${e.reason}`));
  pi.on("session_shutdown", (e) => void events.push(`shutdown:${e.reason}`));
};

const start = async (opts: Parameters<typeof startHarness>[0]): Promise<Harness> => {
  const h = await startHarness(opts);
  open.push(h);
  return h;
};

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "cm-harness-home-"));
  prevHome = process.env.HOME;
  process.env.HOME = home;
  delete process.env.KB_DOCTRINE_PATH;
  events.length = 0;
  factoryRuns = 0;
});
afterEach(() => {
  for (const h of open.splice(0)) h.cleanup();
  if (prevHome === undefined) delete process.env.HOME;
  else process.env.HOME = prevHome;
  rmSync(home, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe("contract harness on pi's real SDK", () => {
  it("runs one prompt with kb-extension loaded and makes no network call", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const h = await start({
      extensionFactories: [kbExtension, recorder],
      script: [fauxAssistantMessage("hello back")],
    });
    await h.run("hello");

    expect(h.requests).toHaveLength(1);
    expect(h.requests[0]?.system).toContain(DOX_DELIMITER); // kb-extension's before_agent_start reached the real prompt
    expect(h.requests[0]?.activeTools).toEqual(expect.arrayContaining(["kb_search", "kb_get", "kb_neighbors"]));
    expect(h.requests[0]?.messages.map((m) => m.role)).toEqual(["user"]);
    expect(h.session.messages.at(-1)?.role).toBe("assistant");
    expect(events).toEqual(["start:startup"]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("resumes from a session file: the transcript is restored and session_start fires again", async () => {
    const first = await start({
      extensionFactories: [recorder],
      script: [fauxAssistantMessage("one")],
      persist: true,
    });
    await first.run("first prompt");
    expect(first.sessionFile).toBeDefined();
    first.dispose();

    const second = await first.resume({ script: [fauxAssistantMessage("two")] });
    open.push(second);
    await second.run("second prompt");

    const seen = JSON.stringify(second.requests[0]?.messages);
    expect(seen).toContain("first prompt");
    expect(seen).toContain("second prompt");
    expect(second.sessionFile).toBe(first.sessionFile);
    expect(events.filter((e) => e.startsWith("start:"))).toHaveLength(2);
  });

  it("defers a reload issued mid-stream until the session is idle", async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    let inFlight: (() => void) | undefined;
    const requested = new Promise<void>((r) => {
      inFlight = r;
    });
    const h = await start({
      extensionFactories: [recorder],
      script: [
        async () => {
          inFlight?.();
          await gate;
          return fauxAssistantMessage("late");
        },
      ],
    });
    expect(factoryRuns).toBe(1);

    const run = h.run("go");
    await requested;
    expect(h.session.isStreaming).toBe(true);
    // pi itself refuses: this is why the harness must wait for idle.
    await expect(h.session.reload()).rejects.toThrow("Wait for the current response to finish");

    let reloaded = false;
    const reload = h.reload().then(() => {
      reloaded = true;
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(reloaded).toBe(false); // deferred, not failed
    expect(factoryRuns).toBe(1);

    release?.();
    await run;
    await reload;
    expect(reloaded).toBe(true);
    expect(factoryRuns).toBe(2);
    expect(events).toEqual(["start:startup", "shutdown:reload", "start:reload"]);
  });
});
