// Fixture data for the calm-sidebar mock: server shapes (`DashboardSession`, `OpenSpecData`), this repo's own nouns.
import type { DashboardSession, OpenSpecData } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import type { QuestionRow } from "@blackbelt-technology/pi-dashboard-shared/question-types.js";
import type { Fixtures } from "mock-site/kit";

const HOME = "/Users/robson/Project";
export const DASH = `${HOME}/pi-agent-dashboard`;
export const FLOWS = `${HOME}/pi-flows`;
export const JUDO = `${HOME}/judo-ng`;
const WT = `${DASH}/.worktrees/externalize-flows-plugin`;
const min = (n: number) => Date.now() - n * 60_000;

const mk = (id: string, name: string, cwd: string, o: Record<string, unknown>): DashboardSession =>
  ({ id, name, cwd, source: "tui", status: "idle", startedAt: min(300), lastActivityAt: min(20), tokensIn: 0, tokensOut: 0, isGitRepo: true, ...o }) as unknown as DashboardSession;

/** The main checkout: all its sessions share one tree, so one status. */
export const FOLDER_GIT = { dirtyCount: 2, staged: 0, unstaged: 2, untracked: 0, ahead: 0, behind: 0 };
/** Working in a worktree with an attached change and a background process: the fullest card. */
export const WORKING = mk("s-work", "Externalize flows plugin", WT, {
  status: "streaming", currentTool: "bash", model: "anthropic/claude-opus-5-6", thinkingLevel: "medium", cost: 4.37,
  gitBranch: "os/externalize-flows-plugin", gitWorktree: { mainPath: DASH, name: "externalize-flows-plugin" },
  gitStatus: { dirtyCount: 6, staged: 2, unstaged: 4, untracked: 0, ahead: 3, behind: 0 },
  startedAt: min(120), attachedProposal: "externalize-flows-plugin", openspecChange: "externalize-flows-plugin", openspecPhase: "apply",
  processes: [{ pid: 51872, pgid: 51872, command: "pnpm dev --port 5199", elapsedMs: 1_140_000 }], backgroundProcessCount: 1,
  tags: ["plugins", "q4"], lastActivityAt: min(0),
});
export const ASKING = mk("s-ask", "Session card width drift", DASH, {
  status: "streaming", currentTool: "ask_user", model: "anthropic/claude-sonnet-5-5", startedAt: min(180), cost: 0.92, attachedProposal: "fix-session-cards-layout-width", openspecChange: "fix-session-cards-layout-width", openspecPhase: "apply", gitBranch: "develop",
  gitStatus: FOLDER_GIT, lastActivityAt: min(4),
});
export const IDLE = mk("s-idle", "FAQ: restart after shared edits", DASH, {
  model: "anthropic/claude-haiku-4-5", startedAt: min(400), unread: true, unreadReason: "turn_end", cost: 0.11, gitBranch: "develop", gitStatus: FOLDER_GIT, tags: ["docs"],
  processes: [{ pid: 60214, pgid: 60214, command: "pi-dashboard start --port 8123", elapsedMs: 2_520_000 }], backgroundProcessCount: 1, lastActivityAt: min(47),
});
export const FAILED = mk("s-fail", "Nightly electron smoke", DASH, {
  model: "openai/gpt-5.2-codex", startedAt: min(290), cost: 1.68, gitBranch: "develop", gitStatus: FOLDER_GIT, lastActivityAt: min(132),
});
const OTHER = [
  mk("f-1", "Flow launch dialog focus trap", FLOWS, { model: "anthropic/claude-sonnet-5-5", gitBranch: "main", lastActivityAt: min(190) }),
  mk("f-2", "Agent card grid", FLOWS, { status: "streaming", currentTool: "edit", model: "anthropic/claude-sonnet-5-5", gitBranch: "main", lastActivityAt: min(1) }),
  mk("j-1", "JNG-6430 ui model scans", JUDO, { model: "anthropic/claude-opus-5-6", gitBranch: "feature/JNG-6430-ui-model-scans", lastActivityAt: min(1500) }),
];
const ENDED = ["Flow summary card crash", "Zrok reconnect loop", "Prune unused MDI icons", "Tray icon on Wayland", "Flow event replay cost"].map((name, i) =>
  mk(`e-${i}`, name, DASH, { status: "ended", closedReason: i === 1 ? "process_gone" : "manual", model: "anthropic/claude-sonnet-5-5", cost: 0.4 + i * 0.31, sessionFile: `/tmp/e-${i}.jsonl`, endedAt: min(2000 + i * 900), lastActivityAt: min(2000 + i * 900) }));

export const SESSIONS = [WORKING, ASKING, FAILED, IDLE, ...ENDED, ...OTHER];
export const FAILED_IDS = new Set([FAILED.id]);
export const PINNED = [DASH, FLOWS, JUDO];
export const GIT = { [DASH]: "develop", [FLOWS]: "main", [JUDO]: "feature/JNG-6430-ui-model-scans" };

