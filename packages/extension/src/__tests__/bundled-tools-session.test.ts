/**
 * Loading the bridge puts the desktop app's CLI tools last on the session's PATH.
 * See change: bundle-agent-cli-tools (test-plan E20).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const BRIDGE_KEY = "__pi_dashboard_bridge__";
const globals = process as unknown as Record<string, unknown>;
const VARS = ["PATH", "HOME", "PI_DASHBOARD_BRIDGE", "PI_DASHBOARD_TOOLS_DIR"] as const;

/** A pi whose every method is a no-op. */
const stubPi = () =>
  new Proxy({} as Record<string, unknown>, {
    get: (_t, prop) => (prop === "events" ? { on: vi.fn(), emit: vi.fn() } : () => undefined),
  });

describe.skipIf(process.platform === "win32")("bundled tools in a session (E20)", () => {
  const saved = Object.fromEntries(VARS.map((k) => [k, process.env[k]]));
  let dir: string;

  const stubRg = (folder: string) => {
    fs.mkdirSync(path.join(dir, folder), { recursive: true });
    fs.writeFileSync(path.join(dir, folder, "rg"), `#!/bin/sh\necho ${folder}\n`, { mode: 0o755 });
    return path.join(dir, folder);
  };
  /** What a command run by the session prints for `rg`. */
  const runRg = () => spawnSync("/bin/sh", ["-c", "rg"], { env: { ...process.env }, encoding: "utf8" }).stdout.trim();
  const load = async () => {
    // A bridge owned by another pi: initBridge returns early, nothing connects.
    globals[BRIDGE_KEY] = { generation: 1, pi: stubPi() };
    const { default: bridge } = await import("../bridge.js");
    await bridge(stubPi() as never);
  };

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "bundled-tools-session-"));
    process.env.HOME = dir;
    process.env.PATH = path.join(dir, "empty");
    process.env.PI_DASHBOARD_BRIDGE = "on";
    process.env.PI_DASHBOARD_TOOLS_DIR = stubRg("bundled");
    vi.resetModules();
  });
  afterEach(() => {
    delete globals[BRIDGE_KEY];
    for (const k of VARS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("finds the bundled copy when there is no other", async () => {
    expect(runRg()).toBe("");
    await load();
    expect(runRg()).toBe("bundled");
  });

  it("keeps the user's copy, also after a reload", async () => {
    process.env.PATH = stubRg("mine");
    await load();
    await load();
    expect(runRg()).toBe("mine");
    expect(process.env.PATH).toBe([path.join(dir, "mine"), path.join(dir, "bundled")].join(":"));
  });

  it("an opted-out bridge leaves PATH alone", async () => {
    process.env.PI_DASHBOARD_BRIDGE = "off";
    await load();
    expect(runRg()).toBe("");
  });
});
