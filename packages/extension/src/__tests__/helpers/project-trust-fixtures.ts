/**
 * Fixtures for the `project_trust` bridge-decision suites: the temp HOME root + agent dir (`setupTrustRoot`,
 * `root`/`agentDir`/`logs` are live bindings reassigned by its hooks), `cfg`, `mkdir`, `entryFor`, `snap`, `decide`,
 * the live-query helpers (`liveSnap`, `decideLive`) and the loopback HTTP fixture (`live`, `useLiveHttpServer`,
 * `bridgeDeps`, `budget`). Shared by `project-trust.test.ts` and its budget sibling.
 *
 * See change: migrate-budget-assertions (B-ext-07..B-ext-12).
 */
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import type { PiTrustMirrorConfig } from "@blackbelt-technology/pi-dashboard-shared/config.js";
import { statFolderIdentity } from "@blackbelt-technology/pi-dashboard-shared/pi-trust-mirror.js";
import type { PiTrustSnapshot, PiTrustSnapshotEntry } from "@blackbelt-technology/pi-dashboard-shared/pi-trust-mirror-types.js";
import { afterEach, beforeEach } from "vitest";
import { decideBridgeProjectTrust, type ProjectTrustDecisionInput, type ProjectTrustDeps } from "../../project-trust.js";
import { createHttpLiveQuery, type LiveQueryFn } from "../../project-trust-live.js";

export let root: string;
export let agentDir: string;
export const logs: string[] = [];

export const cfg = (over: Partial<PiTrustMirrorConfig> = {}): PiTrustMirrorConfig => ({
  enabled: true,
  coverInteractive: false,
  liveQuery: true,
  sources: { worktreeInit: true, workflow: true, pinned: true, folderWorkspaces: true, accessGrants: false, yolo: true },
  ...over,
});
export const NO_DENY = { exact: [], subtree: [] };

/** Call once at module level of a test file: a fresh temp HOME root + agent dir and an empty log sink per test. */
export function setupTrustRoot(): void {
  beforeEach(() => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pi-bridge-trust-")));
    agentDir = path.join(root, "agent");
    fs.mkdirSync(agentDir);
    logs.length = 0;
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
}

export function mkdir(...p: string[]): string {
  const d = path.join(root, ...p);
  fs.mkdirSync(d, { recursive: true });
  return d;
}

export function entryFor(dir: string, over: Partial<PiTrustSnapshotEntry> = {}): PiTrustSnapshotEntry {
  const id = statFolderIdentity(dir)!;
  return { key: dir, sourceKind: "pinned", ...id, ...over };
}

export const snap = (...entries: PiTrustSnapshotEntry[]): PiTrustSnapshot => ({ version: 1, generation: 1, entries, liveCount: 0 });

export function decide(
  input: Partial<ProjectTrustDecisionInput> & { eventCwd: string },
  deps: Partial<ProjectTrustDeps> = {},
) {
  return decideBridgeProjectTrust(
    { dashboardSpawned: true, isHeadless: true, activationCwd: "/nowhere/else", ...input },
    {
      home: root,
      agentDir,
      readConfig: () => cfg(),
      readSnapshot: () => null,
      denyRules: () => NO_DENY,
      log: (l) => logs.push(l),
      ...deps,
    },
  );
}

export const liveSnap = (liveCount: number, ...entries: PiTrustSnapshotEntry[]): PiTrustSnapshot => ({
  version: 1,
  generation: 1,
  entries,
  liveCount,
});

export type LiveDeps = Partial<ProjectTrustDeps> & { liveQuery: LiveQueryFn };

export function decideLive(
  input: Partial<ProjectTrustDecisionInput> & { eventCwd: string },
  deps: LiveDeps,
  over: { cfg?: Partial<PiTrustMirrorConfig>; liveCount?: number; snapshot?: PiTrustSnapshot; remote?: boolean } = {},
) {
  return decide(input, {
    readConfig: () => cfg(over.cfg),
    readSnapshot: () => over.snapshot ?? liveSnap(over.liveCount ?? 1),
    isRemoteBridge: () => over.remote === true,
    ...deps,
  });
}

/**
 * The live-query HTTP fixture (`describe` scope): a loopback `http.Server` per test. `live.respond` is the
 * request handler a test installs; `live.hits` / `live.closedByClient` record what the server saw; a test that
 * closes the server itself sets `live.server = undefined`.
 */
export const live: {
  server: http.Server | undefined;
  port: number;
  hits: string[];
  closedByClient: boolean;
  respond: (req: http.IncomingMessage, res: http.ServerResponse) => void;
} = { server: undefined, port: 0, hits: [], closedByClient: false, respond: () => {} };

/** Call inside a `describe`: starts/stops the loopback server around each test. */
export function useLiveHttpServer(): void {
  beforeEach(async () => {
    live.hits = [];
    live.closedByClient = false;
    live.respond = () => {};
    live.server = http.createServer((req, res) => {
      live.hits.push(`${req.method} ${req.url}`);
      req.on("close", () => {
        if (!res.writableEnded) live.closedByClient = true;
      });
      live.respond(req, res);
    });
    await new Promise<void>((r) => live.server!.listen(0, "127.0.0.1", r));
    live.port = (live.server.address() as AddressInfo).port;
  });
  afterEach(async () => {
    if (!live.server) return;
    live.server.closeAllConnections();
    await new Promise<void>((r) => live.server!.close(() => r()));
  });
}

export const bridgeDeps = (over: Partial<ProjectTrustDeps> = {}): LiveDeps => ({
  isRemoteBridge: () => true,
  liveQuery: createHttpLiveQuery({
    endpoint: () => `ws://127.0.0.1:${live.port}`,
    // The HTTP listener is addressed on purpose: the endpoint is the gateway, `PI_DASHBOARD_PORT` the HTTP port.
    env: { PI_DASHBOARD_TOKEN: "dev-token", PI_DASHBOARD_PORT: String(live.port) },
  }),
  ...over,
});
export const budget = (ms: number) => ({ cfg: { liveQueryTimeoutMs: ms }, remote: true, liveCount: 0 });
