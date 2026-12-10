/**
 * The ONE list of `data-tour` anchors the tutorial and the capture builder reference. Each id is an
 * attribute in dashboard source (`data-tour="<id>"`, attribute-only, zero behaviour); the lint test
 * (`__tests__/tour-anchors.test.ts`) fails when a listed id disappears from source (renamed/removed
 * component) and when source carries a `data-tour` id that is not listed here.
 *
 * Scheme: the twelve Anatomy parts are `<LETTER>-<kebab-name>` (A–L, in the order of the Anatomy
 * section); shot targets are plain kebab names. To add one: put `data-tour="<id>"` on the element,
 * add it below, and (shot targets) add the capture entry in the shot manifest.
 *
 * Notes on where an anchor sits (first match wins for the capture builder; some repeat per folder / session):
 *  - `D-folder-group` / `E-directory-card`: every pinned folder in the sidebar list.
 *  - `F-session-card`: every desktop session card.
 *  - `H-context-ring`: the desktop header trigger (the mobile button is not anchored).
 *  - `K-composer-status`: the composer dock root (the strip above the composer: changes / processes / queue chips).
 *    It is `hidden` while every lane is empty, so a capture entry must seed content.
 *
 * See change: add-welcome-tutorial (task 5.1).
 */

/** Anatomy parts A–L, in tutorial order (welcome-tutorial spec: "Anatomy labels parts"). */
export const ANATOMY_PARTS = [
  { letter: "A", id: "A-header-bar", part: "header bar" },
  { letter: "B", id: "B-filter-bar", part: "filter bar" },
  { letter: "C", id: "C-add-actions", part: "add actions" },
  { letter: "D", id: "D-folder-group", part: "folder groups" },
  { letter: "E", id: "E-directory-card", part: "directory card" },
  { letter: "F", id: "F-session-card", part: "session card" },
  { letter: "G", id: "G-session-header", part: "session header" },
  { letter: "H", id: "H-context-ring", part: "header context ring" },
  { letter: "I", id: "I-transcript", part: "transcript" },
  { letter: "J", id: "J-editor-rail", part: "editor rail" },
  { letter: "K", id: "K-composer-status", part: "composer status strip" },
  { letter: "L", id: "L-composer", part: "composer" },
] as const;

/** Whole-surface capture targets (shots), outside the anatomy lettering. */
export const SHOT_TARGETS = [
  { id: "providers-list", what: "Settings ▸ Models ▸ Providers connected list" },
  { id: "model-roles-page", what: "Model roles grid" },
  { id: "kb-settings-page", what: "per-folder Knowledge base settings page" },
  { id: "pairing-dialog", what: "device pairing approval dialog (panel)" },
  { id: "add-folder-dialog", what: "Add folders dialog (panel)" },
  { id: "mobile-shell", what: "mobile layout shell" },
] as const;

export type AnatomyAnchorId = (typeof ANATOMY_PARTS)[number]["id"];
export type AnatomyLetter = (typeof ANATOMY_PARTS)[number]["letter"];
type ShotTargetId = (typeof SHOT_TARGETS)[number]["id"];
export type TourAnchorId = AnatomyAnchorId | ShotTargetId;

/** Every anchor id. */
export const TOUR_ANCHORS: readonly TourAnchorId[] = [...ANATOMY_PARTS.map((p) => p.id), ...SHOT_TARGETS.map((s) => s.id)];

/** The letter of an Anatomy part. Later chapters call this (`partLetter("E-directory-card")`), never hard-code a letter. */
export function partLetter(id: AnatomyAnchorId): AnatomyLetter {
  const part = ANATOMY_PARTS.find((p) => p.id === id);
  if (!part) throw new Error(`unknown anatomy part: ${id}`);
  return part.letter;
}
