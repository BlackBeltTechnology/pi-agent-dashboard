/**
 * Repair under concurrency (test-plan #BX2). See change: add-dashboard-browser-tool.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sessionName } from "../browser-tool.js";
import { makeHarness, OWN, resetBrowserState } from "./browser-tool-harness.js";

let home: string;
const C = sessionName("session-c");
beforeEach(() => {
  resetBrowserState();
  home = fs.mkdtempSync(path.join(os.tmpdir(), "bt-conc-"));
  fs.mkdirSync(path.join(home, ".agent-browser"));
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

describe("parallel repair", () => {
  it("one close + one unlink pass for two parallel failing calls; each retries once; C untouched", async () => {
    const dir = path.join(home, ".agent-browser");
    fs.writeFileSync(path.join(dir, `${OWN}.sock`), "s");
    fs.writeFileSync(path.join(dir, `${C}.sock`), "c");
    const failedOnce = new Set<string>();
    const h = makeHarness(
      async (argv) => {
        if (argv[0] === "--version") return undefined;
        if (argv.includes("close")) {
          await new Promise((r) => setTimeout(r, 20));
          return undefined;
        }
        const key = argv.join(" ");
        if (!failedOnce.has(key)) {
          failedOnce.add(key);
          await new Promise((r) => setTimeout(r, 5));
          return { code: 1, stderr: "Daemon failed to start" };
        }
        return undefined;
      },
      { homedir: () => home, isPidAlive: () => false },
    );
    await h.run("snapshot"); // warm the version cache so both calls start in the same tick
    failedOnce.add(`--session ${OWN} snapshot`);
    const before = h.calls.length;
    const [a, b] = await Promise.all([h.run("open https://a"), h.run("snapshot -i")]);
    expect(a.isError).toBeFalsy();
    expect(b.isError).toBeFalsy();
    const calls = h.calls.slice(before);
    expect(calls.filter((c) => c.includes("close"))).toHaveLength(1);
    expect(calls).toHaveLength(5);
    expect(fs.existsSync(path.join(dir, `${OWN}.sock`))).toBe(false);
    expect(fs.readFileSync(path.join(dir, `${C}.sock`), "utf8")).toBe("c");
    expect(calls.flat()).not.toContain(C);
  });
});
