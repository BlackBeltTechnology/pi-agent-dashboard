// @vitest-environment node
/** Observation job in a worker thread (task 7.4). See change: add-self-improvement-memory. */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SimObserver } from "../observer.js";

const logger = { info: () => {}, warn: () => {}, error: () => {} };

function corpus() {
  const base = realpathSync(mkdtempSync(path.join(tmpdir(), "sim-obsjob-")));
  const r = path.join(base, "p");
  mkdirSync(r, { recursive: true });
  execFileSync("git", ["init", "-q"], { cwd: r });
  const agent = path.join(base, "agent");
  const dir = path.join(agent, "sessions", "--p--");
  mkdirSync(dir, { recursive: true });
  for (let i = 0; i < 30; i++) {
    const start = new Date(Date.UTC(2026, 0, 1, i));
    const id = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
    writeFileSync(
      path.join(dir, `${start.toISOString().replace(/:/g, "-").replace(".", "-")}_${id}.jsonl`),
      `${JSON.stringify({ type: "session", id, cwd: r, timestamp: start.toISOString() })}\n${JSON.stringify({ type: "message", id: "m", timestamp: start.toISOString(), message: { role: "assistant", content: [] } })}\n`,
    );
  }
  return agent;
}

describe("SimObserver", () => {
  it("runs one observation at a time in a worker and reports the last run", async () => {
    const agent = corpus();
    const o = new SimObserver({ agentDir: agent, windowN: () => 20, logger });
    expect(o.start()).toBe(true);
    expect(o.start()).toBe(false);
    expect(o.getStatus().running).toBe(true);
    await o.whenIdle();
    const s = o.getStatus();
    expect(s.running).toBe(false);
    expect(s.lastRun).toMatchObject({ sessions: 30, filesRead: 30 });
    expect(s.lastRun?.error).toBeUndefined();
    await o.shutdown();
  }, 60_000);
});
