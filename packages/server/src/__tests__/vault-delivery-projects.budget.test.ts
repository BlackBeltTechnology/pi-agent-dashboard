/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs, collected by the nightly `budget` job; no env
 * gate of its own). P1 fan-out budget: 200 sessions across 200 projects, every push sends 200 snapshots in < 5 s. The blocking
 * `vault-delivery-projects.test.ts` keeps no-repeat-writes, unchanged state and the 200-snapshot count. Module state
 * (`dir`, `store`, `sent`, `enabled`, `tls`, `origins`, `disconnected`) is copied (reassigned in `beforeEach`).
 * Split from `vault-delivery-projects.test.ts`. See change: retro-ux-credential-vault (test-plan P1), migrate-budget-assertions.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { VaultSnapshotMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createVaultProjects } from "../vault/vault-projects.js";
import { createVaultStore, type VaultStore } from "../vault/vault-store.js";
import { makeMkHub, req } from "./helpers/vault-hub-kit.js";
import { testVaultCodec } from "./helpers/vault-test-codec.js";

let dir: string;
let store: VaultStore;
let sent: Array<{ sessionId: string; msg: VaultSnapshotMessage }>;
let enabled: boolean;
let tls: boolean;
let origins: Record<string, { local: boolean; deviceId?: string }>;
const disconnected = new Set<string>();

const mkHub = makeMkHub(() => ({ store, sent, enabled, tls, origins, disconnected }));

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-hub-projects-"));
  store = createVaultStore({ codec: testVaultCodec(), path: path.join(dir, "vault.json") });
  sent = []; enabled = true; tls = false; disconnected.clear();
  origins = {};
});
afterEach(() => { vi.restoreAllMocks(); fs.rmSync(dir, { recursive: true, force: true }); });

describe("P1 fan-out budget", () => {
  it("200 sessions across 200 projects: no repeat writes, every push sends 200 snapshots in < 5 s", async () => {
    let clock = Date.UTC(2026, 9, 13, 12, 0, 0);
    const file = path.join(dir, "vault-projects.json");
    const projects = createVaultProjects({ file, now: () => clock });
    const rename = vi.spyOn(fs, "renameSync");
    tls = true;
    const hub = mkHub({ projects, now: () => clock });
    // Four devices x 50 projects: the per-device cap (100) never bites.
    const ids = Array.from({ length: 200 }, (_, i) => `s${i}`);
    for (const [i, id] of ids.entries()) origins[id] = { local: false, deviceId: `dev-${i % 4}` };
    for (const [i, id] of ids.entries()) await hub.handleSyncRequest(id, req(id, { cwd: `/work/p${i}` }));

    await vi.waitFor(() => expect(projects.list()).toHaveLength(200), { timeout: 10_000 });
    await new Promise((r) => setTimeout(r, 50));
    const afterFirst = rename.mock.calls.length;
    expect(afterFirst).toBeLessThanOrEqual(200);

    const push = async () => {
      const before = sent.length;
      const t = performance.now();
      await hub.pushNow();
      expect(performance.now() - t).toBeLessThan(5_000);
      expect(sent.length - before).toBe(200);
    };
    await push();
    clock += 10 * 60 * 1000;
    await push();
    await new Promise((r) => setTimeout(r, 50));
    expect(rename.mock.calls.length).toBe(afterFirst);
    hub.dispose();
  });
});
