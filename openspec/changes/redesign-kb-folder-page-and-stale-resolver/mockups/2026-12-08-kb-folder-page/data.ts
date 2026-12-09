// Fixture data in the REAL wire shapes of the kb-plugin routes (captured 2026-12-08 from the
// running dashboard for this repo: GET /api/kb/stats, /api/kb/config, /api/kb/sources), plus the
// `kb dox triage` summary the resolver dialog shows. See change: redesign-kb-folder-page-and-stale-resolver.
import type { Fixtures } from "mock-site/kit";

export const CWD = "/Users/robson/Project/pi-agent-dashboard";
export const WT_CWD = "/Users/robson/Project/pi-agent-dashboard/.worktrees/os-redesign-kb-folder-page";

export const STATS = { files: 3897, chunks: 56295, indexed: true, staleCount: 37, folderMissing: false, sourceCount: 4, indexing: false, jobStatus: "idle" };
export const STATS_CLEAN = { ...STATS, staleCount: 0 };

export const SOURCES = {
  sources: [
    { ref: "docs", kind: "filesystem", files: 353, trusted: null, outside: false },
    { ref: "openspec", kind: "filesystem", files: 1412, trusted: null, outside: false },
    { ref: "packages", kind: "filesystem", files: 2055, trusted: null, outside: false },
    { ref: ".pi", kind: "filesystem", files: 77, trusted: null, outside: false },
    { ref: "github.com/earendil-works/pi-coding-agent", kind: "git", files: 0, trusted: false, outside: false },
  ],
};

export const CONFIG = {
  origin: "project",
  projectPath: `${CWD}/.pi/dashboard/knowledge_base.json`,
  config: {
    sources: [
      { kind: "filesystem", ref: "docs" },
      { kind: "filesystem", ref: "openspec" },
      { kind: "filesystem", ref: "packages" },
      { kind: "filesystem", ref: ".pi" },
      { kind: "git", ref: "github.com/earendil-works/pi-coding-agent" },
    ],
    include: ["**/*.md"],
    exclude: ["**/node_modules/**", "**/.worktrees/**", "**/archive/**", "**/archived-proposal-smoke-inventory.md"],
    dbPath: "~/.pi/dashboard/kb/pi-agent-dashboard.db",
  },
};

/** `kb dox triage` summary for the resolver (37 stale rows: 36 with a recoverable diff, 1 without a baseline). */
export const TRIAGE = { stale: 37, withDiff: 36, noBaseline: 1, agentsFiles: 14 };
/** The `fast` role as `GET /api/roles` resolves it on this machine. */
export const FAST_MODEL = "anthropic/claude-haiku-5-5";

export const SEARCH_HITS = [
  { path: "packages/kb/src/dox-triage.ts.AGENTS.md", headingPath: "dox-triage.ts — index", docType: "agents", score: 14.2, snippet: "Stale-row triage. `kb dox lint` stale = bytes changed, NOT row wrong…" },
  { path: "packages/kb-extension/dox-doctrine.md", headingPath: "DOX Doctrine › Maintaining a drifted tree", docType: "doc", score: 11.8, snippet: "`stale` means bytes changed, NOT that the row is wrong…" },
  { path: "openspec/specs/kb-dox-tree/spec.md", headingPath: "Requirement: Stale-row triage against the acknowledged baseline", docType: "doc", score: 10.3, snippet: "recover the commit whose blob SHA-256 equals the acknowledged hash…" },
];

/** Fixture factory for panes that mount the SHIPPED kb-plugin components (fresh per pane and loop). */
export const kbFixtures = (stats: object = STATS) => (): Fixtures => ({
  http: {
    "GET /api/kb/stats": () => stats,
    "GET /api/kb/config": () => CONFIG,
    "GET /api/kb/sources": () => SOURCES,
    "GET /api/kb/search": () => ({ hits: [], tookMs: 4 }),
    "POST /api/kb/reindex": () => ({ status: "running", jobId: "j1" }),
  },
});
