/**
 * Shot manifest (design D8). One entry per `<Shot id>` a chapter renders, and per `fallbackToShot` figure
 * (specimens that cannot render standalone). The entries are docs-site capture targets (`ShotTarget` with
 * `still`): `packages/docs-site/capture/run.mjs --set welcome` (`pnpm --filter ./packages/docs-site capture:welcome`)
 * boots the docs-site docker harness, seeds the docs fixture HOME (`capture/seed.mjs`: synthetic sessions, a git
 * repo with an uncommitted change set, an OpenSpec board, goals, automations, faux provider), drives each entry
 * with the docs `Step` language and writes `shots/en/{light|dark}/{id}.webp` into `packages/server/welcome/shots`.
 *
 * `name` = the `<Shot id>` and the file name. Selectors are `data-tour` anchors (`tour()`) or docs-site `Loc`s
 * (`testid`, `text`): the lint gate (`src/__tests__/lint-gates.test.ts`) fails when a selector names an anchor the
 * client no longer carries. `route` tokens (`{folder:<abs>:<sub>}`) are the docs-site's. One viewport per entry
 * (`desktop` 1440×900 / `mobile` 390×844): the id is the file name.
 *
 * Bump `SHOT_MANIFEST_VERSION` whenever an id, route or crop changes; the build writes it to
 * `version.json#shotManifestVersion`.
 *
 * Type-only imports: docs-site loads this file under plain node (type stripping).
 *
 * See change: add-welcome-tutorial (tasks 3.4, 3.7, 3.9–3.11, 5.4); rework onto the docs-site capture pipeline.
 */
import type { Loc, ShotTarget, Step } from "../../docs-site/src/target-types";
import type { TourAnchorId } from "../src/tour-anchors";

export const SHOT_MANIFEST_VERSION = 2;

/** Selector of a tour anchor. */
export const tour = (id: TourAnchorId): string => `[data-tour="${id}"]`;

/** `Loc` of a tour anchor. */
const anchor = (id: TourAnchorId): Loc => ({ css: tour(id) });

/** Plugin manifest id (the `<PluginGate id>` of the chapter) of a gated shot: its package directory without `-plugin`. */
export const pluginGateId = (shot: ShotTarget): string | undefined => shot.plugin?.replace(/-plugin$/, "");

/** Docs recipe: the first desktop session card (ended fixture sessions are expanded by the docs driver's `goto`). */
const openFirstSession: Step[] = [{ click: { testid: "session-card-desktop" } }, { settle: 1500 }];

/** A new session registers over the bridge; in the fixture repo it takes well over the default 8 s (docs `SPAWN_WAIT_MS`). */
const SPAWN_WAIT_MS = 45_000;

const COMPOSER_TEXT: Loc = { css: "[data-testid=composer-input-row] textarea" };

const FIXTURE_GIT = "/fixtures/sample-git";
const folder = (sub: string): string => `{folder:${FIXTURE_GIT}:${sub}}`;

