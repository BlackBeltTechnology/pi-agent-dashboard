/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * #P4 — registry leak oracle plus the process-wide RSS bound. The blocking copy in `ladder-perf.test.ts`
 * keeps the `reg.size` oracle without the RSS bound. #P3 / #P2 / #S52 — the p95 < 5 ms bounds; the blocking
 * copies keep the functional outcome without a timer.
 *
 * Split from `ladder-perf.test.ts`. See change: stabilize-blocking-test-lanes.
 */
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __resetPathDenials } from "../access-denials.js";
import { __resetAccessGrants, recordGrant } from "../access-grants.js";
import { __resetCheckoutRootCache, offeredAncestorLadder } from "../ancestor-ladder.js";
import { evaluateContainment } from "../containment-gate.js";
import { PendingGrantRegistry } from "../pending-grant-registry.js";

let home: string;
beforeEach(() => {
  __resetCheckoutRootCache();
  home = fs.mkdtempSync(path.join(os.homedir(), "ladder-perf-"));
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(home, { recursive: true, force: true });
});

const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length * 0.95)] ?? 0;

describe("#P3 ladder computation on the denial path", () => {
  it("a denial 12 levels deep: p95 < 5 ms over 1000 iterations", async () => {
    const deep = path.join(home, ...Array.from({ length: 12 }, (_, i) => `d${i}`));
    fs.mkdirSync(deep, { recursive: true });
    const first = await offeredAncestorLadder(deep, { homedir: home });
    expect(first.length).toBeGreaterThan(0);
    const t: number[] = [];
    for (let i = 0; i < 1000; i++) {
      const s = performance.now();
      const ladder = await offeredAncestorLadder(deep, { homedir: home });
      t.push(performance.now() - s);
      expect(ladder).toEqual(first);
    }
    expect(p95(t)).toBeLessThan(5);
  });
});

describe("#P2 a denial flood from one capability (task 10.57)", () => {
  it("500 denials across 50 subjects: p95 added latency < 5 ms", async () => {
    const { AccessPlaneRegistry } = await import("../access-plane.js");
    const { GrantCoordinator } = await import("../grant-coordinator.js");
    const { createFilesystemPlane } = await import("../planes.js");
    const planes = new AccessPlaneRegistry();
    planes.register(createFilesystemPlane());
    const coordinator = new GrantCoordinator({
      planes,
      broadcast: () => {},
      hostGateMode: () => "enforce",
      promptEnabled: () => true,
      killSwitch: () => false,
      operatorChannels: () => 1,
      onTransition: () => {},
    });
    const subjects = Array.from({ length: 50 }, (_, i) => {
      const d = path.join(home, `s${i}`);
      fs.mkdirSync(d);
      return d;
    });
    const t: number[] = [];
    const holds = [];
    for (let i = 0; i < 500; i++) {
      const t0 = performance.now();
      holds.push(
        coordinator.onDenial(
          {
            plane: "filesystem",
            rawSubject: subjects[i % 50],
            origin: "p2",
            channel: "sock-1",
            requestHoldsCapability: true,
          },
          true,
        ),
      );
      t.push(performance.now() - t0);
    }
    expect(p95(t)).toBeLessThan(5);
    for (const h of holds) h.abort();
  });
});

// fix-file-link-editor-routing 3b (test-plan #S52, G7): the write predicate inherits the read ladder's budget.
describe("#S52 write-mode containment cost", () => {
  afterEach(() => {
    delete process.env.PI_ACCESS_GRANTS_STORE;
    __resetAccessGrants();
    __resetPathDenials();
  });

  it("evaluateContainment(action:'write') on a 12-deep path with 200 mixed grants: p95 < 5 ms over 1000 iterations", async () => {
    process.env.PI_ACCESS_GRANTS_STORE = path.join(home, "grants.json");
    __resetAccessGrants();
    __resetPathDenials();
    const cwd = path.join(home, "cwd");
    fs.mkdirSync(cwd);
    // 199 decoy grants (alternating read / write) + the covering write grant LAST (worst-case scan).
    for (let i = 0; i < 199; i++) {
      const d = path.join(home, "decoys", `g${i}`);
      fs.mkdirSync(d, { recursive: true });
      recordGrant({ subject: d, mode: i % 2 === 0 ? "write" : "read", now: 1000 + i });
    }
    const granted = path.join(home, "granted");
    const deep = path.join(granted, ...Array.from({ length: 12 }, (_, i) => `d${i}`));
    fs.mkdirSync(deep, { recursive: true });
    const target = path.join(deep, "x.md");
    fs.writeFileSync(target, "x");
    recordGrant({ subject: granted, mode: "write", now: 9_999 });

    expect((await evaluateContainment(target, [cwd], { site: "perf", action: "write" })).allowed).toBe(true); // warm
    const t: number[] = [];
    for (let i = 0; i < 1000; i++) {
      const s = performance.now();
      const d = await evaluateContainment(target, [cwd], { site: "perf", action: "write" });
      t.push(performance.now() - s);
      expect(d.allowed).toBe(true);
    }
    expect(p95(t)).toBeLessThan(5);
  });
});

describe("#P4 registry does not leak across settled entries", () => {
  it("10k prompt -> settle cycles: registry returns to baseline, RSS delta < 10 MB", () => {
    const reg = new PendingGrantRegistry({ onTransition: () => {} });
    const OK = { promptable: true } as const;
    const run = (n: number, t0: number) => {
      for (let i = 0; i < n; i++) {
        const now = t0 + i * 200_000; // past backoff and rate windows every cycle
        const out = reg.record(
          { plane: "filesystem", subject: `/s${i % 50}`, mode: "held", channel: `c${i % 7}`, store: "x" },
          OK,
          now,
        );
        if (out.kind === "refused") throw new Error(out.reason);
        reg.settle({ promptId: out.entry.promptId, plane: "filesystem", subject: out.entry.subject, verdict: "deny" }, now);
      }
    };
    run(1000, 0); // warm up
    global.gc?.();
    const rss0 = process.memoryUsage().rss;
    run(10_000, 1e12);
    global.gc?.();
    expect(reg.size).toBe(0);
    // RSS is process-wide: on a loaded CI fork, allocator/JIT growth from the
    // 10k-cycle churn itself measured 11.5 MB (nightly 11-21) with reg.size 0.
    // `reg.size` is the leak oracle; RSS only catches a gross leak.
    expect(process.memoryUsage().rss - rss0).toBeLessThan((process.env.CI ? 32 : 10) * 1024 * 1024);
  });
});
