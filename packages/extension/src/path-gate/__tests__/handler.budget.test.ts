/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Path-gate handler latency (spec agent-path-confinement: "under 1 ms at p95"): P2 disabled gate, P1/P3 in-root
 * reads, #P1 in-root reads with a YOLO link, #P1/#P3 suppressed retries. The blocking copies in
 * `handler.test.ts` keep the outcomes (no fs access, no server round-trip, no frame sent) without the clock
 * bounds.
 *
 * Split from `handler.test.ts`. See change: migrate-budget-assertions (B-ext-21..B-ext-25).
 */
import * as fs from "node:fs";
import os from "node:os";
import nodePath from "node:path";
import { describe, expect, it, vi } from "vitest";
import { defaultResolveEnv } from "../resolve.js";
import { createYoloLink } from "../yolo-link.js";
import { denied, dyn, harness } from "./helpers/handler-harness.js";

describe("path-gate handler — time bounds", () => {
  it("P2 disabled gate: p95 < 0.05 ms and no fs access", async () => {
    const h = harness({ cfg: { enabled: false, timeoutSeconds: 120 } });
    const getRoots = vi.spyOn(h.deps, "getRoots");
    const samples: number[] = [];
    for (let i = 0; i < 10_000; i++) {
      const s = performance.now();
      await h.call("read", "/w/other/a.txt");
      samples.push(performance.now() - s);
    }
    samples.sort((a, b) => a - b);
    expect(samples[Math.floor(samples.length * 0.95)]).toBeLessThan(0.05);
    expect(getRoots).not.toHaveBeenCalled();
  });

  it("P1 in-root p95 < 1 ms and P3 never touches the server", async () => {
    const h = harness();
    const grant = vi.fn(() => new Promise<never>(() => {}));
    (h.deps as { requestGrant: unknown }).requestGrant = grant;
    const samples: number[] = [];
    for (let i = 0; i < 10_000; i++) {
      const s = performance.now();
      expect(await h.call("read", "src/a.ts")).toBeUndefined();
      samples.push(performance.now() - s);
    }
    samples.sort((a, b) => a - b);
    expect(samples[Math.floor(samples.length * 0.95)]).toBeLessThan(1);
    expect(grant).not.toHaveBeenCalled();
  });

  // Names with several candidate spellings cost a few `lstat` calls on the real filesystem.
  // See change: update-pi-core-1-11-adopt-apis (test-plan #P1).
  it("P1 in-root reads and edits of `@`, apostrophe and accented names: p95 < 1 ms, no server round trip", async () => {
    const repo = fs.realpathSync(fs.mkdtempSync(nodePath.join(os.tmpdir(), "pg-budget-")));
    try {
      const names = ["src/a.ts", "@types/a.d.ts", "it's.md", "caf\u00e9.md"];
      for (const name of names) {
        fs.mkdirSync(nodePath.dirname(nodePath.join(repo, name)), { recursive: true });
        fs.writeFileSync(nodePath.join(repo, name), "x");
      }
      const h = harness({ env: defaultResolveEnv(), cwd: () => repo, roots: [repo] });
      const samples: number[] = [];
      for (let i = 0; i < 10_000; i++) {
        const s = performance.now();
        expect(await h.call(i % 2 ? "edit" : "read", names[(i >> 1) % names.length])).toBeUndefined();
        samples.push(performance.now() - s);
      }
      samples.sort((a, b) => a - b);
      expect(samples[Math.floor(samples.length * 0.95)]).toBeLessThan(1);
      expect(h.grantCalls).toHaveLength(0);
      expect(h.selects).toHaveLength(0);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });
});

describe("path-gate × YOLO — time bounds", () => {
  it("#P1 in-root reads add no send and stay fast", async () => {
    const sent: unknown[] = [];
    const h = harness();
    const link = createYoloLink({ send: (m) => (sent.push(m), true), sessionId: () => "S1" });
    link.handleIdentity({ features: ["path-yolo"] });
    h.deps.yoloSupported = () => link.supported();
    h.deps.yoloDecide = (r) => link.ask(r);
    const times: number[] = [];
    for (let i = 0; i < 2000; i++) {
      const t0 = performance.now();
      await h.call("read", "src/a.ts");
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    expect(times[Math.floor(times.length * 0.95)]).toBeLessThan(1);
    expect(sent).toHaveLength(0);
  });
});

describe("path-gate × YOLO precedes recent-denial — time bounds", () => {
  it("#P1/#P3 suppressed retries: p95 < 1 ms (YOLO supported and not), non-YOLO makes no server round-trip", async () => {
    const measure = async (h: ReturnType<typeof dyn>) => {
      const times: number[] = [];
      for (let i = 0; i < 2000; i++) {
        const t0 = performance.now();
        await h.call("read", "/w/other/b.txt");
        times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      return times[Math.floor(times.length * 0.95)];
    };
    const yoloH = dyn({ answers: ["Deny"] });
    await denied(yoloH);
    expect(await measure(yoloH)).toBeLessThan(1);
    const plain = dyn({ answers: ["Deny"] });
    plain.state.supported = false;
    await denied(plain);
    expect(await measure(plain)).toBeLessThan(1);
    expect(plain.asks).toHaveLength(0);
  });
});
