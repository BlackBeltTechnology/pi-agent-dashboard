/**
 * Shot manifest SKELETON (design D8). One entry per `<Shot id>` a chapter renders, and per
 * `fallbackToShot` figure (specimens that cannot render standalone). The capture runner (task 5.5)
 * reads this file; task 5.4 fills in fixture-specific details (real masks, network stubs, the fixture
 * session/folder the routes need). Until then `route` / `setup` are best effort, built only from
 * `data-tour` anchors in `src/tour-anchors.ts` (the one place selectors come from) and the dashboard's
 * real routes (`/`, `/folder/:encodedCwd`, `/settings/*`).
 *
 * Output: `shots/{lang}/{light|dark}/{id}.webp`. Bump `SHOT_MANIFEST_VERSION` whenever an id, route or
 * crop changes: the boot copy then replaces user-refreshed shots (design D6).
 *
 * See change: add-welcome-tutorial (tasks 3.4, 3.7, 3.9–3.11, 5.4).
 */
import type { TourAnchorId } from "../src/tour-anchors";

export const SHOT_MANIFEST_VERSION = 1;

/** One scripted interaction before the capture. Selectors are `[data-tour="<id>"]` (`tour()`) or role/text strings. */
export type SetupStep = { click: string } | { fill: { selector: string; value: string } } | { press: string };

export interface ShotEntry {
  /** `[a-z0-9._-]`, the `<Shot id>` and the file name. */
  id: string;
  /** Dashboard route to open. */
  route: string;
  viewport: { width: number; height: number };
  setup: readonly SetupStep[];
  /** Element that must be visible before the capture (a `data-tour` id). */
  anchor: TourAnchorId;
  /** CSS selectors blanked in every capture (secrets, paths, costs). */
  mask: readonly string[];
  /** Network stubs: request URL → JSON body. */
  mock: readonly { url: string; json: unknown }[];
  /** Plugin id the screen needs; without it the section shows an enable notice instead of the figure. */
  requires?: string;
  /** Crop the capture to this anchor instead of the whole viewport. */
  crop?: TourAnchorId;
}

/** Selector of a tour anchor. */
export const tour = (id: TourAnchorId): string => `[data-tour="${id}"]`;

const DESKTOP = { width: 1440, height: 900 } as const;
const PHONE = { width: 390, height: 844 } as const;

export const SHOTS: readonly ShotEntry[] = [
  {
    // Whole desktop shell with a session open, so parts A–L are all on screen.
    id: "anatomy",
    route: "/",
    viewport: DESKTOP,
    setup: [{ click: tour("F-session-card") }],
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
    // Folder header of a folder without pi configuration: the "Not a pi project yet — Set up →" banner.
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
    setup: [{ click: tour("F-session-card") }],
    anchor: "G-session-header",
    mask: [],
    mock: [],
    crop: "G-session-header",
  },
  {
    // The strip above the composer is `hidden` while every lane is empty: 5.4 seeds a queued prompt + a changed file.
    id: "composer-status",
    route: "/",
    viewport: DESKTOP,
    setup: [{ click: tour("F-session-card") }],
    anchor: "K-composer-status",
    mask: [],
    mock: [],
    crop: "K-composer-status",
  },
  {
    // Editor rail next to the chat (chapter `everyday`): file tree, Changes, tabs.
    id: "editor-rail",
    route: "/",
    viewport: DESKTOP,
    setup: [{ click: tour("F-session-card") }, { click: "text=Editor" }],
    anchor: "J-editor-rail",
    mask: [],
    mock: [],
    crop: "J-editor-rail",
  },
  {
    // Folder tile → Goals board. Best effort: 5.4 swaps the tile click for the fixture folder's route.
    id: "goals-board",
    route: "/",
    viewport: DESKTOP,
    setup: [{ click: `${tour("D-folder-group")} >> text=Goals` }],
    anchor: "D-folder-group",
    mask: [],
    mock: [],
    requires: "goal",
  },
  {
    id: "automations-board",
    route: "/",
    viewport: DESKTOP,
    setup: [{ click: `${tour("D-folder-group")} >> text=Automations` }],
    anchor: "D-folder-group",
    mask: [],
    mock: [],
    requires: "automation",
  },
  {
    id: "flow-dashboard",
    route: "/",
    viewport: DESKTOP,
    setup: [{ click: tour("F-session-card") }],
    anchor: "I-transcript",
    mask: [],
    mock: [],
    requires: "flows",
  },
  {
    id: "openspec-board",
    route: "/",
    viewport: DESKTOP,
    setup: [{ click: `${tour("D-folder-group")} >> text=OpenSpec` }],
    anchor: "D-folder-group",
    mask: [],
    mock: [],
  },
  {
    // `fallbackToShot` of the `pairing-dialog` specimen (modal; chapter 3.11).
    id: "pairing-dialog",
    route: "/",
    viewport: DESKTOP,
    setup: [],
    anchor: "pairing-dialog",
    mask: [],
    mock: [],
    crop: "pairing-dialog",
  },
];

export const SHOT_IDS: readonly string[] = SHOTS.map((s) => s.id);