const change = (name: string, completedTasks: number, totalTasks: number) => ({ name, status: "in-progress", completedTasks, totalTasks, artifacts: [] });
export const CHANGES = [change("externalize-flows-plugin", 12, 19), change("fix-session-cards-layout-width", 9, 14), change("add-ticket-boardui", 31, 44), change("agent-teams-docked-panel", 0, 23)];
const os = { initialized: true, hasOpenspecDir: true, readiness: { state: "READY" }, changes: CHANGES } as unknown as OpenSpecData;
export const OPENSPEC = new Map<string, OpenSpecData>([[DASH, os], [WT, os]]);
export const CONTEXT = new Map([
  [WORKING.id, { tokens: 128_400, contextWindow: 200_000 }], [ASKING.id, { tokens: 61_000, contextWindow: 200_000 }],
  [IDLE.id, { tokens: 18_200, contextWindow: 200_000 }], [FAILED.id, { tokens: 171_000, contextWindow: 200_000 }],
]);

const automation = (name: string, valid = true) => ({ id: name, name, valid, scope: "folder", enabled: true, errors: [] });
const INDEX = { initialized: true, ready: true, rebuildInProgress: false, fileCount: 2418, nodeCount: 31_902, lastIndexed: "2026-12-22T08:14:00Z", pending: { added: 0, modified: 0, removed: 0 }, pendingTotal: 0, languages: ["typescript"] };

const server = (name: string, enabled = true) => ({ name, provenance: "global", entry: {}, transport: "stdio", enabled, exposure: "full", active: enabled, ignoredKeys: [], adapterLeftovers: [] });
const MCP = { scope: "project", trusted: true, servers: [server("github"), server("playwright"), server("linear", false)], layers: [], errors: [] };

/** Plugin state per folder: a healthy, partly unused set (2 automations, no goals, 37 stale KB rows). */
export const fixtures = (): Fixtures => ({
  http: {
    "GET /api/git/worktree/init-status": () => ({ success: true, data: { hasHook: false, configured: true } }),
    "GET /api/git/status": (r) => ({ success: true, data: r.url.searchParams.get("cwd") === WT ? WORKING.gitStatus : r.url.searchParams.get("cwd") === DASH ? FOLDER_GIT : { ...FOLDER_GIT, dirtyCount: 0, unstaged: 0 } }),
    "GET /api/kb/stats": () => ({ files: 3897, chunks: 56_295, indexed: true, staleCount: 37, folderMissing: false, sourceCount: 4, indexing: false, jobStatus: "idle" }),
    "GET /api/folders/goals": () => ({ success: true, data: [] }),
    "GET /api/plugins/automation/list": () => ({ automations: [automation("nightly-electron-smoke"), automation("kb-dox-lint")] }),
    "GET /api/codegraph/binary": () => ({ available: true, path: "/opt/homebrew/bin/codegraph", rung: "path", version: "0.9.4", rejected: [] }),
    "GET /api/codegraph/status": () => ({ folderMissing: false, index: INDEX, indexing: false, jobStatus: "idle", hasConfig: true }),
    "GET /api/mcp-client/effective": () => MCP,
  },
});

/** Open question of the waiting session, as the server's question snapshot sends it. */
export const QUESTIONS: QuestionRow[] = [{
  id: "q-7f31", sessionId: ASKING.id, sessionLabel: "Session card width drift", changeName: "fix-session-cards-layout-width", preview: "Keep the 320 px minimum, or let cards follow the sidebar width?",
  type: "select", askedAt: min(4), briefStatus: "unavailable",
}];

/** `SessionState.lastError.message` per failed session (client state; today only its presence reaches the card). */
export const ERRORS: Record<string, string> = { [FAILED.id]: "Provider returned 529 overloaded, 3 retries used" };

// ---- the parts of round 4: workspaces, lanes, notices, session warnings
export const WORKSPACES = [
  { id: "ws-dash", name: "Dashboard", collapsed: false, folders: [DASH, FLOWS] },
  { id: "ws-client", name: "Client work", collapsed: false, folders: [JUDO] },
];
/** Folders that cannot proceed: one untrusted init hook, one folder that is not a pi project, one failed start. */
export const noticeFixtures = (): Fixtures => {
  const f = fixtures();
  return { ...f, http: { ...f.http, "GET /api/git/worktree/init-status": (r) => {
    const cwd = r.url.searchParams.get("cwd");
    return { success: true, data: cwd === FLOWS ? { hasHook: true, trusted: false, needsInit: true } : cwd === JUDO ? { hasHook: false, configured: false } : { hasHook: false, configured: true } };
  } } };
};
export const SPAWN_ERRORS = new Map([[DASH, { kind: "error" as const, code: "TMUX_MISSING" as const, message: "spawn tmux ENOENT" }]]);

