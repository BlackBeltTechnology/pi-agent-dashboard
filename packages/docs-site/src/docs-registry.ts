/**
 * Feature registry — the single source of truth for the end-user docs.
 *
 * One tree drives BOTH the Starlight sidebar/page set AND the screenshot
 * capture set (via `flattenRegistry`). Adding a main feature here plus its MDX
 * page under `src/content/docs/<category>/<id>.mdx` yields a sidebar entry and
 * its shot targets in the next capture run.
 *
 * See change: add-end-user-docs (design.md Decisions 3–4).
 */

export type Category =
  | "getting-started"
  | "sessions"
  | "chat"
  | "tools"
  | "flows-subagents"
  | "git"
  | "openspec-packages"
  | "mobile-sharing-settings";

/** Sidebar order and labels. Order is part of the spec. */
export const CATEGORIES: ReadonlyArray<{ id: Category; label: string }> = [
  { id: "getting-started", label: "Getting Started" },
  { id: "sessions", label: "Your Sessions" },
  { id: "chat", label: "Chat & Prompts" },
  { id: "tools", label: "Tools" },
  { id: "flows-subagents", label: "Flows & Subagents" },
  { id: "git", label: "Git & Workspaces" },
  { id: "openspec-packages", label: "OpenSpec & Packages" },
  { id: "mobile-sharing-settings", label: "Mobile, Sharing & Settings" },
];

export type ViewportId = "desktop" | "mobile";
export type ThemeId = "dark" | "light";
const VIEWPORTS: readonly ViewportId[] = ["desktop", "mobile"];
export const THEMES: readonly ThemeId[] = ["dark", "light"];

export type Loc =
  | { testid: string }
  /** Escape hatch for surfaces without a testid (e.g. xterm). Playwright selector syntax. */
  | { css: string }
  | { text: string; regex?: boolean; within?: string }
  /** First visible wins. */
  | { anyOf: Loc[] };

export type Step =
  /** Route; placeholders `{fixtureGit}`, `{fixtureBoard}`, `{folder:<abs>:<sub>}`. */
  | { goto: string }
  | { click: Loc }
  | { fill: Loc; text: string }
  /** Focus + keyboard.type (e.g. xterm). */
  | { type: Loc; text: string }
  | { press: string }
  | { waitFor: Loc }
  /** Element text matches `pattern` (regex source). */
  | { waitForText: Loc; pattern: string }
  /** Click `open` only when `ensureOpen` is not visible — never a blind toggle. */
  | { ensureOpen: Loc; open: Loc }
  | { scrollIntoView: Loc }
  /** Fixed settle delay in ms for paint after an interaction. */
  | { settle: number }
  /** Idempotent: write a fixed marker into a tracked fixture file. */
  | { dirty: string };

/**
 * Seed state a harness boots into (design D3). `default` = today's 5 sessions;
 * `first-run*` start empty; `plugin:<id>` carries boot-time env for one plugin.
 */
export type SeedProfile = "default" | "first-run" | "first-run-project" | `plugin:${string}`;

/** One captioned step of a walk (design D2): record `target`, then run `do`. */
export interface WalkStep {
  /** End-user caption; non-empty. Also rendered as a real `<li>`. */
  caption: string;
  /** The element the pointer moves to / the ring marks. */
  target: Loc;
  /** Interactions that perform the step; may be empty for an observation step. */
  do: Step[];
}

/** Animated walkthrough declared on a `view` target (design D2). */
export interface Walk {
  /** Harness profile; default `default`. */
  seed?: SeedProfile;
  steps: WalkStep[];
  /** Caption of the final outcome frame; required. */
  outcome: string;
}

export interface ShotTarget {
  /** Unique across the registry; output filename stem. */
  name: string;
  kind: "view" | "component" | "dialog";
  /** Page the target lives on (navigated first). */
  route: string;
  /** Required for component | dialog. */
  testid?: string;
  /** Required positive readiness — a dead route renders the empty shell. */
  ready: Loc;
  setup?: Step[];
  /** Required for dialog; runs after setup. */
  openVia?: Step[];
  /** Default: both. */
  viewports?: ViewportId[];
  /** Animated walk; `view` targets only. See change: add-public-docs-animated-tutorials. */
  walk?: Walk;
  /** Harness profile for a still target (a walk's own `seed` wins); default `default`. */
  seed?: SeedProfile;
  /** Inventory ids this target covers (routes, dialogs, settings, plugin pages, commands). */
  covers?: string[];
  /** Package directory name of the plugin that owns the surface (`flows-plugin`, never bare `flows`). */
  plugin?: string;
  /** Canvas test ids safe to record as a `data:` image; every other canvas becomes a placeholder. */
  safeCanvases?: string[];
}