export const SHOTS: readonly ShotTarget[] = [
  {
    // Whole desktop shell with a session open, so parts A–L are all on screen.
    name: "anatomy",
    kind: "view",
    route: "/",
    viewports: ["desktop"],
    setup: openFirstSession,
    ready: anchor("L-composer"),
    still: {},
  },
  {
    name: "anatomy-mobile",
    kind: "view",
    route: "/",
    viewports: ["mobile"],
    ready: anchor("mobile-shell"),
    still: {},
  },
  {
    // Folder header in the sidebar list (the fixture folder has a `.pi/`, so the "Set up →" banner is absent).
    name: "directory-card",
    kind: "view",
    route: "/",
    viewports: ["desktop"],
    ready: anchor("E-directory-card"),
    still: { crop: anchor("E-directory-card") },
  },
  {
    // Docs recipe `add-folders-dialog`: the dashboard's Add folder button.
    name: "add-folder-dialog",
    kind: "dialog",
    route: "/",
    testid: "add-folders-dialog",
    viewports: ["desktop"],
    ready: { testid: "dashboard-add-folder-btn" },
    openVia: [{ click: { testid: "dashboard-add-folder-btn" } }, { waitFor: { testid: "add-folders-dialog" } }, { settle: 500 }],
    still: { crop: anchor("add-folder-dialog") },
  },
  {
    // Bar above the conversation: name, tags, run time, context ring, view buttons (chapter `chat`).
    name: "session-header",
    kind: "view",
    route: "/",
    viewports: ["desktop"],
    setup: openFirstSession,
    ready: anchor("G-session-header"),
    still: { crop: anchor("G-session-header") },
  },
  {
    // Editor rail next to the chat (chapter `everyday`): file tree, Changes, tabs. Docs recipe `session-editor`.
    name: "editor-rail",
    kind: "view",
    route: "/",
    viewports: ["desktop"],
    setup: [...openFirstSession, { click: { text: "Editor" } }, { settle: 1500 }, { click: { text: "Files" } }, { settle: 800 }],
    ready: anchor("J-editor-rail"),
    still: { crop: anchor("J-editor-rail") },
  },
  {
    name: "goals-board",
    kind: "view",
    route: folder("goals"),
    viewports: ["desktop"],
    ready: { text: "New Goal|Pursuing", regex: true },
    plugin: "goal-plugin",
    still: {},
  },
  {
    name: "automations-board",
    kind: "view",
    route: folder("automations"),
    viewports: ["desktop"],
    ready: { text: "Create Automation", regex: true },
    plugin: "automation-plugin",
    still: {},
  },
  {
    name: "flow-dashboard",
    kind: "view",
    route: "/",
    viewports: ["desktop"],
    setup: openFirstSession,
    ready: anchor("I-transcript"),
    plugin: "flows-plugin",
    still: {},
  },
  {
    name: "openspec-board",
    kind: "view",
    route: folder("openspec"),
    viewports: ["desktop"],
    ready: { testid: "openspec-board" },
    still: {},
  },
  {
    // `fallbackToShot` of the `pairing-dialog` specimen (modal; chapter 3.11). The dialog opens when the host's
    // `GET /api/pair/pending` lists a request, so the list is stubbed (documentation-range address, no real device).
    name: "pairing-dialog",
    kind: "view",
    route: "/",
    viewports: ["desktop"],
    ready: anchor("pairing-dialog"),
    still: {
      crop: anchor("pairing-dialog"),
      mock: [
        {
          url: "**/api/pair/pending",
          json: {
            success: true,
            data: [
              {
                pendingId: "welcome-demo",
                userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
                viaHost: "my-pi.example.zrok.io",
                remoteAddress: "203.0.113.7",
                createdAt: "$now",
                expiresAt: "$now+600000",
                attemptsLeft: 5,
                provenance: "qr",
              },
            ],
          },
        },
      ],
    },
  },
  {
    // LAST on purpose: its session stays live and streaming, and every other entry that opens "the first session" would pick it.
    // The strip above the composer is `hidden` while every lane is empty. The figure shows a queued follow-up (chapter
    // `chat`): spawn a live session from the folder tile (docs walk recipe), start the faux scenario `steer-hold-stream`
    // (one long text turn, ~22 s), then queue a second prompt with Alt+Enter while it streams. The crop is only the strip.
    name: "composer-status",
    kind: "view",
    route: "/",
    viewports: ["desktop"],
    setup: [
      { click: { testid: "folder-spawn-session-btn" } },
      { waitFor: { testid: "composer-card" }, timeout: SPAWN_WAIT_MS },
      { settle: 600 },
      { fill: COMPOSER_TEXT, text: "Summarize this repo [[faux:steer-hold-stream]]" },
      { click: { testid: "send-button" } },
      { settle: 3000 },
      { fill: COMPOSER_TEXT, text: "Then update the docs too" },
      { press: "Alt+Enter" },
      { waitFor: anchor("K-composer-status"), timeout: SPAWN_WAIT_MS },
      { settle: 600 },
    ],
    ready: anchor("K-composer-status"),
    still: { crop: anchor("K-composer-status") },
  },
];

export const SHOT_IDS: readonly string[] = SHOTS.map((s) => s.name);
