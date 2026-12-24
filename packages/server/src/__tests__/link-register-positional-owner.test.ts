/**
 * The cwd-FIFO link tier must not claim an entry known to belong to another pi.
 * It used to: one register without an entry of its own took the next session's
 * entry, that session took the one after, and a reload of one killed another.
 * Real registry over a restored pid file, as after a server restart.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHeadlessPidRegistry } from "../spawn-process/headless-pid-registry.js";
import { linkRegisterToSpawn } from "../spawn-process/link-register.js";

const CWD = "/proj";
let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "link-owner-"));
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

/** Registry restored from disk; each entry is [keeperPid, piPid | undefined]. */
async function restored(...pairs: Array<[number, number | undefined]>) {
  const now = Date.now();
  const iso = new Date(now).toISOString();
  const pidFilePath = path.join(dir, "pids.json");
  const entries = pairs.map(([keeperPid, piPid]) => ({
    pid: keeperPid,
    cwd: CWD,
    spawnedAt: iso,
    keeperPid,
    spawnToken: `t${keeperPid}`,
    ...(piPid === undefined ? {} : { piPid, piLinkedAt: iso }),
  }));
  fs.writeFileSync(pidFilePath, JSON.stringify({ entries }));
  const reg = createHeadlessPidRegistry({
    pidFilePath,
    probe: () => ({ kind: "ok", startedAt: now }) as never,
    isGone: () => false,
  });
  await reg.cleanupOrphans();
  return reg;
}

describe("cwd-FIFO tier respects a known owner", () => {
  it("a stranger registering first takes no entry, and every owner links to its own", async () => {
    const reg = await restored([900010, 900011], [900020, 900021], [900030, 900031]);
    const link = (sessionId: string, pid: number) =>
      linkRegisterToSpawn(reg, { sessionId, pid, cwd: CWD }, undefined, () => {});

    expect(link("stranger", 999_999)).toBe("none");
    expect(link("A", 900011)).toBe("pid");
    expect(link("B", 900021)).toBe("pid");
    expect(link("C", 900031)).toBe("pid");
    expect(reg.getPid("stranger")).toBeUndefined();
    expect(["A", "B", "C"].map((s) => reg.getPid(s))).toEqual([900011, 900021, 900031]);
  });

  it("still claims an entry whose pi pid is unknown, skipping owned ones", async () => {
    const reg = await restored([900010, 900011], [900020, undefined]);
    expect(linkRegisterToSpawn(reg, { sessionId: "S", pid: 999_999, cwd: CWD }, undefined, () => {})).toBe("cwd");
    expect(reg.getPid("S")).toBe(900020);
    expect(reg.getPid("A")).toBeUndefined();
  });

  it("a register that sends no pid links positionally as before", async () => {
    const reg = await restored([900010, 900011]);
    expect(linkRegisterToSpawn(reg, { sessionId: "old", cwd: CWD }, undefined, () => {})).toBe("cwd");
  });
});