export interface FeatureNode {
  id: string;
  title: string;
  category: Category;
  /** Source OpenSpec capabilities (provenance); non-empty, each must exist. */
  specs: string[];
  /** Non-technical one-liner. */
  blurb: string;
  shots: ShotTarget[];
  children?: FeatureNode[];
}

/** Internal/engineering capabilities that must never be documented. */
export const INTERNAL_CAPABILITIES: readonly string[] = [
  "ws-ping-pong",
  "meta-json-session-cache",
  "event-reducer-decomposition",
  "extension-rpc-dispatch",
  "bridge-heartbeat-watchdog",
  "server-startup-node-version-guard",
  "in-memory-event-buffer",
  "catch-all-event-forwarding",
  "spawn-register-watchdog",
];

export function isInternalCapability(spec: string): boolean {
  return INTERNAL_CAPABILITIES.includes(spec) || spec.endsWith("-decomposition");
}

export const FIXTURE_GIT = "/fixtures/sample-git";
const folder = (sub: string): string => `{folder:${FIXTURE_GIT}:${sub}}`;

const HEADER: Loc = { testid: "header-app-bar" };
const CARD: Loc = { testid: "session-card-desktop" };
const openFirstSession: Step[] = [{ click: CARD }];

export const REGISTRY: FeatureNode[] = [
  // ── Getting Started ────────────────────────────────────────────────────
  {
    id: "connect", title: "Find & connect to the dashboard", category: "getting-started",
    specs: ["mdns-discovery", "server-selector", "known-servers"],
    blurb: "Open the dashboard in your browser and pick the server to work with.", shots: [],
  },
  {
    id: "first-run", title: "First-run setup", category: "getting-started",
    specs: ["first-run-wizard", "landing-page-onboarding"],
    blurb: "A short guided setup the first time you open the dashboard.", shots: [],
  },
  {
    id: "desktop-app", title: "Desktop app", category: "getting-started",
    specs: ["electron-shell", "electron-auto-update"],
    blurb: "Run the dashboard as a native app that keeps itself up to date.", shots: [],
  },

  // ── Your Sessions ──────────────────────────────────────────────────────
  {
    id: "session-list", title: "Session list & grouping", category: "sessions",
    specs: ["session-listing", "session-grouping", "collapsible-groups"],
    blurb: "See every agent session at a glance, grouped by project folder.",
    shots: [
      { name: "sessions", kind: "view", route: "/", ready: CARD, viewports: ["desktop"] },
      { name: "session-list-mobile", kind: "view", route: "/", ready: HEADER, viewports: ["mobile"] },
    ],
  },
  {
    id: "status-selection", title: "Status & selection", category: "sessions",
    specs: ["session-card-status", "session-card-selection"],
    blurb: "Tell at a glance which sessions are working, idle, or waiting for you.", shots: [],
  },
  {
    id: "filter-search", title: "Filter & search", category: "sessions",
    specs: ["session-list-filters", "session-search"],
    blurb: "Find a session quickly by typing part of its name.",
    shots: [
      {
        name: "session-search", kind: "view", route: "/", ready: { testid: "session-search-input" },
        setup: [{ fill: { testid: "session-search-input" }, text: "store" }, { settle: 800 }],
        viewports: ["desktop"],
      },
    ],
  },
  {
    id: "rename-resume-fork", title: "Rename, resume & fork", category: "sessions",
    specs: ["session-rename", "session-resume", "fork-from-message"],
    blurb: "Give sessions memorable names, pick up where you left off, or branch a conversation.", shots: [],
  },
  {
    id: "folders", title: "Folders & pinned directories", category: "sessions",
    specs: ["folder-workspaces", "pinned-directories", "folder-action-bar"],
    blurb: "Pin the project folders you use most and start work from them.",
    shots: [
      {
        name: "workspace-folders", kind: "view", route: "/",
        ready: { testid: `folder-header-cluster-${FIXTURE_GIT}` }, viewports: ["desktop"],
      },
    ],
  },

  // ── Chat & Prompts ─────────────────────────────────────────────────────
  {
    id: "live-chat", title: "Live chat view", category: "chat",
    specs: ["chat-view", "chat-display-preferences"],
    blurb: "Follow what an agent is doing as it happens.",
    shots: [
      {
        name: "chat", kind: "view", route: "/", ready: { testid: "chat-scroll-container" },
        setup: [...openFirstSession, { settle: 1500 }], viewports: ["desktop"],
      },
    ],
  },
  {
    id: "rich-rendering", title: "Rich rendering", category: "chat",
    specs: ["markdown-rendering", "chat-math-rendering", "mermaid-diagram", "reasoning-display"],
    blurb: "Formatted text, formulas, diagrams and the agent's reasoning, rendered nicely.", shots: [],
  },
  {
    id: "images", title: "Images", category: "chat",
    specs: ["image-paste", "image-lightbox", "inline-image-tool-results"],
    blurb: "Paste images into a prompt and view images the agent produces.", shots: [],
  },
  {
    id: "sending-prompts", title: "Sending prompts", category: "chat",
    specs: ["mid-turn-prompt-queue", "optimistic-prompt", "command-autocomplete", "file-autocomplete"],
    blurb: "Write prompts with command and file suggestions, even while the agent is busy.",
    shots: [
      {
        name: "composer", kind: "view", route: "/", ready: { testid: "send-button" },
        setup: openFirstSession, viewports: ["desktop"],
      },
    ],
  },
  {
    id: "model-context", title: "Model & context", category: "chat",
    specs: ["model-selector", "context-usage-bar", "token-stats-bar"],
    blurb: "Choose the AI model and see how much of its memory a session uses.", shots: [],
  },
  {
    id: "interactive-dialogs", title: "Interactive dialogs", category: "chat",
    specs: ["interactive-ui-dialogs", "multiselect-dialog"],
    blurb: "Answer the agent's questions with buttons and checklists.", shots: [],
  },

  // ── Tools ──────────────────────────────────────────────────────────────
  {
    id: "terminal", title: "Terminal", category: "tools",
    specs: ["terminal-emulator", "terminal-viewer-tab", "inline-terminal"],
    blurb: "Run commands in a real terminal next to your code or inside a chat.",
    shots: [
      {
        name: "terminal", kind: "view", route: folder("editor"), ready: { css: ".xterm:visible .xterm-rows" },
        setup: [
          { click: { testid: "new-tab-menu-toggle" } },
          { click: { testid: "new-terminal-launch" } },
          { waitForText: { css: ".xterm:visible .xterm-rows" }, pattern: "/fixtures/sample-git\\s*#" },
          // Fixed prompt + no commit hashes: the container hostname and hashes differ per run.
          { type: { css: ".xterm:visible .xterm-screen" }, text: "PS1='sample-git $ ' && clear" },
          { press: "Enter" },
          { settle: 600 },
          { type: { css: ".xterm:visible .xterm-screen" }, text: "ls src && cat package.json" },
          { press: "Enter" },
          { settle: 2500 },
        ],
        viewports: ["desktop"],
      },
    ],
  },
  {
    id: "editor", title: "Editor", category: "tools",
    specs: ["internal-monaco-editor-pane", "editor-pane-chrome", "open-in-editor"],
    blurb: "Open and edit files in a built-in code editor beside the chat.",
    shots: [
      {
        name: "editor", kind: "view", route: folder("editor"), ready: { text: "session-store.ts" },
        setup: [
          { ensureOpen: { text: "README.md" }, open: { testid: "tree-toggle" } },
          { ensureOpen: { text: "session-store.ts" }, open: { text: "src" } },
          { click: { text: "session-store.ts" } },
          { settle: 1800 },
        ],
        viewports: ["desktop"],
      },
    ],
  },
  {
    id: "diff-viewer", title: "Diff viewer", category: "tools",
    specs: ["file-diff-view"],
    blurb: "See exactly which lines a change added or removed.", shots: [],
  },
  {
    id: "file-preview", title: "Files & previews", category: "tools",
    specs: ["filesystem-browser", "file-and-url-preview", "markdown-preview-view"],
    blurb: "Browse folders and preview files and web pages without leaving the dashboard.", shots: [],
  },

  // ── Flows & Subagents ──────────────────────────────────────────────────
  {
    id: "launch-flows", title: "Launch & manage flows", category: "flows-subagents",
    specs: ["flow-card-launcher", "flow-card-grid", "flow-controls"],
    blurb: "Start ready-made multi-agent workflows and keep them under control.",
    shots: [
      {
        name: "flow-settings", kind: "view", route: "/settings?tab=general", ready: { testid: "settings-content" },
        setup: [{ scrollIntoView: { text: "Flows", regex: true } }, { settle: 800 }],
        viewports: ["desktop"],
      },
    ],
  },
  {
    id: "inspect-flows", title: "Inspect flows", category: "flows-subagents",
    specs: ["flow-summary-view", "flow-agent-detail"],
    blurb: "Look inside a running flow to see what each agent did.", shots: [],
  },
  {
    id: "subagent-inspector", title: "Subagents", category: "flows-subagents",
    specs: ["subagent-live-timeline", "subagent-popout-view", "subagent-stop-control"],
    blurb: "Watch helper agents work, open them in their own window, or stop them.", shots: [],
  },
  {
    id: "automations", title: "Automations", category: "flows-subagents",
    specs: ["automation-content-view", "automation-trigger-registry", "automation-run-lifecycle"],
    blurb: "Start sessions automatically on a schedule or when a file appears.",
    shots: [
      {
        name: "automations", kind: "view", route: folder("automations"),
        ready: { text: "Create Automation", regex: true }, viewports: ["desktop"],
      },
    ],
  },
  {
    id: "goals", title: "Goals", category: "flows-subagents",
    specs: ["goals-folder-page"],
    blurb: "Set a goal with success criteria and let agents pursue it.",
    shots: [
      {
        name: "goals", kind: "view", route: folder("goals"),
        ready: { text: "New Goal|Pursuing", regex: true }, viewports: ["desktop"],
      },
    ],
  },

  // ── Git & Workspaces ───────────────────────────────────────────────────
  {
    id: "git-ops", title: "Branches, diffs & commits", category: "git",
    specs: ["git-context", "git-branch-selector", "git-operations-api"],
    blurb: "See and switch branches, review changes and commit them.",
    shots: [
      { name: "git-branch", kind: "view", route: "/", ready: { css: "[data-testid=git-branch-btn] >> nth=0" }, viewports: ["desktop"] },
      {
        name: "diff-commit", kind: "view", route: "/", ready: { testid: "commit-dialog" },
        setup: [{ click: { css: "[data-testid=group-commit-btn] >> nth=0" } }, { settle: 600 }],
        viewports: ["desktop"],
      },
      {
        name: "commit-dialog", kind: "dialog", route: "/", testid: "commit-dialog",
        ready: { css: "[data-testid=git-dirty-pill] >> nth=0" },
        openVia: [{ click: { css: "[data-testid=group-commit-btn] >> nth=0" } }, { waitFor: { testid: "commit-dialog" } }, { settle: 600 }],
        viewports: ["desktop"],
      },
    ],
  },
  {
    id: "worktrees", title: "Worktrees & workspaces", category: "git",
    specs: ["worktree-spawn-dialog", "split-editor-workspace"],
    blurb: "Work on several branches side by side without them getting in each other's way.", shots: [],
  },

  // ── OpenSpec & Packages ────────────────────────────────────────────────
  {
    id: "openspec", title: "OpenSpec view & tasks", category: "openspec-packages",
    specs: ["openspec-card-section", "openspec-task-toggle", "specs-browser", "openspec-archive-browser"],
    blurb: "Plan work as change proposals and track their tasks on a board.",
    shots: [
      { name: "openspec", kind: "component", route: folder("openspec"), testid: "openspec-board", ready: { testid: "openspec-board" }, viewports: ["desktop"] },
      { name: "specs-browser", kind: "component", route: folder("openspec/specs"), testid: "specs-browser", ready: { testid: "specs-browser" }, viewports: ["desktop"] },
      { name: "openspec-archive", kind: "component", route: folder("openspec/archive"), testid: "archive-browser", ready: { testid: "archive-browser" }, viewports: ["desktop"] },
    ],
  },
  {
    id: "packages", title: "Packages", category: "openspec-packages",
    specs: ["package-management", "package-search", "package-install", "package-update", "package-remove"],
    blurb: "Find, install, update and remove add-ons for pi.",
    shots: [
      { name: "packages", kind: "component", route: "/settings?tab=packages", testid: "settings-content", ready: { testid: "settings-content" }, viewports: ["desktop"] },
    ],
  },
  {
    id: "pi-resources", title: "Pi resources", category: "openspec-packages",
    specs: ["pi-resources-view"],
    blurb: "See the skills, prompts and extensions available in a folder.",
    shots: [
      // /pi-resources redirects to the folder's Directory Settings ▸ Add-ons dialog.
      { name: "pi-resources", kind: "view", route: folder("settings/add-ons"), ready: { text: "Add-ons in this folder" }, viewports: ["desktop"] },
    ],
  },
  {
    id: "knowledge-base", title: "Knowledge base", category: "openspec-packages",
    specs: ["kb-plugin-folder-section", "kb-plugin-search", "kb-plugin-settings"],
    blurb: "A searchable index of a folder's documentation.",
    shots: [
      {
        name: "knowledge-base", kind: "view", route: folder("kb"),
        ready: { anyOf: [{ testid: "kb-dbpath" }, { testid: "kb-create-config" }, { testid: "kb-config-origin" }, { testid: "kb-bootstrap-note" }] },
        viewports: ["desktop"],
      },
    ],
  },

  // ── Mobile, Sharing & Settings ─────────────────────────────────────────
  {
    id: "mobile-pwa", title: "Mobile & PWA", category: "mobile-sharing-settings",
    specs: ["mobile-resilience", "pwa-install-prompt", "pwa-manifest"],
    blurb: "Use the dashboard on your phone and install it like an app.",
    shots: [{ name: "mobile-drawer", kind: "view", route: "/", ready: HEADER, viewports: ["mobile"] }],
  },
  {
    id: "share-remotely", title: "Share remotely", category: "mobile-sharing-settings",
    specs: ["qr-code-dialog", "zrok-tunnel", "zrok-install-guide", "trusted-networks"],
    blurb: "Reach your dashboard from anywhere and pair a phone with a QR code.",
    shots: [
      { name: "tunnel-qr", kind: "component", route: "/settings?tab=access", testid: "settings-content", ready: { testid: "settings-content" } },
    ],
  },
  {
    id: "settings-themes", title: "Settings & themes", category: "mobile-sharing-settings",
    specs: ["settings-panel", "theme-system", "theme-gallery", "global-preferences"],
    blurb: "Make the dashboard look and behave the way you like.",
    shots: [
      { name: "extras-settings", kind: "component", route: "/settings?tab=general", testid: "settings-content", ready: { testid: "settings-content" }, viewports: ["desktop"] },
    ],
  },
  {
    id: "providers-health", title: "Providers & health", category: "mobile-sharing-settings",
    specs: ["provider-auth-ui", "provider-connection-test", "doctor-diagnostic"],
    blurb: "Sign in to AI providers, test the connection, and diagnose problems.",
    shots: [
      { name: "settings-providers", kind: "component", route: "/settings?tab=providers", testid: "settings-content", ready: { testid: "settings-content" }, viewports: ["desktop"] },
      { name: "settings-models", kind: "component", route: "/settings?tab=models", testid: "settings-content", ready: { testid: "settings-content" }, viewports: ["desktop"] },
    ],
  },
];

