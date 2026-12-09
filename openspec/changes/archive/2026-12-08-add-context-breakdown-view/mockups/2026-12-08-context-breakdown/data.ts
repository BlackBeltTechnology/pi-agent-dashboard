// Fixture data for the context-breakdown mock: one realistic Breakdown (the server-side payload the proposal
// adds), shaped as the popover and the Details panel consume it. All figures are consistent:
//   window 1.0M, used 127.0k = system 9.1k + tools 31.4k + project 4.3k + skills 12.7k + messages 69.5k.
// See change: add-context-breakdown-view.

export type CatKey = "system" | "tools" | "project" | "skills" | "messages";

export interface Row {
  name: string;
  tokens: number;
  source?: string;
}

export interface Breakdown {
  windowTokens: number;
  usedTokens: number;
  cats: Record<CatKey, number>;
  tools: Row[];
  files: Row[];
  skills: Row[];
  blocks: Row[];
  /** Item counts shown in the popover rows and section headings (fixture `counts`). */
  counts: { tools: number; files: number; skills: number };
  /** Session cost in USD (shown after the usage line on the phone popover, like `ContextRingButton`). */
  cost: number;
  measuredAt: string;
}

/** Largest-remainder allocation: integer tokens that sum EXACTLY to `total`, proportional to `weights`. */
export function allocate(weights: number[], total: number): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const raw = weights.map((w) => (w / sum) * total);
  const out = raw.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac);
  for (const { i } of order) {
    if (left-- <= 0) break;
    out[i] += 1;
  }
  return out;
}

const BUILTIN = "builtin";
const DASH = "@blackbelt-technology/pi-dashboard-extension";
const KB = "@blackbelt-technology/pi-dashboard-kb-extension";
const SUB = "@blackbelt-technology/pi-dashboard-subagents";
const MOCKS = "@blackbelt-technology/frontend-mockup-loop";
const SPEC = "@blackbelt-technology/pi-dashboard-openspec-workflow";
const EXT = "extension"; // registered by an extension that has no npm package
const MEM = "pi-hermes-memory";
const CTX = "context-mode";
const WEB = "pi-web-access";
const GWS = "@blackbelt-technology/pi-google-workspace";

// [name, source, weight] - weights only set the relative size; allocate() pins the total.
const TOOL_DEFS: [string, string, number][] = [
  ["Agent", SUB, 24],
  ["browser", EXT, 18],
  ["canvas", DASH, 15],
  ["ctx_execute", CTX, 14.5],
  ["AgentControl", SUB, 13],
  ["bash", BUILTIN, 11],
  ["edit", BUILTIN, 9.8],
  ["kb_search", KB, 9],
  ["web_search", WEB, 8.6],
  ["skill_manage", MEM, 8.5],
  ["memory_add", MEM, 8],
  ["ask_user", DASH, 7.5],
  ["gmail_search", GWS, 7.2],
  ["gcal_events", GWS, 7],
  ["fetch_content", WEB, 6.8],
  ["ctx_search", CTX, 6.5],
  ["write", BUILTIN, 6.2],
  ["gdrive_search", GWS, 6],
  ["serve_mock_site", MOCKS, 5.8],
  ["gmail_send", GWS, 5.6],
  ["codegraph_explore", EXT, 5.5],
  ["read", BUILTIN, 5.4],
  ["memory_search", MEM, 5.2],
  ["ctx_batch", CTX, 5],
  ["recall", MEM, 4.8],
  ["kb_get", KB, 4.6],
  ["score_mockup", MOCKS, 4.5],
  ["gcal_create", GWS, 4.4],
  ["serve_mockup", MOCKS, 4.3],
  ["session_search", MEM, 4.1],
  ["get_search_content", WEB, 4],
  ["ctx_index", CTX, 3.9],
  ["gmail_read", GWS, 3.8],
  ["memory_replace", MEM, 3.6],
  ["kb_neighbors", KB, 3.4],
  ["code_search", WEB, 3.3],
  ["gdrive_read", GWS, 3.2],
  ["init_ui_contract", MOCKS, 3],
  ["openspec_status", SPEC, 2.8],
  ["ctx_stats", CTX, 2.4],
  ["ctx_resume", CTX, 2.2],
  ["memory_remove", MEM, 2],
  ["ctx_doctor", CTX, 1.9],
  ["web_enable", WEB, 1.6],
  ["dashboard_reload", EXT, 1.2],
];

// Category totals include overhead the per-item rows do not carry (wrapper / schema envelope): shown as an `Overhead` row.
export const TOOLS_OVERHEAD = 500;
const TOOL_TOKENS = 31_400 - TOOLS_OVERHEAD;
export const TOOLS: Row[] = (() => {
  const t = allocate(TOOL_DEFS.map((d) => d[2]), TOOL_TOKENS);
  return TOOL_DEFS.map(([name, source], i) => ({ name, source, tokens: t[i] })).sort((a, b) => b.tokens - a.tokens);
})();

