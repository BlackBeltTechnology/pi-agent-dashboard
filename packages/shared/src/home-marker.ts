/**
 * Wire types for the folder home marker (`<dir>/.pi/home.json`) and the welcome
 * tutorial copy. Shared by the server routes and the client `HomeFrame`.
 *
 * Marker file shape (on disk): `{ v: 1, entry: string, fallback?: string, showPrompt?: boolean }`.
 * `entry` is relative to the directory and may contain `{lang}`.
 *
 * See change: add-welcome-tutorial (folder-home-marker spec).
 */

/** Marker location relative to the directory. */
export const HOME_MARKER_RELPATH = ".pi/home.json";

/** Languages the server probes when it validates a `{lang}` entry. */
export const HOME_MARKER_LANGS = ["en", "hu", "zh-CN"] as const;

/** A validated, normalized marker (defaults applied). */
export interface HomeMarker {
  v: 1;
  /** Entry path relative to the directory; may contain `{lang}`. Never absolute, never escapes. */
  entry: string;
  /** Language directory used when `{lang}` has no file; `null` when the marker declares none. */
  fallback: string | null;
  /** Keep a compact composer below the frame. */
  showPrompt: boolean;
}

/** Why a marker file was rejected. The client fails open to `DirectoryHomeView` for every one. */
export type HomeMarkerInvalidReason =
  | "malformed-json"
  | "bad-shape"
  | "unsupported-version"
  | "bad-entry"
  | "bad-fallback"
  | "marker-escapes"
  | "entry-escapes"
  | "entry-missing"
  | "too-large"
  | "unreadable";

/** `data` of `GET /api/folder-home?cwd=<cwd>` (wrapped in `{ success: true, data }`). */
export type FolderHomeData =
  | {
      state: "ok";
      /** Opaque server-issued id for `GET /api/home/:dirId/*`. Process-lifetime; refetch after a restart. */
      dirId: string;
      marker: HomeMarker;
      /** `cwd` is the shipped welcome dir AND its files match the shipped copy manifest. */
      firstParty: boolean;
    }
  | { state: "none" }
  | { state: "invalid"; reason: HomeMarkerInvalidReason };

/** `version.json` at the root of the shipped (and the installed) welcome directory. */
export interface WelcomeVersionFile {
  /** Tutorial version; the boot copy replaces the installed dir when it differs. */
  version: string;
  /** Shot-manifest version; user-refreshed `shots/` survive an upgrade only while it is unchanged. */
  shotManifestVersion?: string | number;
}
