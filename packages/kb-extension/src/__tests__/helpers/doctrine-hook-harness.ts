// Shared setup for the before_agent_start hook tests: a fake pi that captures the registered handler,
// plus a temp cwd and isolated HOME for deterministic config resolution. Used by `doctrine-hook.test.ts`
// (blocking) and `doctrine-hook.budget.test.ts` (budget lane).
// See change: inject-dox-doctrine-and-describe; migrate-budget-assertions (B-kbx-01).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "vitest";
import kbExtension from "../../extension.js";

export type Hook = (event: unknown) => unknown;

/** Load the extension against a fake pi and return its before_agent_start hooks. */
export function loadHooks(): Hook[] {
  const hooks: Hook[] = [];
  const pi = {
    registerTool: () => {},
    on: (evt: string, fn: Hook) => {
      if (evt === "before_agent_start") hooks.push(fn);
    },
    sendMessage: () => {},
  } as unknown as Parameters<typeof kbExtension>[0];
  kbExtension(pi);
  return hooks;
}

/** One turn: fire the hook on fresh structured options; return what it wrote.
 *  The hook must never return a value (a returned `systemPrompt` would force
 *  pi's prompt and drop later structured contributions). See change:
 *  fix-forced-system-prompt-drops-tool-guidelines. */
export function loadHook(): (cwd: string, contextFiles?: unknown) => string | undefined {
  const [hook] = loadHooks();
  return (cwd, contextFiles) => {
    const opts: { cwd: string; contextFiles?: unknown; sections: Record<string, string> } = {
      cwd,
      contextFiles,
      sections: {},
    };
    expect(hook({ systemPrompt: "A", systemPromptOptions: opts })).toBeUndefined();
    return opts.sections.dox_doctrine;
  };
}

export const promptOf = (section: string | undefined) => section ?? "";

export interface HookEnv {
  home: string;
  cwd: string;
  prevHome: string | undefined;
}

/** Temp HOME + cwd; HOME is pointed at the temp dir until `teardownHookEnv`. */
export function setupHookEnv(): HookEnv {
  const env: HookEnv = {
    home: mkdtempSync(join(tmpdir(), "kb-hook-home-")),
    cwd: mkdtempSync(join(tmpdir(), "kb-hook-cwd-")),
    prevHome: process.env.HOME,
  };
  process.env.HOME = env.home;
  delete process.env.KB_DOCTRINE_PATH;
  return env;
}

export function teardownHookEnv(env: HookEnv): void {
  if (env.prevHome === undefined) delete process.env.HOME;
  else process.env.HOME = env.prevHome;
  delete process.env.KB_DOCTRINE_PATH;
  rmSync(env.home, { recursive: true, force: true });
  rmSync(env.cwd, { recursive: true, force: true });
}

export function writeProjectConfig(cwd: string, cfg: unknown): void {
  mkdirSync(join(cwd, ".pi", "dashboard"), { recursive: true });
  writeFileSync(join(cwd, ".pi", "dashboard", "knowledge_base.json"), JSON.stringify(cfg));
}

export function writeGlobalConfig(home: string, cfg: unknown): void {
  mkdirSync(join(home, ".pi", "dashboard"), { recursive: true });
  writeFileSync(join(home, ".pi", "dashboard", "knowledge_base.json"), JSON.stringify(cfg));
}
