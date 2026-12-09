// Shared fixtures of the chassis suites: the flag-on environment (temp HOME/cwd,
// `PI_CONTEXT_MANAGER=1`, `console.warn` spy) and a fake extension that binds
// consumers for an owner at its `session_start`, like kb-extension will.
// `oldPackageExtension` makes a session `refused`.
// See change: context-manager-kernel (task 5.1); context-manager-blackhole-fork (group 2).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, type MockInstance, vi } from "vitest";
import { bindConsumers, type Consumer } from "../../chassis.js";
import { createKernel } from "../../extension.js";
import { resetExtensionPoints } from "../../extension-points.js";
import { type FakeExtension, fromPiFactory } from "./fake-pi.js";

export interface KernelEnv {
  home: string;
  cwd: string;
  loadDir: string;
  warn: MockInstance<typeof console.warn>;
}

/** Registers the flag-on environment hooks; the returned object is refreshed before every test. */
export function useKernelEnv(): KernelEnv {
  const env = {} as KernelEnv;
  let prevHome: string | undefined;
  let prevEnv: string | undefined;
  beforeEach(() => {
    resetExtensionPoints();
    env.home = mkdtempSync(join(tmpdir(), "cm-chassis-home-"));
    env.cwd = mkdtempSync(join(tmpdir(), "cm-chassis-cwd-"));
    env.loadDir = mkdtempSync(join(tmpdir(), "cm-chassis-load-"));
    prevHome = process.env.HOME;
    prevEnv = process.env.PI_CONTEXT_MANAGER;
    process.env.HOME = env.home;
    process.env.PI_CONTEXT_MANAGER = "1";
    env.warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    resetExtensionPoints();
    vi.restoreAllMocks();
    if (prevHome === undefined) delete process.env.HOME;
    else process.env.HOME = prevHome;
    if (prevEnv === undefined) delete process.env.PI_CONTEXT_MANAGER;
    else process.env.PI_CONTEXT_MANAGER = prevEnv;
    for (const d of [env.home, env.cwd, env.loadDir]) rmSync(d, { recursive: true, force: true });
  });
  return env;
}

/** The kernel as a fake extension (flag resolved at load for `loadDir`). */
export const kernelExtension = (loadDir: string): FakeExtension => fromPiFactory("kernel", createKernel({ loadCwd: loadDir }));

/** A fake extension standing in for an installed old context package: its tool makes the kernel refuse the session. */
export const oldPackageExtension = (): FakeExtension => ({
  name: "old-package",
  sourceInfo: { source: "npm:context-mode@1.0.0" },
  factory: (pi) =>
    (pi as unknown as { registerTool: (t: unknown) => void }).registerTool({ name: "ctx_execute", description: "x", parameters: {} }),
});

/** A fake extension that binds `consumers` for `owner` at every `session_start` (so `/reload` re-binds). */
export const binder = (owner: string, consumers: () => readonly Consumer[]): FakeExtension => ({
  name: owner,
  factory: (pi) => {
    (pi as unknown as { on: (e: string, fn: (ev: unknown, ctx: { sessionManager: object }) => void) => void }).on(
      "session_start",
      (_ev, ctx) => bindConsumers(ctx.sessionManager, owner, consumers()),
    );
  },
});