export const FILES: Row[] = [
  { name: "~/Project/pi-agent-dashboard/AGENTS.md", tokens: 3500 },
  { name: "~/.pi/agent/AGENTS.md", tokens: 400 },
  { name: "~/Project/AGENTS.md", tokens: 300 },
];

// 130 skills: the first ones carry the most tokens (long descriptions), the tail is short single-line ones.
const SKILL_NAMES = `implement openspec-propose frontend-mockup-loop-dashboard debug-dashboard plan-proposal ship-it review-code
release-cut hyperframes-core openspec-apply-change ship-change openspec-explore eng-disciplines code-quality theme-system
run-dashboard-e2e-local-changes system-architect session-log-analyzer ci-troubleshoot openspec-archive-change
openspec-verify-change openspec-new-change openspec-continue-change openspec-ff-change openspec-sync-specs openspec-bulk-archive-change
openspec-onboard openspec-shared frontend-mockup-loop hyperframes hyperframes-animation hyperframes-audio hyperframes-cli
hyperframes-creative hyperframes-keyframes hyperframes-registry hyperframes-studio manage-flows edit-flow media-use
mermaid-md-doctor document-conversion web-scraper switch-extension-source release-revoke ship-batch skill-creator
build-lora-dataset security-hardening performance-optimization systematic-debugging code-simplification doubt-driven-review
node-inspect-debugger observability-instrumentation dashboard-plugin-scaffold anti-slop-frontend anti-slop-redesign
anti-slop-brandkit anti-slop-image-direction anti-slop-audit anti-slop-copy anti-slop-motion init-ui-contract
score-mockup serve-mockup mock-decide mock-capture mock-video mock-check live-mock-site kb-doctor kb-agents-rows
docs-delegate docs-split-sidecar dox-closeout doctor-regenerate openspec-pipeline ship-it-gate review-coderabbit
biome-ratchet quality-changed theme-token-guard check-conventions check-mockups electron-bootstrap electron-pack
docker-harness docker-test-up docker-test-down zrok-share code-server-attach tmux-sessions pty-terminal
websocket-debug event-reducer-trace session-persistence json-store-migrate bridge-reload server-restart client-build
vite-dev-proxy tailwind-tokens i18n-extract i18n-translate a11y-audit contrast-check keyboard-nav focus-trap
popover-flip layer-portal dialog-stack escape-stack toast-queue markdown-render shiki-highlight mermaid-render
diff-viewer file-tree editor-pane git-worktree git-status-pill branch-cleanup pr-review pr-describe changelog-draft
release-notes semver-bump npm-publish pnpm-hoist vitest-triage playwright-e2e flaky-test-hunt coverage-report
acp-agent-bridge subagent-routing agent-teams gmail-triage gcal-schedule gdrive-organize atlas-skill-map`
  .split(/\s+/)
  .filter(Boolean);

export const SKILLS_OVERHEAD = 300;

export const SKILLS: Row[] = (() => {
  const names = [...new Set(SKILL_NAMES)].slice(0, 130);
  if (names.length !== 130) throw new Error(`skill fixture has ${names.length} names, need 130`);
  // Long-description skills first, then a deterministic wobble on the tail.
  const w = names.map((_, i) => (i < 12 ? 30 - i * 1.5 : 7 + ((i * 37) % 11)));
  const t = allocate(w, 12_700 - SKILLS_OVERHEAD);
  return names.map((name, i) => ({ name, tokens: t[i] })).sort((a, b) => b.tokens - a.tokens);
})();

// System prompt SECTIONS (pi prompt section names): sum = the System prompt category (9.1k), `other` last.
// The project-context and skills-catalogue sections are NOT here: they have their own tables / categories.
export const BLOCKS: Row[] = [
  { name: "dox_doctrine", tokens: 2300 },
  { name: "context_mode", tokens: 1500 },
  { name: "tools", tokens: 1200 },
  { name: "base", tokens: 1000 },
  { name: "rules", tokens: 900 },
  { name: "addendum", tokens: 800 },
  { name: "dashboard_session", tokens: 600 },
  { name: "docs", tokens: 400 },
  { name: "cwd", tokens: 100 },
  { name: "other", tokens: 300 },
];

export const WINDOW = 1_000_000;

export const BREAKDOWN: Breakdown = {
  windowTokens: WINDOW,
  usedTokens: 127_000,
  cats: { system: 9_100, tools: 31_400, project: 4_300, skills: 12_700, messages: 69_500 },
  tools: TOOLS,
  files: FILES,
  skills: SKILLS,
  blocks: BLOCKS,
  counts: { tools: 45, files: 3, skills: 130 },
  cost: 0.99,
  measuredAt: "12:41",
};

/** Over-window state: a 200k model that is full (214.0k used). */
export const OVER: Breakdown = {
  ...BREAKDOWN,
  windowTokens: 200_000,
  usedTokens: 214_000,
  cats: { ...BREAKDOWN.cats, messages: 156_500 },
};

/** The usage value the header ring takes (same shape as `ContextUsageValue`). */
export const usageOf = (b: Breakdown) => ({ tokens: b.usedTokens, contextWindow: b.windowTokens });
