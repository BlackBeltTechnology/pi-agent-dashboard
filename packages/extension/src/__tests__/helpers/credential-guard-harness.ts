/**
 * Harness for the agent credential guard handler suites: a temp HOME per test (`setupHome()` registers the
 * hooks; `home`/`logs` are live bindings reassigned by them), the protected-file paths, `make` and `blocked`.
 * Shared by `credential-guard.test.ts` and its budget sibling.
 *
 * See change: migrate-budget-assertions (B-ext-04).
 */
import * as fs from "node:fs";
import os from "node:os";
import nodePath from "node:path";
import { afterEach, beforeEach } from "vitest";
import { createCredentialGuard } from "../../credential-guard.js";

export let home: string;
export let logs: string[];

/** Call once at module level of a test file: a fresh temp HOME and log sink per test. */
export function setupHome(): void {
  beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(nodePath.join(os.tmpdir(), "cg-home-")));
    logs = [];
  });
  afterEach(() => {
    fs.rmSync(home, { recursive: true, force: true });
  });
}

export const plugin = () => nodePath.join(home, ".pi", "agent", "plugin-credentials.json");
export const vault = () => nodePath.join(home, ".pi", "dashboard", "vault.json");

export function make(env: NodeJS.ProcessEnv = {}, extra: Record<string, unknown> = {}) {
  const guard = createCredentialGuard({ env, homedir: home, log: (l: string) => logs.push(l), ...extra } as never);
  const call = (toolName: string, input: unknown, cwd = nodePath.join(home, "work")) =>
    guard.handler({ toolName, toolCallId: "tc", input }, { cwd, hasUI: true });
  return { guard, call };
}
export const blocked = (r: unknown) => r as { block: boolean; reason: string } | undefined;
