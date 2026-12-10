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

import { WAVE2 } from "./features/index.ts";
// Value imports use the explicit `.ts` extension: `capture/run.mjs` loads this file under plain node.
import { CARD, FIXTURE_GIT, folder, HEADER, openFirstSession } from "./features/shared.ts";
import { framePath } from "./frames-manifest.ts";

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
  /** Optional `timeout` (ms) for slow transitions such as a session spawn; default 8 s. */
  | { waitFor: Loc; timeout?: number }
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
interface WalkStep {
  /** End-user caption; non-empty. Also rendered as a real `<li>`. */
  caption: string;
  /** The element the pointer moves to / the ring marks. */
  target: Loc;
  /** Interactions that perform the step; may be empty for an observation step. */
  do: Step[];
}

/** Animated walkthrough declared on a `view` target (design D2). */
interface Walk {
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

export { FIXTURE_GIT };

// ── Wave-1 walk building blocks (change: add-public-docs-animated-tutorials, D15) ──
/** The "Workspace" pill inside the folder actions menu (its own test id is passed down as a call argument). */
const WORKSPACE_MENU_BUTTON: Loc = { css: `[data-testid="folder-actions-menu-panel-${FIXTURE_GIT}"] button:has-text("Workspace")` };
/** A new session registers over the bridge; in a fresh non-git folder that takes well over the default 8 s. */
const SPAWN_WAIT_MS = 45_000;
const COMPOSER_TEXT: Loc = { css: "[data-testid=composer-input-row] textarea" };
const START_SESSION_STEP = {
  caption: "Start a new session in your project folder",
  target: { testid: "folder-spawn-session-btn" } as Loc,
  do: [{ click: { testid: "folder-spawn-session-btn" } }, { waitFor: { testid: "composer-card" }, timeout: SPAWN_WAIT_MS }, { settle: 600 }] as Step[],
};
const CHAT_LOG: Loc = { testid: "chat-scroll-container" };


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
    blurb: "A short guided setup the first time you open the dashboard.",
    shots: [
      {
        name: "first-run-pick-model", kind: "view", route: "/", ready: { testid: "setup-model" }, viewports: ["desktop"], covers: ["route:/setup"],
        walk: {
          seed: "first-run",
          steps: [
            {
              caption: "Open the model list to choose the model new sessions start with",
              target: { testid: "model-selector-button" },
              do: [{ click: { testid: "model-selector-button" } }, { waitFor: { testid: "model-dropdown" } }, { settle: 500 }],
            },
            {
              caption: "Pick a model from the list",
              target: { css: "[data-testid=model-row] >> nth=0" },
              do: [{ click: { css: "[data-testid=model-row] >> nth=0" } }, { waitFor: { testid: "setup-model-picked" } }, { settle: 500 }],
            },
            {
              caption: "Press Continue",
              target: { testid: "setup-continue" },
              do: [{ click: { testid: "setup-continue" } }, { waitFor: { testid: "setup-folder" } }, { settle: 600 }],
            },
          ],
          outcome: "Your default model is saved. The next step is choosing a project folder.",
        },
      },
      {
        name: "first-run-add-folder", kind: "view", route: "/?setup=folder", ready: { testid: "setup-folder" }, viewports: ["desktop"],
        walk: {
          seed: "first-run",
          steps: [
            {
              caption: "Press Choose folder to pick the project you want to work on",
              target: { testid: "setup-choose-folder" },
              do: [{ click: { testid: "setup-choose-folder" } }, { waitFor: { testid: "pin-directory-dialog" } }, { settle: 800 }],
            },
            {
              caption: "Type the folder's location, or browse to it",
              target: { css: "[data-testid=pin-directory-dialog] input >> nth=0" },
              do: [{ fill: { css: "[data-testid=pin-directory-dialog] input >> nth=0" }, text: "/fixtures/sample-git/" }, { settle: 800 }],
            },
            {
              caption: "Press Select",
              target: { text: "Select", within: "pin-directory-dialog" },
              do: [{ click: { text: "Select", within: "pin-directory-dialog" } }, { waitForText: { testid: "setup-folder-path" }, pattern: "sample-git" }, { settle: 500 }],
            },
            {
              caption: "Press Add folder",
              target: { testid: "setup-add-folder" },
              do: [{ click: { testid: "setup-add-folder" } }, { waitFor: { testid: "setup-allowed" } }, { settle: 600 }],
            },
          ],
          outcome: "The folder is added as a working folder. Setup moves on to starting your first session.",
        },
      },
      {
        name: "first-run-start-session", kind: "view", route: "/?setup=ready", ready: { testid: "setup-start" }, viewports: ["desktop"],
        walk: {
          seed: "first-run-project",
          steps: [
            { caption: "Check the summary: provider, default model and folder", target: { testid: "setup-summary" }, do: [] },
            {
              caption: "Press Start your first session",
              target: { testid: "setup-start" },
              do: [{ click: { testid: "setup-start" } }, { waitFor: { testid: "composer-card" }, timeout: SPAWN_WAIT_MS }, { settle: 600 }],
            },
          ],
          outcome: "Your first session is open and ready for your message.",
        },
      },
    ],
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
      {
        name: "workspace-pin-folder", kind: "view", route: "/", ready: { testid: "dashboard-add-folder-btn" }, viewports: ["desktop"],
        walk: {
          steps: [
            {
              caption: "Press Add Folder",
              target: { testid: "dashboard-add-folder-btn" },
              do: [{ click: { testid: "dashboard-add-folder-btn" } }, { waitFor: { testid: "add-folders-dialog" } }, { settle: 600 }],
            },
            {
              caption: "Type or browse to the folder you want to pin",
              target: { css: "[data-testid=add-folders-dialog] input >> nth=0" },
              do: [
                { fill: { css: "[data-testid=add-folders-dialog] input >> nth=0" }, text: "/fixtures/openspec-board/" },
                { waitForText: { testid: "add-folders-status-path" }, pattern: "openspec-board" },
              ],
            },
            {
              caption: "Press the add button to pin it",
              target: { testid: "add-folders-commit" },
              do: [{ click: { testid: "add-folders-commit" } }, { waitFor: { testid: "folder-body-/fixtures/openspec-board" } }, { settle: 600 }],
            },
          ],
          outcome: "The folder now appears in your list, ready for new sessions.",
        },
      },
      {
        name: "workspace-group-folders", kind: "view", route: "/", ready: { testid: `folder-actions-menu-${FIXTURE_GIT}` }, viewports: ["desktop"],
        walk: {
          steps: [
            {
              caption: "Open the folder's menu",
              target: { testid: `folder-actions-menu-${FIXTURE_GIT}` },
              do: [{ click: { testid: `folder-actions-menu-${FIXTURE_GIT}` } }, { waitFor: { testid: `folder-actions-menu-panel-${FIXTURE_GIT}` } }],
            },
            {
              caption: "Choose Workspace in the menu",
              target: WORKSPACE_MENU_BUTTON,
              do: [{ click: WORKSPACE_MENU_BUTTON }, { waitFor: { testid: "add-to-workspace-new" } }],
            },
            {
              caption: "Pick New workspace",
              target: { testid: "add-to-workspace-new" },
              do: [{ click: { testid: "add-to-workspace-new" } }, { waitFor: { testid: "new-workspace-input" } }],
            },
            {
              caption: "Give the workspace a name",
              target: { testid: "new-workspace-input" },
              do: [{ fill: { testid: "new-workspace-input" }, text: "Client work" }],
            },
            {
              caption: "Press Create",
              target: { testid: "new-workspace-create" },
              do: [{ click: { testid: "new-workspace-create" } }, { waitFor: { css: "[data-testid^=workspace-header-]" } }, { settle: 600 }],
            },
          ],
          outcome: "The folder now sits inside your new workspace. Drag folders to reorder them.",
        },
      },
      {
        name: "workspace-open-folder-home", kind: "view", route: "/", ready: { testid: `folder-home-row-${FIXTURE_GIT}` }, viewports: ["desktop"],
        walk: {
          steps: [
            {
              caption: "Click the folder's name to open its home",
              target: { testid: `folder-home-row-${FIXTURE_GIT}` },
              do: [{ click: { testid: `folder-home-row-${FIXTURE_GIT}` } }, { waitFor: { testid: "directory-home" } }, { settle: 800 }],
            },
            { caption: "See the folder's sessions, files and settings in one place", target: { testid: "directory-home" }, do: [] },
          ],
          outcome: "The folder home gathers everything about this project.",
        },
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
      {
        name: "steer-vs-followup", kind: "view", route: "/", ready: { testid: "send-button" },
        setup: [...openFirstSession, { click: { css: "button[aria-label^='Delivery mode']" } }, { settle: 400 }], viewports: ["desktop"],
      },
      {
        name: "chat-send-prompt", kind: "view", route: "/", ready: { testid: "folder-spawn-session-btn" }, viewports: ["desktop"],
        walk: {
          steps: [
            START_SESSION_STEP,
            {
              caption: "Type your question in the message box",
              target: { testid: "composer-input-row" },
              do: [{ fill: COMPOSER_TEXT, text: "Summarize this repo [[faux:docs-chat-reply]]" }, { settle: 300 }],
            },
            {
              caption: "Press Send",
              target: { testid: "send-button" },
              do: [{ click: { testid: "send-button" } }, { waitForText: CHAT_LOG, pattern: "small TypeScript project" }, { settle: 1200 }],
            },
          ],
          outcome: "The agent's answer appears in the chat.",
        },
      },
      {
        name: "chat-slash-commands", kind: "view", route: "/", ready: { testid: "folder-spawn-session-btn" }, viewports: ["desktop"],
        walk: {
          steps: [
            START_SESSION_STEP,
            {
              caption: "Type a slash to see the commands you can use",
              target: { testid: "composer-input-row" },
              do: [{ fill: COMPOSER_TEXT, text: "/" }, { waitFor: { testid: "command-dropdown" } }, { settle: 400 }],
            },
            {
              caption: "Keep typing to narrow the list",
              target: { testid: "command-dropdown" },
              do: [{ fill: COMPOSER_TEXT, text: "/mod" }, { settle: 400 }],
            },
          ],
          outcome: "Press Enter to pick the highlighted command.",
        },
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
    blurb: "Answer the agent's questions with buttons and checklists.",
    shots: [
      {
        name: "chat-answer-question", kind: "view", route: "/", ready: { testid: "folder-spawn-session-btn" }, viewports: ["desktop"],
        walk: {
          steps: [
            START_SESSION_STEP,
            {
              caption: "Send a request the agent needs more detail for",
              target: { testid: "composer-input-row" },
              do: [{ fill: COMPOSER_TEXT, text: "Set up tests for this project [[faux:docs-ask-question]]" }, { settle: 300 }],
            },
            {
              caption: "Press Send and wait for the question",
              target: { testid: "send-button" },
              do: [{ click: { testid: "send-button" } }, { waitFor: { css: "[data-pending-ask]" } }, { settle: 600 }],
            },
            {
              caption: "Pick your answer",
              target: { css: "[data-pending-ask] >> text=Vitest" },
              do: [{ click: { css: "[data-pending-ask] >> text=Vitest" } }, { waitForText: CHAT_LOG, pattern: "set up the tests with Vitest" }, { settle: 1200 }],
            },
          ],
          outcome: "The agent carries on with your answer.",
        },
      },
    ],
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
        name: "editor", covers: ["route:/folder/:encodedCwd/editor"], kind: "view", route: folder("editor"), ready: { text: "session-store.ts" },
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
        name: "flow-settings", kind: "view", route: "/settings/plugins/flows", ready: { text: "Multi-agent workflows", regex: true },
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
        name: "automations", covers: ["plugin-page:automation-plugin", "route:/folder/:encodedCwd/automations"], kind: "view", route: folder("automations"),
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
        name: "goals", covers: ["plugin-page:goal-plugin", "route:/folder/:encodedCwd/goals"], kind: "view", route: folder("goals"),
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
        name: "commit-dialog", covers: ["dialog:CommitDialog"], kind: "dialog", route: "/", testid: "commit-dialog",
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
      { name: "openspec", covers: ["route:/folder/:encodedCwd/openspec"], kind: "component", route: folder("openspec"), testid: "openspec-board", ready: { testid: "openspec-board" }, viewports: ["desktop"] },
      { name: "specs-browser", covers: ["route:/folder/:encodedCwd/openspec/specs"], kind: "component", route: folder("openspec/specs"), testid: "specs-browser", ready: { testid: "specs-browser" }, viewports: ["desktop"] },
      { name: "openspec-archive", covers: ["route:/folder/:encodedCwd/openspec/archive", "route:/folder/:encodedCwd/openspec/archive/:entry"], kind: "component", route: folder("openspec/archive"), testid: "archive-browser", ready: { testid: "archive-browser" }, viewports: ["desktop"] },
    ],
  },
  {
    id: "packages", title: "Packages", category: "openspec-packages",
    specs: ["package-management", "package-search", "package-install", "package-update", "package-remove"],
    blurb: "Find, install, update and remove add-ons for pi.",
    shots: [
      { name: "packages", kind: "component", route: "/settings/add-ons", testid: "settings-overlay", ready: { text: "Plugins, extensions, skills and packages that add to pi or this dashboard." }, viewports: ["desktop"] },
    ],
  },
  {
    id: "pi-resources", title: "Pi resources", category: "openspec-packages",
    specs: ["pi-resources-view"],
    blurb: "See the skills, prompts and extensions available in a folder.",
    shots: [
      // /pi-resources redirects to the folder's Directory Settings ▸ Add-ons dialog.
      { name: "pi-resources", covers: ["route:/folder/:encodedCwd/pi-resources", "route:/folder/:encodedCwd/settings/:page?", "route:/folder/:encodedCwd/settings/:page?/:sub?"], kind: "view", route: folder("settings/add-ons"), ready: { text: "Add-ons in this folder" }, viewports: ["desktop"] },
    ],
  },
  {
    id: "knowledge-base", title: "Knowledge base", category: "openspec-packages",
    specs: ["kb-plugin-folder-section", "kb-plugin-search", "kb-plugin-settings"],
    blurb: "A searchable index of a folder's documentation.",
    shots: [
      {
        // Folder settings › Add-on settings › Knowledge base (the old /kb overlay is a replace-redirect).
        name: "knowledge-base", covers: ["plugin-page:kb-plugin", "route:/folder/:encodedCwd/kb"], kind: "view", route: folder("settings/addon/kb"),
        ready: { testid: "kb-settings-page" },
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
      { name: "tunnel-qr", kind: "component", route: "/settings/remote-access", testid: "settings-overlay", ready: { text: "Set up remote access" }, viewports: ["desktop"] },
    ],
  },
  {
    id: "settings-themes", title: "Settings & themes", category: "mobile-sharing-settings",
    specs: ["settings-panel", "theme-system", "theme-gallery", "global-preferences"],
    blurb: "Make the dashboard look and behave the way you like.",
    shots: [
      { name: "extras-settings", covers: ["settings:general"], kind: "component", route: "/settings/appearance", testid: "settings-overlay", ready: { text: "How the dashboard looks and what it is called on your home screen." }, viewports: ["desktop"] },
      {
        name: "theme-switch", kind: "view", route: "/", ready: { testid: "theme-picker-trigger" },
        setup: [{ click: { testid: "theme-picker-trigger" } }, { waitFor: { testid: "theme-picker-dropdown" } }, { settle: 400 }], viewports: ["desktop"],
      },
    ],
  },
  {
    id: "providers-health", title: "Providers & health", category: "mobile-sharing-settings",
    specs: ["provider-auth-ui", "provider-connection-test", "doctor-diagnostic"],
    blurb: "Sign in to AI providers, test the connection, and diagnose problems.",
    shots: [
      { name: "settings-providers", covers: ["settings:providers"], kind: "component", route: "/settings/providers", testid: "settings-overlay", ready: { testid: "add-provider-button" }, viewports: ["desktop"] },
      { name: "settings-models", kind: "component", route: "/settings/default-model", testid: "settings-overlay", ready: { text: "The model pi uses unless something asks for a specific one." }, viewports: ["desktop"] },
      {
        name: "connect-provider", covers: ["dialog:ProviderAddDialog", "dialog:SearchableSelectDialog"], kind: "view", route: "/settings/providers", ready: { testid: "add-provider-button" },
        setup: [{ click: { testid: "add-provider-button" } }, { settle: 600 }], viewports: ["desktop"],
      },
    ],
  },
  // Wave 2: the rest of the user-facing inventory, one fragment per area (src/features/).
  ...WAVE2,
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
  /** First frame of the target, relative to `frames/` (see `framePath`). */
  file: string;
}


function targetViewports(target: ShotTarget): ViewportId[] {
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
          targets.push({ target, feature: main.id, theme, viewport, file: framePath(target.name, viewport, theme, 1) });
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
