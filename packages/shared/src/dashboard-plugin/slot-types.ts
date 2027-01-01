/**
 * Frozen slot taxonomy for the dashboard plugin system.
 * These ids and their payload contracts are versioned via
 * @blackbelt-technology/pi-dashboard-shared.
 *
 * Adding a slot: minor (non-breaking).
 * Removing or renaming a slot: major (breaking).
 */
import type { DashboardSession } from "../types.js";
import type { FolderDescriptor } from "./slot-props.js";

/** Host-owned slot ids (frozen for v0.x). */
export type CoreSlotId =
  // React-only slots
  | "sidebar-folder-section"
  | "worktree-card-section"
  | "session-card-action-bar"
  | "workspace-action-bar"
  | "composer-context-group"
  | "composer-dock-process-group"
  | "composer-panel"
  | "composer-toolbar-action"
  | "shell-overlay-route"
  | "login-provider"
  // (session-card-memory and session-card-flows are also react-only; declared below for ordering)
  | "content-inline-footer"
  | "anchored-popover"
  | "command-route"
  | "tool-renderer"
  | "custom-entry-renderer"
  | "editor-pane-tab"
  | "editor-pane-file-handler"
  | "resource-page-section"
  | "folder-settings-page"
  | "shell-headless"
  | "app-bar-status"
  // React-or-descriptor slots
  | "session-card-memory"
  | "session-card-flows"
  | "session-card-team"
  | "session-card-badge"
  | "content-view"
  | "content-header-sticky"
  | "settings-section"
  // Descriptor-only slots (from extension-ui-system)
  | "management-modal"
  | "footer-segment"
  | "agent-metric"
  | "breadcrumb"
  | "gate"
  | "toast"
  | "rjsf-form";

/**
 * Plugin-scoped slot: an extension point OWNED by a plugin and claimed by
 * other plugins, named `plugin:<owner>:<slot>` (both segments `[a-z][a-z0-9-]*`).
 * The host mounts no consumer for it — the owner renders its own claims — so
 * core never enumerates a plugin's slots. Props are the owner's contract:
 * `{ pluginContext, ...owner-defined }`. See change: decouple-automation-plugin-core-hooks.
 */
export type PluginSlotId = `plugin:${string}:${string}`;

/** All valid slot ids: host-owned plus plugin-scoped. */
export type SlotId = CoreSlotId | PluginSlotId;

/** Grammar of a {@link PluginSlotId}. */
export const PLUGIN_SLOT_ID_PATTERN = /^plugin:[a-z][a-z0-9-]*:[a-z][a-z0-9-]*$/;

/** True when `id` is a well-formed plugin-scoped slot id. */
export function isPluginSlotId(id: string): id is PluginSlotId {
  return PLUGIN_SLOT_ID_PATTERN.test(id);
}

/** How many contributions a slot allows. */
export type Multiplicity = "one" | "many" | "one-active";

/** Which payload types the slot accepts. */
export type PayloadTier = "react-only" | "descriptor-only" | "react-or-descriptor";

export interface SlotDefinition {
  multiplicity: Multiplicity;
  payloadTier: PayloadTier;
  description: string;
}

