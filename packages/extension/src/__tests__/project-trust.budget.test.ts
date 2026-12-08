/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * `project_trust` bridge-decision time bounds. The spec states two of them: bridge-extension/spec.md:769-770
 * ("no later than that budget plus 100 ms", T.92) and pi-trust-mirror/spec.md:325-327 (closed port →
 * `live-unreachable` within `liveQueryTimeoutMs`, #X1). The blocking copies in `project-trust.test.ts` keep the
 * outcomes without the clock bound.
 *
 * Split from `project-trust.test.ts`. See change: migrate-budget-assertions (B-ext-07..B-ext-09, B-ext-11, B-ext-12).
 */
import fs from "node:fs";
import path from "node:path";
import type { PiTrustSnapshotEntry } from "@blackbelt-technology/pi-dashboard-shared/pi-trust-mirror-types.js";
import { describe, expect, it } from "vitest";
import { decideBridgeProjectTrust } from "../project-trust.js";
import type { LiveQueryFn } from "../project-trust-live.js";
import {
  agentDir,
  bridgeDeps,
  budget,
  cfg,
  decideLive,
  entryFor,
  live,
  mkdir,
  NO_DENY,
  root,
  setupTrustRoot,
  snap,
  useLiveHttpServer,
} from "./helpers/project-trust-fixtures.js";

setupTrustRoot();

describe("T.92 live query budget", () => {
  it("undecided within T + 100 ms (live-timeout)", async () => {
    const repo = mkdir("t92");
    const T = 150;
    const stall: LiveQueryFn = () => new Promise(() => {});
    const t0 = Date.now();
    const slow = await decideLive({ eventCwd: repo, activationCwd: repo }, { liveQuery: stall }, { cfg: { liveQueryTimeoutMs: T }, liveCount: 1 });
    expect(Date.now() - t0).toBeLessThan(T + 100);
    expect(slow).toMatchObject({ trusted: "undecided", reason: "live-timeout" });
  });
});

describe("#P1 handler budget", () => {
  it("p95 < 20 ms with 1,000 entries and a cwd 20 levels deep", async () => {
    const parts = Array.from({ length: 20 }, (_, i) => `d${i}`);
    const deep = mkdir(...parts);
    const covered = path.join(root, ...parts.slice(0, 3));
    const entries: PiTrustSnapshotEntry[] = Array.from({ length: 999 }, (_, i) => ({ key: `/fake/entry-${i}`, sourceKind: "pinned", dev: "1", ino: String(i) }));
    entries.push(entryFor(covered));
    const file = path.join(root, "snapshot.json");
    fs.writeFileSync(file, JSON.stringify(snap(...entries)));
    const times: number[] = [];
    for (let i = 0; i < 200; i++) {
      const t0 = performance.now();
      const out = (await decideBridgeProjectTrust(
        { dashboardSpawned: true, isHeadless: true, eventCwd: deep, activationCwd: "/elsewhere" },
        {
          home: root,
          agentDir,
          readConfig: () => cfg(),
          readSnapshot: () => JSON.parse(fs.readFileSync(file, "utf8")),
          denyRules: () => NO_DENY,
          log: () => {},
        },
      ));
      times.push(performance.now() - t0);
      expect(out.trusted).toBe("yes");
    }
    times.sort((a, b) => a - b);
    expect(times[Math.floor(times.length * 0.95)]).toBeLessThan(20);
  });
});

describe("the real transport against a live HTTP server (time bounds, #P2 #X1)", () => {
  useLiveHttpServer();

  it("#X1 a closed port → live-unreachable well inside the budget", async () => {
    const dir = mkdir("live-t3");
    await new Promise<void>((r) => live.server!.close(() => r()));
    const t0 = performance.now();
    const out = await decideLive({ eventCwd: dir }, bridgeDeps(), budget(300));
    expect(out).toMatchObject({ trusted: "undecided", reason: "live-unreachable" });
    expect(performance.now() - t0).toBeLessThan(400);
    live.server = undefined;
  });

  it("#P2 a server that accepts and never answers: resolves within 400 ms on every one of 20 runs", async () => {
    const dir = mkdir("live-t5");
    live.respond = () => {
      /* never answers */
    };
    for (let i = 0; i < 20; i += 1) {
      const t0 = performance.now();
      const out = await decideLive({ eventCwd: dir }, bridgeDeps(), budget(300));
      const took = performance.now() - t0;
      expect(out.reason).toBe("live-timeout");
      expect(took, `run ${i}`).toBeLessThanOrEqual(400);
    }
  }, 30_000);
});

describe("#P4 the deadline covers the proof check (timed)", () => {
  it("answer at 250 ms + a walker reading 50 ms at a time: live-timeout by 400 ms, and the walk stops", async () => {
    const dir = mkdir("live-p4");
    for (let run = 0; run < 20; run += 1) {
      let reads = 0;
      let running = false;
      const t0 = performance.now();
      const out = await decideLive(
        { eventCwd: dir },
        {
          liveQuery: async () => {
            await new Promise((r) => setTimeout(r, 250));
            return { kind: "response", status: 200, body: { covered: true, salt: "s", digest: "d" } };
          },
          manifest: async (_cwd, o) => {
            running = true;
            for (let i = 0; i < 10; i += 1) {
              if (o.signal?.aborted) break;
              await new Promise((r) => setTimeout(r, 50));
              reads += 1;
            }
            running = false;
            return o.signal?.aborted ? null : "m";
          },
        },
        { cfg: { liveQueryTimeoutMs: 300 }, remote: true, liveCount: 0 },
      );
      const took = performance.now() - t0;
      expect(out).toMatchObject({ trusted: "undecided", reason: "live-timeout" });
      expect(took, `run ${run}`).toBeLessThanOrEqual(400);
      const readsAtResolve = reads;
      await new Promise((r) => setTimeout(r, 120));
      expect(running).toBe(false); // the walk observed the abort and ended
      expect(reads - readsAtResolve).toBeLessThanOrEqual(1);
    }
  }, 30_000);
});
