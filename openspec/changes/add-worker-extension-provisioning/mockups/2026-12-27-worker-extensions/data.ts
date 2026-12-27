// Fixtures in server shapes for the "Run on" mock. Worker rows follow the change's registry
// (id, online, slots, runtimes, live tasks); git routes follow `lib/git/git-api.ts`.
import type { Fixtures } from "mock-site/kit";

export const REPO = "/Users/dev/Projects/pi-agent-dashboard";
export const TASK = "t-7c1e04";

export interface WorkerRow { id: string; online: boolean; used: number; total: number; runtime: string; seen?: string; problem?: string }
export const WORKERS: WorkerRow[] = [
  { id: "node-5", online: true, used: 1, total: 4, runtime: "Docker 29.9" },
  { id: "studio-mac", online: true, used: 1, total: 1, runtime: "OrbStack 2.2" },
  { id: "home-imac", online: false, used: 1, total: 2, runtime: "Podman 5.6", seen: "3 hours ago" },
];
export const UNSAFE: WorkerRow = { id: "lab-nuc", online: true, used: 0, total: 0, runtime: "Docker 29.8", problem: "egress_not_isolated" };
export const free = (w: WorkerRow) => (w.online ? w.total - w.used : 0);
/** Why a worker cannot be picked, in words; undefined = it can. */
export const blocked = (w: WorkerRow) => (!w.online ? `Offline, last seen ${w.seen}` : w.problem ? "Network not isolated" : free(w) === 0 ? `Full, ${w.used} of ${w.total} ${w.total === 1 ? "slot" : "slots"} in use` : undefined);

const ok = (data: unknown) => ({ success: true, data });
export const git = (): NonNullable<Fixtures["http"]> => ({
  "GET /api/git/head": () => ok({ branch: "develop", detached: false, hasSubmodules: false }),
  "GET /api/git/worktrees": () => ok({ worktrees: [
    { path: REPO, branch: "develop", sha: "26d686b73", bare: false, detached: false, isMain: true, exists: true },
    { path: `${REPO}/.worktrees/os-calm-sidebar`, branch: "os/calm-sidebar", sha: "a23487197", bare: false, detached: false, isMain: false, exists: true },
  ] }),
  "GET /api/git/branches": () => ok({ current: "develop", detached: false, branches: [
    { name: "develop", isRemote: false, isCurrent: true }, { name: "main", isRemote: false, isCurrent: false }, { name: "os/calm-sidebar", isRemote: false, isCurrent: false },
  ] }),
  "GET /api/git/worktree/init-status": () => ok({ hasHook: false }),
  "GET /api/models": () => ok([]),
  "GET /api/roles": () => ok({}),
});
export const gitFixtures = (): Fixtures => ({ http: git() });
