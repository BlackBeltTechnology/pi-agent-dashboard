/**
 * Shot manifest (design D8). One entry per `<Shot id>` a chapter renders, and per `fallbackToShot`
 * figure (specimens that cannot render standalone). The capture runner (`run.ts`) reads this file;
 * fixture-specific values (the project the board routes open, the pairing request the dialog needs)
 * come from the docs-site capture seed (`packages/docs-site/capture/seed.mjs`: synthetic sessions, a
 * git repo, an OpenSpec board, goals + automations) plus `seed-welcome.mjs` (see `capture/AGENTS.md`).
 *
 * Selectors come only from `data-tour` anchors in `src/tour-anchors.ts` (`tour()`): the lint gate
 * (`src/__tests__/capture-manifest.test.ts`) fails when a selector names an anchor the client no longer
 * carries. Routes are the dashboard's real routes; `{project}` is the base64url-encoded fixture
 * project cwd (the one folder the docs seed pins), expanded by `expandRoute` in `capture-core.ts`.
 *
 * Output: `shots/{lang}/{light|dark}/{id}.webp`. Bump `SHOT_MANIFEST_VERSION` whenever an id, route or
 * crop changes: the boot copy then replaces user-refreshed shots (design D6); the build writes it to
 * `version.json#shotManifestVersion`.
 *
 * See change: add-welcome-tutorial (tasks 3.4, 3.7, 3.9–3.11, 5.4).
 */
import type { TourAnchorId } from "../src/tour-anchors";

export const SHOT_MANIFEST_VERSION = 1;

/** Languages the capture builder can produce (the dashboard's `pi-dashboard-language` values). */
export const CAPTURE_LANGS = ["en", "hu", "zh-CN"] as const;
export type CaptureLang = (typeof CAPTURE_LANGS)[number];

/** Languages whose shots ship in the server package (`en` only: package size, design Risks). */
export const SHIPPED_LANGS: readonly CaptureLang[] = ["en"];

export const CAPTURE_MODES = ["light", "dark"] as const;
export type CaptureMode = (typeof CAPTURE_MODES)[number];

/** Blanked in EVERY capture of EVERY entry, in addition to the entry's own `mask` (secrets never leave the page). */
export const GLOBAL_MASKS: readonly string[] = ['input[type="password"]'];

/** One scripted interaction before the capture. Selectors are `[data-tour="<id>"]` (`tour()`) or role/text strings. */
export type SetupStep = { click: string } | { fill: { selector: string; value: string } } | { press: string };

/** A stubbed request. `url` is a glob against the full request URL; `json` the 200 body. String values `"$now"` / `"$now+<ms>"` become the frozen clock's epoch ms (plus offset). */
export interface MockEntry {
  url: string;
  json: unknown;
}

export interface ShotEntry {
  /** `[a-z0-9._-]`, the `<Shot id>` and the file name. */
  id: string;
  /** Dashboard route to open; `{project}` = encoded fixture project cwd. */
  route: string;
  viewport: { width: number; height: number };
  setup: readonly SetupStep[];
  /** Element that must be visible before the capture (a `data-tour` id). */
  anchor: TourAnchorId;
  /** CSS selectors blanked in this capture (on top of `GLOBAL_MASKS`). */
  mask: readonly string[];
  /** Network stubs. */
  mock: readonly MockEntry[];
  /** Plugin id the screen needs; without it the section shows an enable notice instead of the figure, and the capture reports it skipped. */
  requires?: string;
  /** Crop the capture to this anchor instead of the whole viewport. */
  crop?: TourAnchorId;
}

/** Selector of a tour anchor. */
export const tour = (id: TourAnchorId): string => `[data-tour="${id}"]`;

/** Session card of a fixture session by name (`seed-welcome.mjs` adds a live `welcome-live` card, so "the first card" is not stable). */
const card = (name: string): string => `${tour("F-session-card")}:has-text("${name}")`;
const TRANSCRIPT_SESSION = card("add-session-store");

