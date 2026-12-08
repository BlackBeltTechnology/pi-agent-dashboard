/**
 * Denial-path cost and leak checks (change: add-access-grant-dialog, tasks
 * 10.43, 10.44; test-plan #P3, #P4; the timed bounds of #P2, #P3, #S52 and #P4's RSS bound:
 * ladder-perf.budget.test.ts).
 */
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __resetPathDenials } from "../access-denials.js";
import { __resetAccessGrants, recordGrant } from "../access-grants.js";
import {
  __resetCheckoutRootCache,
  CHECKOUT_ROOT_CACHE_MAX,
  CHECKOUT_ROOT_CACHE_TTL_MS,
  offeredAncestorLadder,
} from "../ancestor-ladder.js";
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

describe("#P3 ladder computation on the denial path", () => {
  it("a denial 12 levels deep: repeated calls return the same ladder (timed copy: ladder-perf.budget.test.ts)", async () => {
    const deep = path.join(home, ...Array.from({ length: 12 }, (_, i) => `d${i}`));
    fs.mkdirSync(deep, { recursive: true });
    const first = await offeredAncestorLadder(deep, { homedir: home });
    expect(first.length).toBeGreaterThan(0);
    for (let i = 0; i < 2; i++) {
      expect(await offeredAncestorLadder(deep, { homedir: home })).toEqual(first);
    }
  });

  it("the cached boundary expires after the TTL, so a new repository is noticed", async () => {
    const sub = path.join(home, "work", "proj", "src");
    fs.mkdirSync(sub, { recursive: true });
    const t0 = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(t0);
    const before = await offeredAncestorLadder(sub, { homedir: home });
    expect(before).toContain(fs.realpathSync(path.join(home, "work")));
    const { execFileSync } = await import("node:child_process");
    execFileSync("git", ["init", "-q"], { cwd: path.join(home, "work", "proj") });
    clock.mockReturnValue(t0 + CHECKOUT_ROOT_CACHE_TTL_MS + 1);
    const after = await offeredAncestorLadder(sub, { homedir: home });
    expect(after.at(-1)).toBe(fs.realpathSync(path.join(home, "work", "proj")));
  });

  it("the cache is bounded", async () => {
    expect(CHECKOUT_ROOT_CACHE_MAX).toBe(256);
  });
});

describe("#P4 registry does not leak across settled entries", () => {
  it("10k prompt -> settle cycles: registry returns to baseline", () => {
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
    run(10_000, 1e12);
    global.gc?.();
    expect(reg.size).toBe(0);
  });
});

describe("#P2 a denial flood from one capability (task 10.57)", () => {
  it("500 denials across 50 subjects: <= 2 dialogs open, channel capped at 12 entries (timed copy: ladder-perf.budget.test.ts)", async () => {
    const { AccessPlaneRegistry } = await import("../access-plane.js");
    const { GrantCoordinator } = await import("../grant-coordinator.js");
    const { createFilesystemPlane } = await import("../planes.js");
    const { GRANT_CHANNEL_MAX_ENTRIES } = await import("../pending-grant-registry.js");
    const planes = new AccessPlaneRegistry();
    planes.register(createFilesystemPlane());
    const open = new Set<string>();
    let maxOpen = 0;
    const coordinator = new GrantCoordinator({
      planes,
      broadcast: (m) => {
        if (m.type === "grant_request") open.add(m.promptId);
        if (m.type === "grant_dismiss") open.delete(m.promptId);
        maxOpen = Math.max(maxOpen, open.size);
      },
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
    const holds = [];
    for (let i = 0; i < 500; i++) {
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
    }
    const entries = coordinator.registry.list().filter((e) => e.channel === "sock-1");
    expect(maxOpen).toBeLessThanOrEqual(2);
    expect(entries.length).toBeLessThanOrEqual(GRANT_CHANNEL_MAX_ENTRIES);
    expect(coordinator.registry.snapshotStats().flooded["channel-share"] ?? 0).toBeGreaterThan(0);
    for (const h of holds) h.abort();
  });
});

// fix-file-link-editor-routing 3b (test-plan #S52, G7): the write predicate's cost (timed copy: ladder-perf.budget.test.ts).
describe("#S52 write-mode containment cost", () => {
  afterEach(() => {
    delete process.env.PI_ACCESS_GRANTS_STORE;
    __resetAccessGrants();
    __resetPathDenials();
  });

  it("evaluateContainment(action:'write') on a 12-deep path with 200 mixed grants admits the covering grant", async () => {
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

    expect((await evaluateContainment(target, [cwd], { site: "perf", action: "write" })).allowed).toBe(true);
  });
});
