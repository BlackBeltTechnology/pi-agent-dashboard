/**
 * Client entry barrel for the codegraph-plugin.
 *
 * Exports ONLY the eager slot component (the folder row, hot in the sidebar) and the i18n catalog. The dialog and the
 * global settings section are lazy claims (`module` in the manifest) and must NOT be exported from here.
 * See change: add-codegraph-code-plane.
 */
export { catalog } from "../i18n.js";
export { CodegraphFolderSection } from "./CodegraphFolderSection.js";
