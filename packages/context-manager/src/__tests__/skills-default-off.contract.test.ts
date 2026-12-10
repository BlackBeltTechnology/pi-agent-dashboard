// Default-off contract (test-plan #E3): with no env and no config key setting `enabled` or `skills`,
// a session with the package loaded is byte-identical to one without it — system prompt, active
// tool names, messages — on pi's real SDK with a stub model.
// See change: add-context-manager-skill-search (task 3.5).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import contextManager from "../extension.js";
import { fauxAssistantMessage, type Harness, startHarness } from "./helpers/agent-session.js";

let home: string;
let prev: Record<string, string | undefined>;
const open: Harness[] = [];

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "cm-default-off-"));
  prev = { HOME: process.env.HOME, PI_CONTEXT_MANAGER: process.env.PI_CONTEXT_MANAGER, PI_CONTEXT_MANAGER_SKILLS: process.env.PI_CONTEXT_MANAGER_SKILLS };
  process.env.HOME = home;
  delete process.env.PI_CONTEXT_MANAGER;
  delete process.env.PI_CONTEXT_MANAGER_SKILLS;
});
afterEach(() => {
  for (const h of open.splice(0)) h.cleanup();
  for (const [k, v] of Object.entries(prev)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  rmSync(home, { recursive: true, force: true });
});

async function oneTurn(extensionFactories: Parameters<typeof startHarness>[0]["extensionFactories"]) {
  const h = await startHarness({ extensionFactories, script: [fauxAssistantMessage("done")] });
  open.push(h);
  await h.run("hello");
  const req = h.requests[0];
  // Normalise what legitimately differs per run: the random temp cwd and message timestamps.
  const norm = (v: unknown): string => JSON.stringify(v).replace(/cm-harness-[A-Za-z0-9]+/g, "cm-harness-X").replace(/"timestamp":\d+/g, '"timestamp":0');
  return { system: norm(req?.system), activeTools: norm(req?.activeTools), requestMessages: norm(req?.messages), sessionMessages: norm(h.session.messages.map((m) => ({ role: m.role, content: (m as { content?: unknown }).content }))) };
}

describe("default-off contract", () => {
  it("a session with the package loaded equals one without it", async () => {
    const without = await oneTurn([]);
    const withPackage = await oneTurn([contextManager]);
    for (const k of Object.keys(without) as (keyof typeof without)[]) expect(JSON.stringify(withPackage[k]), k).toBe(JSON.stringify(without[k]));
    expect(withPackage.system).toBeTruthy();
  });
});
