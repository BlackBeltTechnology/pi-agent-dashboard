/**
 * Registry fragment: extensions-openspec. One author edits this file only (parallel authoring).
 * Each entry also needs its page `src/content/docs/<category>/<id>.mdx`.
 * See change: add-public-docs-animated-tutorials (task 8.1).
 */
import type { FeatureNode, Step } from "../docs-registry.ts";
import { folder } from "./shared.ts";

const ADDONS = "/settings/add-ons";
const OPEN_DISCOVER: Step[] = [
  { click: { testid: "addons-tab-discover" } },
  { waitFor: { testid: "addons-discover-tab" } },
  { settle: 1200 },
];
/** A board card that has all four artifacts and a finished task list (fixture change). */
const CARD = '[data-testid="board-card-redesign-openspec-board"]';

export const FEATURES: FeatureNode[] = [
  {
    id: "addons-discover", title: "Discover, install & check add-ons", category: "openspec-packages",
    specs: ["addons-hub", "package-search", "package-install", "bundled-recommended-extensions", "addons-issues"],
    blurb: "Browse the recommended add-ons, install one from a source you type, and see which ones need attention.",
    shots: [
      {
        name: "addons-discover", kind: "view", route: ADDONS, ready: { testid: "addons-tabs" },
        setup: OPEN_DISCOVER, viewports: ["desktop"], covers: ["settings:add-ons"],
      },
      {
        name: "addons-install-confirm", kind: "dialog", route: ADDONS, testid: "package-install-confirm-dialog", ready: { testid: "addons-tabs" },
        openVia: [
          ...OPEN_DISCOVER,
          { click: { testid: "url-install-toggle" } },
          { fill: { testid: "package-url-input" }, text: "npm:@acme/pi-demo-tools" },
          { click: { testid: "url-submit" } },
          { waitFor: { testid: "package-install-confirm-dialog" } },
          { settle: 500 },
        ],
        viewports: ["desktop"], covers: ["dialog:PackageInstallConfirmDialog"],
      },
      {
        // See change: addons-package-details-dialog — a Browse row opens the package details form.
        name: "addons-package-details", kind: "dialog", route: ADDONS, testid: "package-details-dialog", ready: { testid: "addons-tabs" },
        openVia: [
          ...OPEN_DISCOVER,
          { click: { css: "[data-testid^=rec-row-] [data-testid=item-row-open] >> nth=0" } },
          { waitFor: { testid: "package-details-dialog" } },
          { settle: 1500 },
        ],
        viewports: ["desktop"], covers: ["dialog:PackageDetailsDialog"],
      },
      {
        name: "addons-issues", kind: "view", route: ADDONS, ready: { testid: "addons-tabs" },
        setup: [{ click: { testid: "addons-tab-issues" } }, { settle: 1000 }], viewports: ["desktop"],
      },
    ],
  },
  {
    id: "skills-extensions-pages", title: "Skills, extensions & prompts", category: "openspec-packages",
    specs: ["pi-resources-view", "pi-resource-scanning"],
    blurb: "See every skill and extension pi can load, switch them on or off, and open a prompt or skill to read it.",
    shots: [
      {
        name: "skills-page", kind: "view", route: "/settings/library/skills", ready: { testid: "resource-list" },
        viewports: ["desktop"], covers: ["settings:skills"],
      },
      {
        name: "extensions-page", kind: "view", route: ADDONS, ready: { testid: "addons-tabs" },
        setup: [{ click: { testid: "addons-kind-extension" } }, { settle: 800 }],
        viewports: ["desktop"], covers: ["settings:extensions"],
      },
      {
        name: "resource-file-view", kind: "view",
        route: "/pi-resource?path=%2Ffixtures%2Fsample-git%2F.pi%2Fprompts%2Fplan-change.md&title=plan-change",
        ready: { text: "plan-change" }, viewports: ["desktop"], covers: ["route:/pi-resource"],
      },
    ],
  },
  {
    id: "link-preview", title: "Link previews", category: "tools",
    specs: ["file-and-url-preview"],
    blurb: "Open a link from the chat full-screen and choose whether to show the page inside the dashboard.",
    shots: [
      {
        name: "link-preview-card", kind: "view", route: "/pi-view?url=https%3A%2F%2Fexample.com%2Fdocs",
        ready: { text: "Check and embed" }, viewports: ["desktop"], covers: ["route:/pi-view"],
      },
    ],
  },
  {
    id: "openspec-change-reader", title: "Read a change & tick off its tasks", category: "openspec-packages",
    specs: ["openspec-artifact-reader", "openspec-task-toggle", "openspec-archive-browser"],
    blurb: "Open a change's proposal, design, specs and tasks from the board, and read archived changes the same way.",
    shots: [
      {
        name: "openspec-change-reader", kind: "component", route: folder("openspec"), testid: "openspec-artifact-dialog",
        ready: { testid: "openspec-board" },
        setup: [
          { click: { css: `${CARD} .openspec-seg >> nth=0` } },
          { waitFor: { testid: "openspec-artifact-dialog" } },
          { settle: 800 },
        ],
        viewports: ["desktop"], covers: ["dialog:OpenSpecArtifactDialog"],
      },
      {
        name: "openspec-change-page", kind: "view", route: folder("openspec/redesign-openspec-board/design"),
        ready: { text: "Design" }, viewports: ["desktop"],
        covers: ["route:/folder/:encodedCwd/openspec/:changeName/:artifactId"],
      },
      {
        name: "openspec-tasks", kind: "component", route: folder("openspec"), testid: "tasks-popover",
        ready: { testid: "openspec-board" },
        setup: [
          { click: { css: `${CARD} .openspec-seg-tasks` } },
          { waitFor: { testid: "tasks-popover" } },
          { settle: 800 },
        ],
        viewports: ["desktop"],
      },
      {
        name: "openspec-archived-change", kind: "view", route: folder("openspec/archive/2026-07-15-e2e-archived-demo/design"),
        ready: { text: "2026-07-15-e2e-archived-demo" }, viewports: ["desktop"],
        covers: ["route:/folder/:encodedCwd/openspec/archive/:entry/:artifact"],
      },
    ],
  },
  {
    id: "openspec-plan-work", title: "Plan new work & declare dependencies", category: "openspec-packages",
    specs: ["openspec-dialogs", "openspec-change-dependencies", "openspec-board"],
    blurb: "Start a new proposal from the board and say which changes must land first.",
    shots: [
      {
        name: "openspec-new-proposal", kind: "dialog", route: folder("openspec"), testid: "new-proposal-dialog",
        ready: { testid: "openspec-board" },
        openVia: [{ click: { testid: "board-new-proposal" } }, { waitFor: { testid: "new-proposal-dialog" } }, { settle: 500 }],
        viewports: ["desktop"],
      },
      {
        name: "openspec-dependencies", kind: "dialog", route: folder("openspec"), testid: "deps-dialog",
        ready: { testid: "openspec-board" },
        openVia: [
          { click: { testid: "card-dependencies-redesign-openspec-board" } },
          { waitFor: { testid: "deps-dialog" } },
          { settle: 800 },
        ],
        viewports: ["desktop"], covers: ["dialog:DependenciesDialog"],
      },
    ],
  },
  {
    id: "openspec-settings", title: "OpenSpec settings", category: "openspec-packages",
    specs: ["openspec-polling", "openspec-profile-config"],
    blurb: "Turn OpenSpec on or off, choose how often folders are checked, and pick which workflow buttons appear.",
    shots: [
      {
        name: "openspec-settings", kind: "view", route: "/settings/openspec", ready: { testid: "settings-content" },
        // The seeded sample-git folder carries an untrusted pipeline config, so its row shows "Pipeline config untrusted" + "Review & trust".
        setup: [{ waitFor: { testid: "pipeline-untrusted-/fixtures/sample-git" } }, { settle: 400 }],
        viewports: ["desktop"], covers: ["settings:openspec"],
      },
    ],
  },
];
