/**
 * Client entry barrel for the browser-plugin.
 *
 * Exports the components referenced by the `pi-dashboard-plugin` manifest
 * claims: BrowserSettings, BrowserRelayBadge (`app-bar-status` menu chip), BrowserRelayFeed (`shell-headless` store feeder) and the
 * `editor-pane-tab` pair BrowserPaneTab / BrowserTabLabel. `OperatorHostCarrier` is
 * lazy-mounted by `BrowserRelayFeed` (Electron only). The generated
 * plugin-registry imports these by name.
 * See change: add-browser-relay; add-browser-editor-pane-tab.
 */
export { catalog } from "../i18n.js";

export { BrowserRelayBadge } from "./BrowserRelayBadge.js";
export { BrowserRelayFeed } from "./BrowserRelayFeed.js";
export { BrowserTabLabel } from "./BrowserTabLabel.js";
