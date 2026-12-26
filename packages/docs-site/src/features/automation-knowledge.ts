/**
 * Registry fragment: automation-knowledge. One author edits this file only (parallel authoring).
 * Each entry also needs its page `src/content/docs/<category>/<id>.mdx`.
 * See change: add-public-docs-animated-tutorials (task 8.1).
 */
import type { FeatureNode, Step } from "../docs-registry.ts";
import { FIXTURE_GIT, folder } from "./shared.ts";

/** Open the "…" actions menu of the fixture folder card in the sidebar. */
const OPEN_FOLDER_MENU: Step[] = [
  { click: { css: `[data-testid="folder-actions-menu-${FIXTURE_GIT}"] >> nth=0` } },
  { waitFor: { testid: `folder-actions-menu-panel-${FIXTURE_GIT}` } },
];
const FOLDER_MENU_READY = { testid: `folder-actions-menu-${FIXTURE_GIT}` };

export const FEATURES: FeatureNode[] = [
  {
    id: "folder-tiles", title: "Folder tiles & the create menu", category: "flows-subagents",
    specs: ["automation-folder-scope-contribution", "kb-plugin-folder-section", "goals-folder-page"],
    blurb: "Every folder shows tiles for automations, goals, knowledge base and more, plus a menu to create new things.",
    shots: [
      { name: "folder-tiles-overview", kind: "component", route: "/", testid: `folder-body-${FIXTURE_GIT}`, ready: { testid: "folder-goals-section" }, viewports: ["desktop"] },
      {
        name: "folder-tiles-create-menu", kind: "component", route: "/", testid: `folder-actions-menu-panel-${FIXTURE_GIT}`, ready: FOLDER_MENU_READY,
        setup: [...OPEN_FOLDER_MENU, { settle: 600 }], viewports: ["desktop"],
      },
    ],
  },
  {
    id: "goal-details", title: "Goal details & creating goals", category: "flows-subagents",
    specs: ["goal-authoring", "goal-detail-stats", "goals-folder-page"],
    blurb: "Create a goal with criteria and a budget, then follow its progress, verdicts and linked sessions.",
    shots: [
      {
        name: "goal-details-new", kind: "dialog", route: folder("goals"), testid: "goal-create-dialog", ready: { testid: "goals-board-page" },
        openVia: [{ click: { testid: "goals-board-new" } }, { waitFor: { testid: "goal-create-dialog" } }, { settle: 500 }],
        viewports: ["desktop"], plugin: "goal-plugin", covers: ["dialog:CreateGoalDialog"],
      },
      {
        name: "goal-details-page", kind: "view", route: folder("goals"), ready: { testid: "goal-detail-page" },
        setup: [{ click: { css: "[data-testid=goal-card-open] >> nth=0" } }, { settle: 600 }],
        viewports: ["desktop"], plugin: "goal-plugin", covers: ["route:/folder/:encodedCwd/goals/:goalId"],
      },
    ],
  },
  {
    id: "create-automation", title: "Create an automation", category: "flows-subagents",
    specs: ["automation-trigger-registry", "automation-cron-parsing", "automation-action-registry"],
    blurb: "Fill in one form to run a prompt on a schedule, in this folder or everywhere.",
    shots: [
      {
        name: "create-automation-form", kind: "dialog", route: folder("automations"), testid: "automation-draft", ready: { testid: "automation-board" },
        openVia: [{ click: { testid: "automation-create-btn" } }, { waitFor: { testid: "automation-draft" } }, { settle: 500 }],
        viewports: ["desktop"], plugin: "automation-plugin",
      },
    ],
  },
  {
    id: "agent-teams", title: "Agent teams", category: "flows-subagents",
    specs: ["agent-teams-templates", "agent-teams-team-view", "team-app"],
    blurb: "Start a team of cooperating agents from a template, or enable a team for a folder.",
    shots: [
      {
        name: "agent-teams-start-dialog", kind: "dialog", route: "/", testid: "start-team-dialog", ready: FOLDER_MENU_READY,
        openVia: [...OPEN_FOLDER_MENU, { click: { testid: "folder-menu-item-agent-teams-start" } }, { waitFor: { testid: "start-team-dialog" } }, { settle: 1000 }],
        viewports: ["desktop"], plugin: "agent-teams-plugin", covers: ["dialog:StartTeamDialog"],
      },
      {
        name: "agent-teams-enable-dialog", kind: "dialog", route: "/", testid: "team-project-dialog", ready: FOLDER_MENU_READY,
        openVia: [...OPEN_FOLDER_MENU, { click: { testid: "folder-menu-item-team-enable" } }, { waitFor: { testid: "team-project-dialog" } }, { settle: 800 }],
        viewports: ["desktop"], covers: ["dialog:TeamProjectDialog"],
      },
    ],
  },
  {
    id: "flow-subagent-settings", title: "Flow & subagent settings", category: "flows-subagents",
    specs: ["flows-plugin", "flows-edit-mode-settings", "subagents-plugin-state"],
    blurb: "Switch flow editing on, and decide how many subagents run at once and what they inherit.",
    shots: [
      {
        name: "flow-subagent-settings-flows", kind: "view", route: "/settings/plugins/flows", ready: { testid: "settings-content" },
        viewports: ["desktop"], plugin: "flows-plugin", covers: ["plugin-page:flows-plugin"],
      },
      {
        name: "flow-subagent-settings-subagents", kind: "view", route: "/settings/plugins/subagents", ready: { testid: "settings-content" },
        viewports: ["desktop"], plugin: "subagents-plugin", covers: ["plugin-page:subagents-plugin"],
      },
    ],
  },
  {
    id: "kb-sources", title: "Knowledge base sources & trust", category: "openspec-packages",
    specs: ["kb-source-resolution", "kb-plugin-settings"],
    blurb: "Add folders, git repositories or web addresses to the index, and approve remote ones before they are fetched.",
    shots: [
      {
        // The add form lives in the page's "Add source" dialog (redesign-kb-folder-page-and-stale-resolver).
        name: "kb-sources-git-form", kind: "view", route: folder("kb"), ready: { testid: "kb-source-add-form" },
        setup: [
          { click: { testid: "kb-source-add-open" } },
          { waitFor: { testid: "kb-source-add-dialog" } },
          { click: { testid: "kb-source-kind-git" } },
          { settle: 400 },
        ],
        viewports: ["desktop"], plugin: "kb-plugin",
      },
      {
        name: "kb-sources-trust-dialog", kind: "dialog", route: folder("kb"), testid: "kb-trust-dialog", ready: { testid: "kb-settings-page" },
        openVia: [
          { click: { testid: "kb-source-add-open" } },
          { waitFor: { testid: "kb-source-add-dialog" } },
          { click: { testid: "kb-source-kind-git" } },
          { fill: { testid: "kb-source-input" }, text: "https://github.com/example/docs.git" },
          { click: { testid: "kb-source-add" } },
          { waitFor: { testid: "kb-trust-dialog" } },
          { settle: 500 },
        ],
        viewports: ["desktop"], plugin: "kb-plugin", covers: ["dialog:KbTrustDialog"],
      },
    ],
  },
  {
    id: "code-graph", title: "Code graph", category: "openspec-packages",
    specs: ["codegraph-code-plane"],
    blurb: "A searchable map of your code that agents use to answer where things are defined and who calls them.",
    shots: [
      {
        name: "code-graph-folder", kind: "view", route: folder("codegraph"), ready: { testid: "codegraph-folder-page" },
        viewports: ["desktop"], plugin: "codegraph-plugin", covers: ["route:/folder/:encodedCwd/codegraph", "plugin-page:codegraph-plugin"],
      },
      { name: "code-graph-settings", kind: "view", route: "/settings/plugins/codegraph", ready: { testid: "settings-content" }, viewports: ["desktop"], plugin: "codegraph-plugin" },
    ],
  },
  {
    id: "mcp-servers", title: "MCP servers", category: "openspec-packages",
    specs: ["mcp-client-folder-section", "mcp-client-config", "mcp-client-settings"],
    blurb: "Connect extra tool servers to your agents, for every folder or just one.",
    shots: [
      {
        name: "mcp-servers-folder", kind: "view", route: "/", ready: { testid: "mcp-folder-page" },
        setup: [{ click: { css: "[data-testid=mcp-folder-pill] >> nth=0" } }, { settle: 800 }],
        viewports: ["desktop"], plugin: "mcp-client-plugin", covers: ["route:/folder/:encodedCwd/mcp", "plugin-page:mcp-client-plugin"],
      },
      {
        name: "mcp-servers-add", kind: "view", route: "/", ready: { testid: "mcp-editor-name" },
        setup: [
          { click: { css: "[data-testid=mcp-folder-pill] >> nth=0" } },
          { click: { anyOf: [{ testid: "mcp-empty-add" }, { testid: "mcp-add-server" }] } },
          { settle: 800 },
        ],
        viewports: ["desktop"], plugin: "mcp-client-plugin",
      },
    ],
  },
  {
    id: "skill-atlas", title: "Skill atlas", category: "openspec-packages",
    specs: ["skill-atlas"],
    blurb: "See how your skills relate to each other as a graph, a set of cards or a list of links.",
    shots: [
      {
        name: "skill-atlas-folder", kind: "view", route: folder("atlas"), ready: { testid: "skill-atlas-page" },
        viewports: ["desktop"], plugin: "skill-atlas-plugin",
        covers: ["route:/folder/:encodedCwd/atlas/*?", "plugin-page:skill-atlas-plugin"],
      },
      {
        name: "skill-atlas-entry", kind: "component", route: "/settings/library/skills", testid: "skill-atlas-summary",
        ready: { testid: "skill-atlas-summary" }, viewports: ["desktop"], plugin: "skill-atlas-plugin",
      },
      {
        name: "skill-atlas-global", kind: "view", route: "/atlas", ready: { testid: "skill-atlas-page" },
        viewports: ["desktop"], plugin: "skill-atlas-plugin", covers: ["route:/atlas/*?"],
      },
    ],
  },
  {
    id: "self-improvement-memory", title: "Self-improvement memory", category: "openspec-packages",
    specs: ["self-improvement-memory", "self-improvement-memory-plugin", "self-improvement-observation"],
    blurb: "Keeps the notes agents leave when they change their own instructions, and shows which of those fixes worked.",
    shots: [
      {
        name: "self-improvement-memory-problems", kind: "view", route: folder("sim"), ready: { testid: "sim-page" },
        viewports: ["desktop"], plugin: "sim-plugin", covers: ["route:/folder/:encodedCwd/sim", "plugin-page:sim-plugin"],
      },
      {
        name: "self-improvement-memory-settings", kind: "view", route: folder("sim"), ready: { testid: "sim-page" },
        setup: [{ click: { testid: "sim-settings-open" } }, { settle: 500 }], viewports: ["desktop"], plugin: "sim-plugin",
      },
    ],
  },
];
