/**
 * Registry fragment: sessions-chat. One author edits this file only (parallel authoring).
 * Each entry also needs its page `src/content/docs/<category>/<id>.mdx`.
 * See change: add-public-docs-animated-tutorials (task 8.1).
 */
import type { FeatureNode, Loc, Step } from "../docs-registry.ts";
import { CARD } from "./shared.ts";

/** Open the fixture session "add-session-store" (by name, so sessions other runs add do not matter); its header, chat and composer are then on screen. */
const OPEN_SESSION: Step[] = [
  { click: { css: "[data-testid=session-card-desktop]:has-text('add-session-store')" } },
  { waitFor: { testid: "session-header" } },
  { settle: 800 },
];
const COMPOSER_TEXT: Loc = { css: "[data-testid=composer-input-row] textarea" };

export const FEATURES: FeatureNode[] = [
  {
    id: "session-header", title: "Session screen, title menu & tags", category: "sessions",
    specs: ["session-header", "session-tags"],
    blurb: "The bar above every chat: its name, tags, and the actions for this session.",
    shots: [
      {
        name: "session-header-menu", kind: "view", route: "/", ready: CARD, viewports: ["desktop"],
        covers: ["route:/session/:id"],
        setup: [...OPEN_SESSION, { click: { testid: "session-title-menu" } }, { waitFor: { testid: "session-title-menu-list" } }, { settle: 400 }],
      },
      {
        name: "session-header-tags", kind: "view", route: "/", ready: CARD, viewports: ["desktop"],
        setup: [
          ...OPEN_SESSION,
          { click: { css: "button[aria-label='Add tag']" } },
          { fill: { css: "input[aria-label='Tag name']" }, text: "release" },
          { settle: 400 },
        ],
      },
    ],
  },
  {
    id: "start-stop-sessions", title: "Start & stop sessions", category: "sessions",
    specs: ["session-spawn", "headless-spawn", "force-kill-handler", "play-stop-controls"],
    blurb: "Start a new session from a folder, and stop one that has gone off track.",
    shots: [
      {
        name: "session-new-menu", kind: "view", route: "/", ready: CARD, viewports: ["desktop"],
        setup: [...OPEN_SESSION, { click: { css: "button[aria-label='New session options']" } }, { settle: 500 }],
      },
    ],
  },
  {
    id: "composer-shortcuts", title: "Message box shortcuts", category: "chat",
    specs: ["file-autocomplete", "command-autocomplete", "inline-terminal"],
    blurb: "Attach files, run a shell command, open a terminal in the chat, or recall what you typed before.",
    shots: [
      {
        name: "composer-plus-menu", kind: "view", route: "/", ready: CARD, viewports: ["desktop"],
        setup: [...OPEN_SESSION, { click: { testid: "attach-button" } }, { waitFor: { testid: "attach-menu" } }, { settle: 400 }],
      },
      {
        name: "composer-history-recall", kind: "view", route: "/", ready: CARD, viewports: ["desktop"],
        setup: [...OPEN_SESSION, { click: COMPOSER_TEXT }, { press: "ArrowUp" }, { settle: 600 }],
      },
    ],
  },
  {
    id: "tool-call-groups", title: "Tool calls, changes & links", category: "chat",
    specs: ["tool-burst-grouping", "consecutive-tool-call-grouping", "change-summary-table", "tool-output-linkification"],
    blurb: "See what the agent did step by step, which files it changed, and open the links it prints.",
    shots: [
      {
        name: "tool-call-group-open", kind: "view", route: "/", ready: CARD, viewports: ["desktop"],
        setup: [...OPEN_SESSION, { click: { text: "2 tool calls" } }, { settle: 800 }],
      },
    ],
  },
  {
    id: "questions-approvals", title: "Questions & approvals", category: "chat",
    specs: ["pending-question-stack", "access-grant-dialog", "access-provisioning", "sudo-credential-prompt"],
    blurb: "When an agent needs an answer, a permission or a password from you, it asks, and the dashboard tells you.",
    shots: [
      {
        // Opened from the OpenSpec settings Folders row ("Review & trust") of the seeded sample-git folder, whose pipeline config is untrusted.
        name: "pipeline-trust-dialog", kind: "dialog", route: "/settings/openspec", testid: "pipeline-trust-dialog",
        ready: { testid: "settings-content" },
        openVia: [
          { waitFor: { testid: "pipeline-review-/fixtures/sample-git" } },
          { click: { testid: "pipeline-review-/fixtures/sample-git" } },
          { waitFor: { testid: "pipeline-trust-dialog" } },
          { settle: 600 },
        ],
        // Deny the request: left pending, its modal would cover every later target of this boot.
        cleanup: [{ click: { testid: "pipeline-trust-deny" } }, { settle: 300 }],
        viewports: ["desktop"], covers: ["dialog:PipelineTrustDialog"],
      },
    ],
  },
];
