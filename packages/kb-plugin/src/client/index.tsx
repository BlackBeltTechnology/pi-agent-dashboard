/**
 * Client entry barrel for the kb-plugin.
 *
 * Exports the slot components referenced by the `pi-dashboard-plugin` manifest
 * claims. The generated plugin-registry imports these by name.
 * See change: add-kb-folder-slot; redesign-kb-folder-page-and-stale-resolver.
 */
export { catalog } from "../i18n.js";
export { FolderKbSection } from "./FolderKbSection.js";
export { KbPageBadge } from "./KbPageBadge.js";
export { kbSearchSummary } from "./kbSearchSummary.js";
