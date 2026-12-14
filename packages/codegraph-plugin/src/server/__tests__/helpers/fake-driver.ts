/**
 * In-memory `Driver` for route tests — never spawns codegraph. Every method is a `vi.fn` the test can
 * re-program; defaults describe a host with a resolved PATH binary and a ready index.
 * See change: add-codegraph-code-plane.
 */
import type { Driver, IndexStatus, InstallResult, ResolvedBinary, ResolveOutcome } from "@blackbelt-technology/pi-dashboard-codegraph-driver";
import { vi } from "vitest";

export const BINARY: ResolvedBinary = {
  command: "/usr/local/bin/codegraph",
  prefixArgs: [],
  path: "/usr/local/bin/codegraph",
  rung: "path",
  version: "codegraph 1.6.7",
};

const RESOLVED: ResolveOutcome = { kind: "ok", binary: BINARY, rejected: [] };
export const UNRESOLVED: Extract<ResolveOutcome, { kind: "unavailable" }> = {
  kind: "unavailable",
  reason: "no codegraph binary found",
  installHint: "npm install -g @colbymchenry/codegraph",
  rejected: [{ path: "/tmp/fake/codegraph", rung: "path", reason: "version probe failed" }],
};

export function indexStatus(over: Partial<IndexStatus> = {}): IndexStatus {
  return {
    initialized: true,
    ready: true,
    rebuildInProgress: false,
    state: "complete",
    version: "1.6.7",
    fileCount: 318,
    nodeCount: 12482,
    edgeCount: 40000,
    lastIndexed: "2026-01-01T00:00:00.000Z",
    dbSizeBytes: 1024,
    pending: { added: 0, modified: 0, removed: 0 },
    pendingTotal: 0,
    languages: ["TypeScript"],
    worktreeMismatch: null,
    ...over,
  };
}

export type FakeDriver = { [K in keyof Driver]: ReturnType<typeof vi.fn<Driver[K]>> };

export function fakeDriver(over: Partial<Driver> = {}): FakeDriver {
  const ok = async () => ({ kind: "ok" as const, value: undefined });
  const base: Driver = {
    resolve: async () => RESOLVED,
    presence: async () => ({ binaryResolved: true, indexed: true }),
    status: async () => ({ kind: "ok", value: indexStatus() }),
    explore: async () => ({ kind: "ok", value: "" }),
    init: ok,
    sync: ok,
    index: ok,
    unlock: ok,
    install: async (): Promise<InstallResult> => ({ ok: true, binary: BINARY }),
    invalidate: () => {},
    writerBusy: () => false,
    heal: async () => ({ kind: "ok", value: { healed: false, skipped: "not-corrupt" } }),
    ...over,
  };
  const fake = {} as Record<string, unknown>;
  for (const [k, fn] of Object.entries(base)) fake[k] = vi.fn(fn as never);
  return fake as unknown as FakeDriver;
}