const opus = "anthropic/claude-opus-5-6";
/** One session per warning or origin the shipped card can show. */
export const WARNED = [
  mk("w-retry", "Split bridge reconnect tests", DASH, { status: "streaming", model: opus, cost: 0.64, gitBranch: "develop", lastActivityAt: min(1) }),
  mk("w-host", "Bundle size audit", DASH, { status: "streaming", currentTool: "bash", model: opus, cost: 2.05, gitBranch: "develop", hostPressure: { state: "unresponsive", since: Date.now() - 140_000 }, lastActivityAt: min(3) }),
  mk("w-floor", "Old terminal session", DASH, { model: opus, cost: 0.31, gitBranch: "develop", piVersion: "0.61.0", piBelowFloor: { minimum: "0.68.0" }, lastActivityAt: min(26) }),
  mk("w-acp", "Port tray icon to Linux", DASH, { model: "openai/gpt-5.2-codex", cost: 0.48, gitBranch: "develop", driver: "acp", acpAgentId: "codex", pendingQueues: { steering: ["a"], followUp: ["b"] }, lastActivityAt: min(12) }),
  mk("w-remote", "Benchmark on the Mac mini", DASH, { model: opus, cost: 1.12, gitBranch: "develop", originDeviceId: "mac-mini-lab", lastActivityAt: min(8) }),
  mk("w-gone", "Remove legacy tunnel code", DASH, { status: "ended", model: opus, cost: 0.77, cwdMissing: true, closedReason: "process_gone", endedAt: min(210), lastActivityAt: min(210) }),
];
export const RETRY = new Map([["w-retry", 2]]);

// ---- the parts of round 5: checkout setup, resume error, search + archive, plugin lines
/** Client init runs (`worktree-init-store`): one still running, one failed. */
export const INIT_RUNNING = { cwd: DASH, phase: "running" as const, startedAt: Date.now() - 48_000, lastLine: "Progress: resolved 2104, reused 2098, downloaded 6" };
export const INIT_FAILED = { cwd: FLOWS, code: "exit 1", message: "pnpm install: lockfile is out of date", stderr: "ERR_PNPM_OUTDATED_LOCKFILE  Cannot install with frozen-lockfile" };
export const UNRESUMED = mk("r-1", "Publish 0.13 release notes", DASH, { status: "ended", model: opus, cost: 0.86, sessionFile: "/tmp/r-1.jsonl", endedAt: min(95), lastActivityAt: min(95) });
export const RESUME_ERRORS = new Map([[UNRESUMED.id, "session file is locked by another pi process"]]);

export const QUERY = "flow";
export const ARCHIVED = [
  { id: "a-1", name: "Flow graph layout spike", cwd: DASH, groupPath: DASH, endedAt: Date.parse("2026-11-18T14:20:00Z"), archivedAt: Date.parse("2026-11-20T09:00:00Z"), sessionFile: "/tmp/a-1.jsonl" },
  { id: "a-2", name: "Flows tab bar overflow", cwd: DASH, groupPath: DASH, endedAt: Date.parse("2026-10-30T10:05:00Z"), archivedAt: Date.parse("2026-11-02T09:00:00Z"), sessionFile: "/tmp/a-2.jsonl" },
];
export const ARCHIVED_COUNT = 23;
export const searchFixtures = (): Fixtures => {
  const f = fixtures();
  return { ...f, http: { ...f.http, "GET /api/sessions/archived": () => ({ success: true, data: { items: ARCHIVED } }) } };
};

/** A running flow with one open question, a goal, a team lead, an automation run: what plugins put on a card today. */
export const FLOW = { name: "release-checks", done: 2, total: 5, question: "Ship with the known Wayland tray bug?" };
export const GOAL = { status: "active", goal: "Zero knip findings", turnsUsed: 6, maxTurns: 20, lastVerdict: null, lastReason: null };
export const PLUGGED = [
  mk("p-flow", "Release 0.13 checks", DASH, { status: "streaming", currentTool: "flow", model: opus, cost: 3.02, gitBranch: "develop", lastActivityAt: min(0) }),
  mk("p-goal", "Burn down dead code", DASH, { status: "streaming", currentTool: "edit", model: opus, cost: 1.94, gitBranch: "develop", lastActivityAt: min(2) }),
  mk("p-team", "Docs refresh", DASH, { model: opus, cost: 2.4, gitBranch: "develop", "agent-teams-lead": { teamId: "docs" }, lastActivityAt: min(14) }),
  mk("p-auto", "Nightly doc lint", DASH, { model: "anthropic/claude-haiku-4-5", cost: 0.07, gitBranch: "develop", kind: "automation", automationRun: { name: "kb-dox-lint", runId: "run-88" }, lastActivityAt: min(420) }),
];
