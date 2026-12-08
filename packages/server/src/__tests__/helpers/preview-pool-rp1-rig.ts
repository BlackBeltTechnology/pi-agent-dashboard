/**
 * Rig for the RP1 per-request principal re-check cost cases (`preview-pool-soak.test.ts` and
 * `preview-pool-soak.budget.test.ts`): `createRp1Rig(cleanups)` → `run(devices)` mints one device-principal
 * capability against a registry of `devices` paired devices, drives 1000 pool requests, then 3 store sweeps;
 * returns the `activeIds()` / liveness call counts and the median request time (the sibling budget file bounds
 * the median; the blocking file asserts the counts only).
 *
 * See change: migrate-budget-assertions.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { vi } from "vitest";
import type { CapabilityPrincipal } from "../../live-server/live-capability.js";
import { PairedDeviceRegistry } from "../../pairing/paired-devices.js";
import { createHarness, request } from "../preview-pool-harness.js";

const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

export function createRp1Rig(cleanups: (() => Promise<void> | void)[]) {
  /** A registry file with `n` paired devices (written directly: `add` persists the whole file each time). Returns the registry and the id of the LAST row. */
  function registryWith(n: number): { reg: PairedDeviceRegistry; lastId: string } {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-rp1-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const rows = Array.from({ length: n }, (_, i) => ({
      id: `dev-${i}`,
      label: `device ${i}`,
      tokenHash: crypto.createHash("sha256").update(`token-${i}`).digest("hex"),
      createdAt: new Date(1_700_000_000_000 + i).toISOString(),
      lastSeen: null,
      source: "pairing",
      tier: "control",
    }));
    fs.writeFileSync(path.join(dir, "paired-devices.json"), JSON.stringify(rows));
    return { reg: new PairedDeviceRegistry(path.join(dir, "paired-devices.json")), lastId: `dev-${n - 1}` };
  }
  async function run(devices: number) {
    const { reg, lastId } = registryWith(devices);
    const activeIds = vi.spyOn(reg, "activeIds");
    let livenessCalls = 0;
    const live = (p: CapabilityPrincipal): boolean => (livenessCalls++, p.kind === "device" ? reg.isActive(p.deviceId) : true);
    const h = await createHarness({ n: 3, store: { isPrincipalLive: live }, pool: { principalLive: live } });
    cleanups.push(() => h.close());
    const d: CapabilityPrincipal = { kind: "device", tier: "control", deviceId: lastId, peerIp: "127.0.0.1" };
    const m = await h.mint(d);
    if (!m.ok) throw new Error("mint");
    const first = await request(m.port, `/?k=${m.k}`);
    const cookie = ([] as string[]).concat(first.headers["set-cookie"] ?? [])[0].split(";")[0];
    for (let i = 0; i < 30; i++) await request(m.port, "/warm", { cookie }); // warm the lazily built pool app and the upstream hop
    activeIds.mockClear();
    const times: number[] = [];
    for (let i = 0; i < 1000; i++) {
      const t0 = performance.now();
      const r = await request(m.port, `/r${i % 7}`, { cookie });
      times.push(performance.now() - t0);
      if (r.status !== 200) throw new Error(`request ${i}: ${r.status}`);
    }
    const requestPathActiveIds = activeIds.mock.calls.length;
    livenessCalls = 0;
    for (let i = 0; i < 3; i++) (h.store as unknown as { sweep(n: number): void }).sweep(Date.now());
    return { requestPathActiveIds, sweepCalls: livenessCalls, median: median(times) };
  }

  return { run };
}