const DESKTOP = { width: 1440, height: 900 } as const;
const PHONE = { width: 390, height: 844 } as const;

export const SHOTS: readonly ShotEntry[] = [
  {
    // Whole desktop shell with a session open, so parts A–L are all on screen.
    id: "anatomy",
    route: "/",
    viewport: DESKTOP,
    setup: [{ click: TRANSCRIPT_SESSION }],
    anchor: "L-composer",
    mask: [],
    mock: [],
  },
  {
    id: "anatomy-mobile",
    route: "/",
    viewport: PHONE,
    setup: [],
    anchor: "mobile-shell",
    mask: [],
    mock: [],
  },
  {
    // Folder header in the sidebar list (the fixture folder has a `.pi/`, so the "Set up →" banner is absent).
    id: "directory-card",
    route: "/",
    viewport: DESKTOP,
    setup: [],
    anchor: "E-directory-card",
    mask: [],
    mock: [],
    crop: "E-directory-card",
  },
  {
    id: "add-folder-dialog",
    route: "/",
    viewport: DESKTOP,
    setup: [{ click: `${tour("C-add-actions")} button` }],
    anchor: "add-folder-dialog",
    mask: [],
    mock: [],
    crop: "add-folder-dialog",
  },
  {
    // Bar above the conversation: name, tags, run time, context ring, view buttons (chapter `chat`).
    id: "session-header",
    route: "/",
    viewport: DESKTOP,
    setup: [{ click: TRANSCRIPT_SESSION }],
    anchor: "G-session-header",
    mask: [],
    mock: [],
    crop: "G-session-header",
  },
  {
    // The strip above the composer is `hidden` while every lane is empty and the changes lane needs a LIVE session
    // (git status of its cwd, filled by the docs seed's uncommitted change set): `seed-welcome.mjs` spawns `welcome-live`.
    id: "composer-status",
    route: "/",
    viewport: DESKTOP,
    setup: [{ click: card("welcome-live") }],
    anchor: "K-composer-status",
    mask: [],
    mock: [],
    crop: "K-composer-status",
  },
  {
    // Editor rail next to the chat (chapter `everyday`): file tree, Changes, tabs. Same click path as the docs capture
    // ("session-editor"): open a session, then the Editor view, then the Files tab.
    id: "editor-rail",
    route: "/",
    viewport: DESKTOP,
    setup: [{ click: TRANSCRIPT_SESSION }, { click: 'text="Editor"' }, { click: 'text="Files"' }],
    anchor: "J-editor-rail",
    mask: [],
    mock: [],
    crop: "J-editor-rail",
  },
  {
    id: "goals-board",
    route: "/folder/{project}/goals",
    viewport: DESKTOP,
    setup: [],
    anchor: "D-folder-group",
    mask: [],
    mock: [],
    requires: "goal",
  },
  {
    id: "automations-board",
    route: "/folder/{project}/automations",
    viewport: DESKTOP,
    setup: [],
    anchor: "D-folder-group",
    mask: [],
    mock: [],
    requires: "automation",
  },
  {
    id: "flow-dashboard",
    route: "/",
    viewport: DESKTOP,
    setup: [{ click: TRANSCRIPT_SESSION }],
    anchor: "I-transcript",
    mask: [],
    mock: [],
    requires: "flows",
  },
  {
    id: "openspec-board",
    route: "/folder/{project}/openspec",
    viewport: DESKTOP,
    setup: [],
    anchor: "D-folder-group",
    mask: [],
    mock: [],
  },
  {
    // `fallbackToShot` of the `pairing-dialog` specimen (modal; chapter 3.11). The dialog opens when the host's
    // `GET /api/pair/pending` lists a request, so the list is stubbed (documentation-range address, no real device).
    id: "pairing-dialog",
    route: "/",
    viewport: DESKTOP,
    setup: [],
    anchor: "pairing-dialog",
    mask: [],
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
    crop: "pairing-dialog",
  },
];

export const SHOT_IDS: readonly string[] = SHOTS.map((s) => s.id);
