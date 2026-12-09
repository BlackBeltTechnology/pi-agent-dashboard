/**
 * Registry fragment: workspace-git. One author edits this file only (parallel authoring).
 * Each entry also needs its page `src/content/docs/<category>/<id>.mdx`.
 * See change: add-public-docs-animated-tutorials (task 8.1).
 */
import type { FeatureNode, Step } from "../docs-registry.ts";
import { FIXTURE_GIT, folder } from "./shared.ts";

/** The folder's "…" actions menu trigger / panel (the fixture repo's folder card). */
const MENU = `folder-actions-menu-${FIXTURE_GIT}`;
const MENU_PANEL = `folder-actions-menu-panel-${FIXTURE_GIT}`;
const OPEN_FOLDER_MENU: Step[] = [{ click: { css: `[data-testid="${MENU}"] >> nth=0` } }, { waitFor: { testid: MENU_PANEL } }];

export const FEATURES: FeatureNode[] = [
  {
    id: "add-folders-workspaces", title: "Add folders & build workspaces", category: "git",
    specs: ["pinned-directories", "folder-workspaces"],
    blurb: "Pin the folders you work in and group them into named workspaces.",
    shots: [
      {
        name: "add-folders-dialog", kind: "dialog", route: "/", testid: "add-folders-dialog",
        ready: { testid: "dashboard-add-folder-btn" },
        openVia: [
          { click: { testid: "dashboard-add-folder-btn" } },
          { waitFor: { testid: "add-folders-dialog" } },
          { fill: { css: "[data-testid=add-folders-dialog] input >> nth=0" }, text: "/fixtures/openspec-board/" },
          { waitForText: { testid: "add-folders-status-path" }, pattern: "openspec-board" },
          { settle: 600 },
        ],
        viewports: ["desktop"],
        covers: ["dialog:AddFoldersDialog"],
      },
      {
        name: "path-picker-dialog", kind: "dialog", route: "/settings?tab=providers", testid: "path-picker-dialog",
        ready: { testid: "add-provider-button" },
        openVia: [
          { click: { testid: "add-provider-button" } },
          { type: { css: "input[placeholder^='Search providers']" }, text: "vertex" },
          { click: { text: "Google Vertex AI" } },
          { click: { testid: "env-browse-GOOGLE_APPLICATION_CREDENTIALS" } },
          { waitFor: { testid: "path-picker-dialog" } },
          { settle: 1200 },
          { fill: { css: "[data-testid=path-picker-dialog] input >> nth=0" }, text: "/fixtures/openspec-board/" },
          { settle: 1200 },
        ],
        viewports: ["desktop"],
        covers: ["dialog:PathPickerDialog"],
      },
      {
        name: "new-workspace-dialog", kind: "dialog", route: "/", testid: "new-workspace-dialog",
        ready: { testid: MENU },
        openVia: [
          ...OPEN_FOLDER_MENU,
          { click: { css: `[data-testid="${MENU_PANEL}"] button:has-text("Workspace")` } },
          { waitFor: { testid: "add-to-workspace-new" } },
          { click: { testid: "add-to-workspace-new" } },
          { waitFor: { testid: "new-workspace-dialog" } },
          { fill: { testid: "new-workspace-input" }, text: "Client work" },
          { settle: 400 },
        ],
        viewports: ["desktop"],
        covers: ["dialog:NewWorkspaceDialog"],
      },
    ],
  },
  {
    id: "folder-home", title: "The folder home page", category: "sessions",
    specs: ["folder-workspaces"],
    blurb: "A start page for each folder: type a first prompt, pick a starter and see the folder's tools.",
    shots: [
      {
        name: "folder-home", kind: "view", route: folder(""), ready: { testid: "directory-home" },
        viewports: ["desktop"],
        covers: ["route:/folder/:encodedCwd"],
      },
    ],
  },
  {
    id: "branch-switching", title: "Switch branches", category: "git",
    specs: ["git-branch-selector"],
    blurb: "Pick another branch for a folder from the branch chip.",
    shots: [
      {
        name: "branch-switch-dialog", kind: "dialog", route: "/", testid: "branch-switch-dialog",
        ready: { css: "[data-testid=git-branch-btn] >> nth=0" },
        openVia: [{ click: { css: "[data-testid=git-branch-btn] >> nth=0" } }, { waitFor: { testid: "branch-switch-dialog" } }, { settle: 600 }],
        viewports: ["desktop"],
        covers: ["dialog:BranchSwitchDialog"],
      },
    ],
  },
  {
    id: "worktree-dialogs", title: "Create & manage worktrees", category: "git",
    specs: ["worktree-spawn-dialog"],
    blurb: "Create a separate working copy of a repo for a branch, and tidy up old ones.",
    shots: [
      {
        name: "manage-worktrees-dialog", kind: "dialog", route: "/", testid: "manage-worktrees-dialog",
        ready: { testid: MENU },
        openVia: [
          ...OPEN_FOLDER_MENU,
          { click: { testid: "folder-menu-item-manage-worktrees" } },
          { waitFor: { testid: "manage-worktrees-dialog" } },
          { settle: 1200 },
        ],
        viewports: ["desktop"],
        covers: ["dialog:ManageWorktreesDialog"],
      },
      {
        name: "worktree-spawn-dialog", kind: "dialog", route: "/", testid: "worktree-spawn-dialog",
        ready: { css: "[data-testid=folder-spawn-worktree-btn] >> nth=0" },
        openVia: [
          { click: { css: "[data-testid=folder-spawn-worktree-btn] >> nth=0" } },
          { waitFor: { testid: "worktree-spawn-dialog" } },
          { click: { testid: "worktree-source-fork" } },
          { waitFor: { testid: "worktree-dialog-create" } },
          { settle: 1000 },
        ],
        viewports: ["desktop"],
        covers: ["dialog:WorktreeSpawnDialog"],
      },
    ],
  },
  {
    id: "open-files-and-changes", title: "Open files and changes full-screen", category: "tools",
    specs: ["file-and-url-preview", "file-diff-view", "internal-monaco-editor-pane"],
    blurb: "Open a file preview, a session's changes or the editor on a page of their own.",
    shots: [
      {
        name: "file-view", kind: "view",
        route: folder("view?path=%2Ffixtures%2Fsample-git%2FREADME.md"),
        ready: { text: "Development" },
        setup: [{ settle: 1200 }],
        viewports: ["desktop"],
        covers: ["route:/folder/:encodedCwd/view"],
      },
      {
        name: "session-editor", kind: "view", route: "/", ready: { testid: "session-card-desktop" },
        setup: [
          { click: { testid: "session-card-desktop" } },
          { settle: 1500 },
          { click: { text: "Editor" } },
          { settle: 1500 },
          { click: { text: "Files" } },
          { settle: 1200 },
        ],
        viewports: ["desktop"],
        covers: ["route:/session/:id/editor"],
      },
      {
        name: "session-diff", kind: "view", route: "/session/0190a1b2-0005-7000-8000-00000000d0c5/diff",
        ready: { testid: "file-diff-view" },
        setup: [{ settle: 1500 }],
        viewports: ["desktop"],
        covers: ["route:/session/:id/diff"],
      },
    ],
  },
];