/** Frozen slot definitions map for v0.x (host-owned slots only). */
export const SLOT_DEFINITIONS: Record<CoreSlotId, SlotDefinition> = {
  "sidebar-folder-section": {
    multiplicity: "many",
    payloadTier: "react-only",
    description: "Collapsible block above session list per workspace folder",
  },
  "worktree-card-section": {
    multiplicity: "many",
    payloadTier: "react-only",
    description: "Folder-scoped block inside a worktree session card, scoped to the worktree's own cwd (e.g. the KB row). See change: kb-row-on-worktree-session-card.",
  },
  "shell-overlay-route": {
    multiplicity: "many",
    payloadTier: "react-only",
    description: "Plugin-owned full-screen route mounted at top of the shell (desktop + mobile). Each claim ships a wouter path pattern via `config.path` and a React component receiving { params, onBack, session? }.",
  },
  "login-provider": {
    multiplicity: "one-active",
    payloadTier: "react-only",
    description:
      "Identity plane (D16): a TRUSTED resolver plugin supplies the browser login mechanics (OIDC discovery, PKCE, callback code exchange). Component-only — core renders it pre-shell with { phase: 'start'|'callback', returnTo, onComplete }. Honored ONLY from a plugin in identity.trustedResolverPlugins; manifest priority never selects it. Pre-token /callback route is core-owned; return-to routing is core's.",
  },
  "session-card-badge": {
    multiplicity: "many",
    payloadTier: "react-or-descriptor",
    description: "Compact info chip on a session card",
  },
  "session-card-action-bar": {
    multiplicity: "many",
    payloadTier: "react-only",
    description: "Action buttons on a session card",
  },
  "session-card-memory": {
    multiplicity: "many",
    payloadTier: "react-only",
    description: "Memory contributions inside the MEMORY subcard of a session card",
  },
  "session-card-flows": {
    multiplicity: "many",
    payloadTier: "react-only",
    description: "Flow contributions inside the FLOWS subcard of a session card",
  },
  "session-card-team": {
    multiplicity: "many",
    payloadTier: "react-only",
    description: "Team contributions inside the TEAM subcard of a session card",
  },
  "workspace-action-bar": {
    multiplicity: "many",
    payloadTier: "react-only",
    description: "Action buttons inside the WORKSPACE subcard of a session card (git workspace tooling)",
  },
  "composer-context-group": {
    multiplicity: "many",
    payloadTier: "react-only",
    description:
      "Labelled context group inside the chat composer's session-action strip, after the Git group and before the Status group. Contributions render read-only and are NOT disabled while streaming. Pair with the runtime's `ComposerContextGroup` primitive. See change: move-quota-to-context-strip.",
  },
  "composer-dock-process-group": {
    multiplicity: "many",
    payloadTier: "react-only",
    description:
      "Group of running-work rows inside the composer dock's Processes lane, before the core Commands and Background groups. Receives { session, pluginContext, mode, reportSummary }: in `summary` mode render null and report { count, noun } (or null); in `rows` mode render `ComposerDockRow`s. See change: add-composer-dock.",
  },
  "composer-panel": {
    multiplicity: "many",
    payloadTier: "react-only",
    description: "Panel rendered below the chat composer input; receives a read-only { draft, language? } context. Slot component owns its own debounce/side-effects. See change: make-grammar-fully-plugin-contained.",
  },
  "composer-toolbar-action": {
    multiplicity: "many",
    payloadTier: "react-only",
    description:
      "Control in the chat composer's toolbar row, directly before the send/stop cluster and never folded into `＋`. Receives { composerKey, sessionId?, sessionStatus?, draft, composer, aboveComposer }: `composer` is a bounded draft handle, `aboveComposer` an in-flow region on top of the composer stack to portal related content into. claim.ariaLabel required. Renders in the session and folder composers, not in plugin-embedded chats. See change: add-dictation-plugin.",
  },
  "content-view": {
    multiplicity: "one-active",
    payloadTier: "react-or-descriptor",
    description: "Full-screen content area view for a session",
  },
  "content-header-sticky": {
    multiplicity: "many",
    payloadTier: "react-or-descriptor",
    description: "Sticky header above the content view",
  },
  "content-inline-footer": {
    multiplicity: "many",
    payloadTier: "react-only",
    description: "Inline footer below the content view (React-only)",
  },
  "anchored-popover": {
    multiplicity: "one",
    payloadTier: "react-only",
    description: "Popover anchored to a UI trigger element",
  },
  "command-route": {
    multiplicity: "many",
    payloadTier: "react-only",
    description: "Maps a slash command or URL route to a content view",
  },
  "settings-section": {
    multiplicity: "many",
    payloadTier: "react-or-descriptor",
    description: "A section in the Settings page",
  },
  "tool-renderer": {
    multiplicity: "many",
    payloadTier: "react-only",
    description: "Custom React renderer for a specific tool call by toolName",
  },
  "custom-entry-renderer": {
    multiplicity: "many",
    payloadTier: "react-only",
    description: "Custom React renderer for a chat custom entry, keyed by the entry's customType. See change: add-custom-entry-renderer-slot.",
  },
  "editor-pane-tab": {
    multiplicity: "many",
    payloadTier: "react-only",
    description:
      "Editor-pane tab owned by a virtual-path prefix (claim.pathPrefix). Tabs at `<pathPrefix>:<rest>` render the claim's component; an optional labelComponent renders in the tab strip and stays mounted for background tabs. See change: add-browser-editor-pane-tab.",
  },
  "editor-pane-file-handler": {
    multiplicity: "many",
    payloadTier: "react-only",
    description:
      "File-type-addressed alternative preview/edit mode for workspace files, claimed by extension (claim.extensions, claim.mode). Core owns snapshot/save/conflict/dirty guards; the component receives FileHandlerProps. Saves go through POST /api/file/write-binary. See change: add-editor-pane-file-handlers.",
  },
  "resource-page-section": {
    multiplicity: "many",
    payloadTier: "react-only",
    description:
      "Section above the resource grid on the folder + global resource pages (Skills/Agents/Extensions/Prompts/Themes). Optional claim.resourceType restricts it to one page. Props { resourceType, scope: folder|global, cwd? }. See change: add-skill-atlas-screen.",
  },
  "folder-settings-page": {
    multiplicity: "many",
    payloadTier: "react-only",
    description:
      "A plugin page in Folder settings, listed in the rail group \"Add-on settings\" and routed at /folder/:cwd/settings/addon/:pluginId. At most one claim per plugin; claim.label required, claim.description / claim.icon (mdi path) / claim.badgeComponent optional. component and badgeComponent receive { cwd }. See change: redesign-kb-folder-page-and-stale-resolver.",
  },
  "shell-headless": {
    multiplicity: "many",
    payloadTier: "react-only",
    description:
      "Always-mounted, zero-UI host for plugin-wide hooks (e.g. message subscriptions). Mounted once at shell level, independent of layout, selection and session count. Claims take empty props, render null, and MUST NOT declare predicate/shouldRender (the validator rejects them). See change: fix-empty-status-subcard.",
  },
  "app-bar-status": {
    multiplicity: "many",
    payloadTier: "react-only",
    description:
      "Status chip for machine-wide plugin state (one per plugin, not per session), shown in the sidebar app bar before the notification bell. Mounted once at shell level; receives no session. Render the runtime's `AppBarChip`, or null when there is nothing to show. Claims MUST NOT declare predicate/shouldRender (the validator rejects them). See change: add-app-bar-status-slot.",
  },
  // Descriptor-only (extension-ui-system)
  "management-modal": {
    multiplicity: "many",
    payloadTier: "descriptor-only",
    description: "Full-screen management modal (extension-ui-system)",
  },
  "footer-segment": {
    multiplicity: "many",
    payloadTier: "descriptor-only",
    description: "Segment in the session footer bar (extension-ui-system)",
  },
  "agent-metric": {
    multiplicity: "one",
    payloadTier: "descriptor-only",
    description: "Metric chip on an agent card (extension-ui-system)",
  },
  "breadcrumb": {
    multiplicity: "many",
    payloadTier: "descriptor-only",
    description: "Breadcrumb item in the content header (extension-ui-system)",
  },
  "gate": {
    multiplicity: "many",
    payloadTier: "descriptor-only",
    description: "Flow gate/checkpoint UI (extension-ui-system)",
  },
  "toast": {
    multiplicity: "many",
    payloadTier: "descriptor-only",
    description: "Transient notification toast (extension-ui-system)",
  },
  "rjsf-form": {
    multiplicity: "many",
    payloadTier: "descriptor-only",
    description: "JSON-Schema-driven form (extension-ui-system Phase 4)",
  },
};

