/**
 * L1-real: process-tree shutdown with real Sculta and Jolteon children behind the real launcher.
 * Gated by SCULTA_E2E=1 and JOLTEON_BIN (no pinned Jolteon asset yet). Kept out of `real-lifecycle.test.ts`:
 * that file is env-gated in CI (`scripts/test-selection/env-gated.json`) and must run there with no skipped test.
 *
 *   SCULTA_E2E=1 JOLTEON_BIN=/path/to/jolteon vitest run real-companion-lifecycle
 *
 * See change: add-sculta-modelling (task 3.29).
 */
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { descendants, isAlive, startServer, waitUntil } from "./helpers/mcp-client.js";

const SCULTA_TEST_CACHE = path.join(os.tmpdir(), "pi-sculta-test-cache");
const pids: number[] = [];
const dirs: string[] = [];

afterEach(() => {
  for (const pid of pids.splice(0)) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      /* already gone */
    }
  }
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe.skipIf(process.env.SCULTA_E2E !== "1" || !process.env.JOLTEON_BIN)("real lifecycle: Sculta + Jolteon shutdown (SCULTA_E2E, JOLTEON_BIN)", { timeout: 600_000 }, () => {
  it("E58: SIGKILL of the launcher during a Jolteon final render leaves no server, Sculta or renderer process after 5 s", async () => {
    const cwd = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "companion-life-")));
    dirs.push(cwd);
    const c = startServer({ cwd, env: { SCULTA_HOME: SCULTA_TEST_CACHE } });
    const launcher = c.child.pid as number;
    pids.push(launcher);
    const e = await c.call("sculta_eval", { code: "f = box(1, 1, 1)", out: ["f.glb"] });
    expect(e.isError, JSON.stringify(e.data)).toBe(false);
    const render = c.callAsync("render", { input: "f.glb", out: "f.png", mode: "final", width: 2048, height: 2048, samples: 2048, timeoutSec: 600 });
    void render.response.catch(() => undefined);
    const jolteon = path.basename(process.env.JOLTEON_BIN as string);
    expect(await waitUntil(() => descendants(launcher).some((d) => d.command.includes(jolteon)), 30_000), "no renderer below the launcher").toBe(true);
    const below = descendants(launcher).map((d) => d.pid);
    pids.push(...below);
    if (process.platform === "win32") execFileSync("taskkill", ["/F", "/PID", String(launcher)]);
    else process.kill(launcher, "SIGKILL");
    for (const p of below) expect(await waitUntil(() => !isAlive(p), 5000), `pid ${p} still alive 5 s after the launcher was killed`).toBe(true);
  });
});