export interface PageEntry {
  id: string;
  title: string;
  category: Category;
  /** Content path relative to src/content/docs, without extension. */
  slug: string;
}

export interface CaptureVariant {
  target: ShotTarget;
  feature: string;
  theme: ThemeId;
  viewport: ViewportId;
  /** Path relative to public/screenshots. */
  file: string;
}

export function shotFile(target: ShotTarget, theme: ThemeId, viewport: ViewportId): string {
  const sub = target.kind === "view" ? "" : "cutouts/";
  return `${viewport}-${theme}/${sub}${target.name}.png`;
}

export function targetViewports(target: ShotTarget): ViewportId[] {
  return target.viewports ?? [...VIEWPORTS];
}

/** Flatten the tree into the page list and the capture variant list. */
export function flattenRegistry(registry: FeatureNode[] = REGISTRY): {
  pages: PageEntry[];
  targets: CaptureVariant[];
} {
  const pages: PageEntry[] = [];
  const targets: CaptureVariant[] = [];
  const order = new Map(CATEGORIES.map((c, i) => [c.id, i]));
  const sorted = [...registry].sort((a, b) => (order.get(a.category) ?? 99) - (order.get(b.category) ?? 99));
  const visit = (node: FeatureNode, main: FeatureNode): void => {
    for (const target of node.shots) {
      for (const theme of THEMES) {
        for (const viewport of targetViewports(target)) {
          targets.push({ target, feature: main.id, theme, viewport, file: shotFile(target, theme, viewport) });
        }
      }
    }
    for (const child of node.children ?? []) visit(child, main);
  };
  for (const node of sorted) {
    pages.push({ id: node.id, title: node.title, category: node.category, slug: `${node.category}/${node.id}` });
    visit(node, node);
  }
  return { pages, targets };
}

/** Find a shot target by name anywhere in the tree. */
export function findTarget(name: string, registry: FeatureNode[] = REGISTRY): ShotTarget | undefined {
  const walk = (nodes: FeatureNode[]): ShotTarget | undefined => {
    for (const n of nodes) {
      const hit = n.shots.find((s) => s.name === name) ?? walk(n.children ?? []);
      if (hit) return hit;
    }
    return undefined;
  };
  return walk(registry);
}