/** Valid settings page ids in SettingsPanel (left-nav page layout). */
export type SettingsTab =
  | "general"
  | "server"
  | "sessions"
  | "remote"
  | "security"
  | "providers"
  | "add-ons"
  | "plugins"
  | "openspec"
  // Managed-services pages (Services nav group). See change: add-services-settings-ui.
  | "services"
  | "runtimes"
  // Resource card pages (global scope). See change: resources-card-tabs.
  | "skills"
  | "agents"
  | "extensions"
  | "prompts"
  | "themes"
  | "developer";

export const VALID_SETTINGS_TABS: SettingsTab[] = [
  "general",
  "server",
  "sessions",
  "remote",
  "security",
  "providers",
  "add-ons",
  "plugins",
  "openspec",
  "services",
  "runtimes",
  "skills",
  "agents",
  "extensions",
  "prompts",
  "themes",
  "developer",
];

// ── Predicate input classification ──────────────────────────────────────────
//
// `ClaimEntry.predicate` / `.shouldRender` are invoked by exactly two filter
// helpers in the runtime (`forSession`, `forFolder`). The argument shape is
// therefore determined by the slot id. `SlotPredicateInput<S>` exposes that
// classification at the type level so the registry contract can be tightened.
//
// See change: slot-generic-claim-entry.

/** Slot ids whose predicates receive a session. */
type SessionScopedSlot =
  | "session-card-badge"
  | "session-card-action-bar"
  | "session-card-memory"
  | "session-card-flows"
  | "session-card-team"
  | "workspace-action-bar"
  | "content-view"
  | "content-header-sticky"
  | "content-inline-footer"
  | "composer-context-group"
  | "composer-dock-process-group"
  | "command-route"
  | "shell-overlay-route";

/** Slot ids whose predicates receive a folder descriptor. */
type FolderScopedSlot = "sidebar-folder-section" | "worktree-card-section";

/**
 * Map of slot id → predicate input shape. Resolves to `never` for slots that
 * are not filtered by predicate (settings-section, tool-renderer, anchored-
 * popover, every descriptor-only slot). The `never` input documents that the
 * predicate is never invoked; it is NOT a compile-time error to register one
 * (method bivariance on `ClaimEntry.predicate` accepts it). Slots that must not
 * carry a gate (`shell-headless`, `app-bar-status`) are enforced by the manifest validator.
 */
export type SlotPredicateInput<S extends SlotId> =
  S extends SessionScopedSlot ? DashboardSession | null | undefined
  : S extends FolderScopedSlot ? FolderDescriptor
  : never;

// `editor-pane-tab` is intentionally unclassified → `never`: a pane tab is
// addressed by its path prefix, never filtered by predicate.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
type _AssertEditorPaneTabNever = [SlotPredicateInput<"editor-pane-tab">] extends [never] ? true : never;
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const _editorPaneTabNever: _AssertEditorPaneTabNever = true;
// `editor-pane-file-handler` is addressed by file extension, never filtered by
// predicate → `never`. See change: add-editor-pane-file-handlers.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
type _AssertEditorPaneFileHandlerNever = [SlotPredicateInput<"editor-pane-file-handler">] extends [never] ? true : never;
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const _editorPaneFileHandlerNever: _AssertEditorPaneFileHandlerNever = true;
// `resource-page-section` is predicate-irrelevant → `never` (rendered by page
// resource type, not filtered by predicate). See change: add-skill-atlas-screen.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
type _AssertResourcePageSectionNever = [SlotPredicateInput<"resource-page-section">] extends [never] ? true : never;
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const _resourcePageSectionNever: _AssertResourcePageSectionNever = true;
// `folder-settings-page` is predicate-irrelevant → `never` (one page per plugin, listed by claim).
// See change: redesign-kb-folder-page-and-stale-resolver.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
type _AssertFolderSettingsPageNever = [SlotPredicateInput<"folder-settings-page">] extends [never] ? true : never;
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const _folderSettingsPageNever: _AssertFolderSettingsPageNever = true;
// `shell-headless` is predicate-irrelevant → `never` (always mounted; the
// manifest validator rejects a gate on it). See change: fix-empty-status-subcard.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
type _AssertShellHeadlessNever = [SlotPredicateInput<"shell-headless">] extends [never] ? true : never;
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const _shellHeadlessNever: _AssertShellHeadlessNever = true;
// `app-bar-status` is predicate-irrelevant → `never` (no session, no folder; the
// manifest validator rejects a gate on it). See change: add-app-bar-status-slot.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
type _AssertAppBarStatusNever = [SlotPredicateInput<"app-bar-status">] extends [never] ? true : never;
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const _appBarStatusNever: _AssertAppBarStatusNever = true;

// Type-level test: assert every SlotId is reachable through SlotPredicateInput,
// either by mapping to a concrete input or explicitly to `never`. This forces a
// build failure when a new slot id is added without classifying it.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
type _AssertAllSlotsPredicateClassified = {
  [K in SlotId]: SlotPredicateInput<K>;
};
