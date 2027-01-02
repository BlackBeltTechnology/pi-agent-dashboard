import type { SettingsTab, SlotId } from "./slot-types.js";

/**
 * A single slot claim in a plugin manifest.
 */
/**
 * `settings-section` nav promotion hint. Strings are stored NFKC-normalised
 * and trimmed; `label` ≤ 40 and `description` ≤ 200 chars; no Unicode Cc/Cf.
 * See change: promote-model-roles-settings.
 */
export interface SettingsNavHint {
  group: string;
  label: string;
  description?: string;
  order?: number;
}

/**
 * `settings-section` placement: where the host shows the plugin's settings.
 *  - `addons` (default): its own page, listed in Add-on settings;
 *  - `rail`: its own page, listed in a rail group (allowlisted, first-party only);
 *  - `embed`: a section on a built-in page (allowlisted, first-party only).
 * `/settings/plugins/<id>` exists for every kind. A `nav` hint without `placement` is read as `rail`.
 * See change: settings-plugin-page-placement-seam.
 */
export type SettingsPlacement =
  | { kind: "addons" }
  | { kind: "rail"; group: string; label: string; description?: string; order?: number }
  | { kind: "embed"; page: string; title: string; order?: number };

export interface PluginClaim {
  /** The slot this claim targets. */
  slot: SlotId;
  /** Exported component name from the plugin's client entry (for React slots). */
  component?: string;
  /**
   * Package-relative path (`./…`) of a client module that exports `component`.
   * When set, the generated registry loads the component lazily (a separate
   * chunk fetched the first time the claim renders) instead of importing it
   * statically from the plugin's main client entry. The main entry MUST NOT
   * export `component` (a static path would pin the module into the eager
   * bundle); `predicate` / `shouldRender` / `labelComponent` still resolve from
   * the main entry. Requires a dashboard that understands `module` — an older
   * dashboard ignores it and fails the build on the missing main-entry export.
   * See change: lazy-plugin-claim-modules.
   */
  module?: string;
  /** Route command for "command-route" slot (e.g. "/specs"). */
  command?: string;
  /** Trigger id for "anchored-popover" slot. */
  trigger?: string;
  /** toolName for "tool-renderer" slot. */
  toolName?: string;
  /**
   * `customType` for `custom-entry-renderer` slot. Matched by EXACT equality
   * against a chat custom row's `customType`. Two plugins claiming the same
   * value is a fatal load-time collision.
   *
   * See change: add-custom-entry-renderer-slot.
   */
  customType?: string;
  /**
   * For `editor-pane-tab` slot: the virtual-path prefix this claim owns.
   * Tabs whose path is `<pathPrefix>:<rest>` render the claim's `component`.
   * Must match `^[a-z][a-z0-9-]{1,31}$`; the built-in `diff`/`term`/`url`/
   * `live` are reserved; two plugins claiming one prefix fail registry
   * generation. See change: add-browser-editor-pane-tab.
   */
  pathPrefix?: string;
  /**
   * For `editor-pane-file-handler` slot: claim id, `^[a-z][a-z0-9-]{0,31}$`,
   * unique within the plugin. The claim is addressed as `<pluginId>/<id>`.
   * See change: add-editor-pane-file-handlers (D1).
   */
  id?: string;
  /**
   * For `editor-pane-file-handler`: non-empty list of lower-case single-segment
   * extensions (`^\.[a-z0-9][a-z0-9+-]{0,15}$`). Text-backed or frozen-deny-listed
   * extensions (`isUnclaimableHandlerExt`) are rejected.
   */
  extensions?: string[];
  /** For `editor-pane-file-handler`: `"preview"` (read-only) or `"edit"` (may save). */
  mode?: "preview" | "edit";
  /**
   * For `editor-pane-file-handler`: switcher label, ≤ 40 chars. For `folder-settings-page`: the
   * page's rail label and PageHeader title (required, ≤ 40 chars).
   */
  label?: string;
  /** For `folder-settings-page`: PageHeader description, ≤ 200 chars. See change: redesign-kb-folder-page-and-stale-resolver. */
  description?: string;
  /**
   * For `folder-settings-page`: exported component name rendered inside the page's rail item
   * (props `{ cwd }`, e.g. a warning pill). See change: redesign-kb-folder-page-and-stale-resolver.
   */
  badgeComponent?: string;
  /** For `composer-toolbar-action` (required): accessible name of the claim's control group. See change: add-dictation-plugin. */
  ariaLabel?: string;
  /** For `editor-pane-file-handler`: keep the instance alive across tab switches; `max` 1..3. */
  keepAlive?: { max: number };
  /** For `editor-pane-file-handler`: size ceiling in bytes, ≤ HANDLER_MAX_BYTES (128 MiB); default = ceiling. */
  maxBytes?: number;
  /** For `editor-pane-file-handler`: first-overwrite notice text, ≤ 300 chars. */
  firstOverwriteNotice?: string;
  /** For `editor-pane-file-handler` edit mode: `<stem>.<copySuffix>.<ext>` suffix, `^[a-z][a-z0-9-]{1,31}$` (required for edit). */
  copySuffix?: string;
  /**
   * For `editor-pane-file-handler` edit mode: native-format extensions a save may create as a NEW sibling
   * `<stem><ext>` next to the tab's file (never-overwrite). Same per-extension rules as `extensions`, disjoint
   * from them; edit claims only. An older runtime drops the key (saves then go to the device).
   * See change: extend-craft-web-to-all-apps (D6).
   */
  siblingExtensions?: string[];
  /**
   * For `editor-pane-file-handler`: `true` = saves require the plugin's
   * `ctx.registerFileValidator` validator; fail closed (503) while it is not loaded.
   */
  validator?: boolean;
  /**
   * For `resource-page-section` slot: restrict the section to one resource
   * page (`skill` | `agent` | `extension` | `prompt` | `theme`). Absent = every
   * resource page. See change: add-skill-atlas-screen.
   */
  resourceType?: "skill" | "agent" | "extension" | "prompt" | "theme";
  /**
   * For `editor-pane-tab` slot: optional exported component name rendered as
   * the tab-strip label (props: `{ path, session, pluginContext }`). Stays
   * mounted while the tab is in the background. See change: add-browser-editor-pane-tab.
   */
  labelComponent?: string;
  /**
   * For "settings-section" slot: which SettingsPanel tab to render in.
   * Defaults to "general" if omitted.
   */
  tab?: SettingsTab;
  /**
   * For "settings-section" slot: optional request to PROMOTE the owning
   * plugin's settings page into a host nav group. Placement only — the page
   * still lives at `/settings/plugins/<id>`. The validator shape-checks and
   * drops an invalid hint with a warning (never fatal); whether a valid hint
   * is honoured (group allowlist, first-party scope, reserved labels) is the
   * host's decision.
   *
   * See change: promote-model-roles-settings.
   */
  nav?: SettingsNavHint;
  /**
   * For "settings-section" slot: where the host shows this plugin's settings
   * (see `SettingsPlacement`). Normalised by the validator; a valid `nav`
   * without `placement` is projected as `{ kind: "rail", ...nav }`.
   * See change: settings-plugin-page-placement-seam.
   */
  placement?: SettingsPlacement;
  /**
   * URL path pattern (wouter syntax, must start with "/") for the
   * `shell-overlay-route` slot. First-class field so the slot consumer
   * has a typed contract instead of digging through `config`.
   * Example: "/session/:sid/flow/:flowId/agent/:agentId".
   *
   * See change: fix-flows-plugin-polish (path-as-first-class-claim-field).
   */
  path?: string;
  /**
   * For `shell-overlay-route` claims: which URL parameter holds the session
   * id. The slot consumer uses this to resolve the parent session metadata
   * via `useShellSession`. Defaults to "sid" when omitted.
   *
   * See change: fix-flows-plugin-polish (path-as-first-class-claim-field).
   */
  sessionParam?: string;
  /**
   * Shell navigation depth a `shell-overlay-route` occupies for the
   * depth-aware back action: `1` = detail (back → cards), `2` = overlay-on-
   * detail (back → declared `parentPath`, else cards). When omitted, the route
   * is treated as `depth: 2` and the validator emits a non-fatal warning.
   *
   * See change: fix-plugin-and-scoped-back-navigation.
   */
  depth?: 1 | 2;
  /**
   * For `depth: 2` `shell-overlay-route` claims: the wouter path pattern the
   * back action returns to. `:params` are interpolated from the current route
   * match; when a required `:param` is not present in the match (e.g. a run
   * URL that omits the parent's cwd) the back target degrades to `/`. When
   * omitted, a `depth: 2` route's back target defaults to `/`.
   *
   * See change: fix-plugin-and-scoped-back-navigation.
   */
  parentPath?: string;
  /**
   * How a `shell-overlay-route` claim is presented. Defaults to `"dialog"`.
   *
   * - `"dialog"` — the shell renders the claim in a route-backed overlay: a
   *   `Dialog` over a plain backdrop on desktop, and the `MobileShell` depth
   *   slide on mobile. The URL stays canonical either way, so deep links, the
   *   browser back button, and `depth`/`parentPath` all still apply.
   *
   *   The launching route is NOT kept mounted behind the dialog. A route-backed
   *   dialog moves the URL to its own path, so the launching route stops
   *   matching and cannot render. The guarantee is that DISMISSAL returns to
   *   it — not that it stays visible.
   *
   * - `"page"` — the claim takes the full viewport on BOTH desktop and
   *   mobile, outside the `MobileShell` panel. Opting out of the dialog opts
   *   out of the mobile depth slide too: a surface that declares it needs the
   *   whole viewport needs it on a phone most of all, and rendering it inside
   *   a depth-1 detail panel would reintroduce exactly the constraint the
   *   opt-out exists to escape.
   *
   * Declare `"page"` only for width-hungry surfaces (boards, wide tables) that
   * a dialog would visibly cramp. `depth` remains REQUIRED for `"page"` claims —
   * it is the only thing driving their back action. `parentPath` follows the
   * ordinary rule (required when `depth: 2`), not an extra `"page"` condition.
   *
   * NOTE: a claim nested under `/folder/:cwd` or `/session/:id` MUST NOT declare
   * `depth: 1`. The history fast-path needs a strictly shallower predecessor, so
   * a surface at the same depth as its own parent falls through to the depth-1
   * default `/` — ejecting the user from the folder or session it was opened
   * from. Declare `depth: 2` plus a `parentPath` naming that parent.
   *
   * `"content"` renders the claim in the shell content area beside the
   * sidebar (like the OpenSpec board) and in the mobile detail panel at its
   * declared `depth`; `depth` is REQUIRED for it.
   *
   * See change: add-route-backed-overlay-dialogs, add-plugin-app-host.
   */
  presentation?: "page" | "dialog" | "content";
  /** Slot-specific extra config (escape hatch — prefer first-class fields). */
  config?: Record<string, unknown>;
  /**
   * Optional exported predicate function name for filtering contributions.
   * Answers "does this claim apply to this target?" — a claim failing its
   * predicate is removed from the slot's claim list entirely.
   */
  predicate?: string;
  /**
   * Optional exported sync function name. Answers "will this claim's component
   * produce visible output for this target?" — a claim whose shouldRender
   * returns false is NOT mounted and counts as absent for the wrapper-gate
   * helpers (e.g. `useSlotHasClaimsForSession`), so parent subcards hide
   * cleanly. Use when the component conditionally returns `null` based on
   * dynamic state (e.g. "extension not installed"). MUST be synchronous.
   *
   * See change: auto-hide-empty-session-subcards.
   */
  shouldRender?: string;
  /**
   * `tool-renderer` claims only: when true the tool row starts EXPANDED while
   * its status is `running` (the card is the live progress surface). Replaces
   * the shell's hard-coded per-tool auto-expand. Absent = false.
   * See change: decouple-plugins-from-core (design D5 item 7).
   */
  expandWhileRunning?: boolean;
  /**
   * `tool-renderer` claims only: exported sync predicate name
   * `(toolDetails, session) => boolean` that says the row's result never reached
   * this browser; the shell then shows its neutral "recovered" badge. `session`
   * is `ToolContext.session`. MUST be synchronous.
   * See change: decouple-plugins-from-core (design D5 item 7).
   */
  resultPending?: string;
  /**
   * `tool-renderer` claims only: exported sync fn name `(args) => string` giving the
   * collapsed-row summary (and tool-group line) of the claimed tool. A throw falls back
   * to the generic summary (one warning). MUST be synchronous.
   * See change: externalize-flows-and-subagents (D3).
   */
  summary?: string;
  /** `tool-renderer` claims: MDI path data for the claimed tool's collapsed-row icon. `folder-settings-page` claims: MDI path data for the page's rail icon. */
  icon?: string;
  /**
   * `tool-renderer` claims only: the `toolCalls` display-preference category
   * that hides/shows the claimed tool: a core key (`read` | `bash` | `edit` |
   * `generic`) or a category this plugin declares in `toolCallCategories`.
   */
  displayCategory?: string;
  /**
   * `tool-renderer` claims only: exported sync predicate name
   * `(toolDetails, session) => boolean`. True = a COMPLETE row opens expanded
   * (mount seed, and on each running→complete transition until the user toggles).
   * A throw or non-boolean counts as false. MUST be synchronous.
   * See change: add-agent-control-renderer (design D3).
   */
  expandWhenComplete?: string;
  /**
   * `tool-renderer` claims only: exported sync fn name
   * `(toolDetails, session) => { state: "queued" | "stopped"; label?: string } | undefined`.
   * `queued` replaces the spinner/elapsed badge of a RUNNING row with a static
   * clock + label; `stopped` replaces the success check of a non-error terminal
   * row with a neutral stop glyph. Error and elided rows are never overridden.
   * MUST be synchronous. See change: subagent-queue-visibility (design D2).
   */
  rowStatus?: string;
  /**
   * `tool-renderer` claims only: exported fn name
   * `({ sessionId, toolCallId, toolDetails }) => boolean` consulted BEFORE the
   * row's own abort and before an enclosing burst-group stop controller.
   * `true` consumes the click; otherwise the existing stop path runs.
   * See change: subagent-queue-visibility (design D2).
   */
  stop?: string;
  /**
   * `tool-renderer` claims only: exported fn name
   * `(toolDetails) => string | undefined` supplying the row stop's accessible
   * label. See change: subagent-queue-visibility (design D2).
   */
  stopLabel?: string;
}

/**
 * Declarative requirements a plugin has on its environment.
 * Probed by the dashboard-plugin-runtime; surfaced in PluginStatus.requirements.
 *
 * Names are matched against pi extensions (via /api/packages/installed),
 * binaries (via the shared ToolRegistry), and named service probes from a
 * closed built-in registry. Plugins SHALL NOT register additional service
 * names in V1.
 *
 * See change: add-plugin-activation-ui (Layer 1.5).
 */
/**
 * Operating systems a plugin can name in `requires.platforms` and the manifest
 * `platforms` list (the values of Node's `process.platform` the dashboard supports).
 * See change: add-platform-scoped-plugin-requirements.
 */
export type PluginPlatform = "darwin" | "linux" | "win32";

/** Per-OS requirement entry: the same lists as `PluginRequirements`, minus `platforms`. */
export type PlatformRequirements = Omit<PluginRequirements, "platforms">;

export interface PluginRequirements {
  /** pi extension package identifiers (matched via the same logic
      RECOMMENDED_EXTENSIONS uses: name / id / source / displayName). */
  piExtensions?: string[];
  /**
   * Minimum installed version per pi extension package name (semver range,
   * e.g. `">=0.7.0"`). An unmet range is listed in `missingRequirements` as
   * `<name> <range>`. A git/local install without a valid version counts as
   * satisfied (warning in plugin status). See change: move-subagents-to-plugin (D9).
   */
  piExtensionVersions?: Record<string, string>;
  /** Binaries that must resolve on PATH via the tool-registry. */
  binaries?: string[];
  /** Named service probes (closed built-in registry; "model-proxy" only in V1). */
  services?: string[];
  /**
   * Absolute filesystem paths that must exist — the "where does this live"
   * question for a `.app`-bundled or otherwise non-PATH binary (e.g. iMCP's
   * `/Applications/iMCP.app/Contents/MacOS/imcp-server`, which the `binaries`
   * PATH probe cannot see). An entry MAY be a single `${<configKey>}`
   * placeholder resolved from the declaring plugin's own validated config
   * before probing; the key must exist in `configSchema` and resolve to an
   * absolute path, else the requirement is unsatisfied (never a throw). This
   * is a config read and an existence check only — never a shell expansion,
   * never an execution of the path.
   *
   * See change: add-apple-tools-imcp-plugin.
   */
  paths?: string[];
  /**
   * Per-OS requirements. The probe uses the union of the lists above and the
   * running OS's entry (de-duplicated by name); other OSes' entries are never
   * probed or reported. A key other than `darwin` / `linux` / `win32`, or a
   * nested `platforms`, is a validation error.
   * See change: add-platform-scoped-plugin-requirements.
   */
  platforms?: Partial<Record<PluginPlatform, PlatformRequirements>>;
}

/**
 * One project-type detection rule a plugin manifest MAY declare. `markers` are
 * root-anchored relative path patterns (1–3 segments, `*` inside a segment
 * only); the server matches them in one bounded, symlink-free walk of an
 * admitted folder.
 * See change: add-project-scoped-apps.
 */
export interface ProjectTypeRule {
  /** `^[a-z][a-z0-9-]{0,63}$`. */
  type: string;
  /** 1–16 patterns; a type matches when at least one marker matches. */
  markers: string[];
}

/**
 * Wire result of `GET /api/folder/project`. `source` describes where `types`
 * came from (not `id`, which only ever comes from the declaration file).
 * See change: add-project-scoped-apps.
 */
export interface FolderProject {
  id: string | null;
  types: string[];
  source: "declared" | "detected" | "none";
  /** Present (true) when an entry/pattern budget or the deadline cut detection short. */
  truncated?: true;
}

/**
 * One custom event group a plugin manifest MAY declare (`eventGroups`).
 * See change: externalize-flows-and-subagents (D4).
 */
export interface PluginEventGroup {
  /** Stable kebab-case group id (identity for persistence and merge). */
  id: string;
  label: string;
  /** Regular expression tested against a custom entry's `customType`; ≤ 256 chars. */
  pattern: string;
  /** Visibility when no explicit preference exists. */
  default: boolean;
}

/** One route tier a plugin manifest MAY declare (`routeTiers`); `path` is under `/api/plugins/<own id>/`. */
export interface PluginRouteTier {
  /** Uppercase HTTP method. */
  method: string;
  /** Fastify path PATTERN under `/api/plugins/<own id>/`. */
  path: string;
  tier: "observe" | "control" | "operate";
}

/** One MCP denylist entry a plugin manifest MAY declare (`mcpDenylist`); `pattern` is under `/api/plugins/<own id>/`. */
export interface PluginMcpDenylistEntry {
  pattern: string;
  /** Non-empty justification. */
  reason: string;
}

/**
 * One MCP tool a plugin manifest MAY declare (`mcpTools`): a permissive-JSON-body REST tool
 * bound to the plugin's own `/api/plugins/<id>/` prefix. The tier comes from the plugin's
 * `routeTiers` (undeclared → `operate`). See change: externalize-flows-and-subagents (task 7.11b).
 */
export interface PluginMcpTool {
  /** Tool name (`[a-z][a-z0-9_]{2,63}`); must not collide with a core tool. */
  name: string;
  /** Non-empty description. */
  description: string;
  /** Uppercase HTTP method. */
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Fastify path under `/api/plugins/<own id>/`. */
  path: string;
  annotations: { readOnlyHint: boolean; destructiveHint: boolean };
}

/**
 * One settings-search entry a plugin manifest MAY declare (`searchEntries`).
 * Durable public API: rendered as plain text only; `configKey` is compared
 * exactly against `data-config-key`, never used to build a selector.
 * See change: settings-hotfix (D2).
 */
export interface PluginSearchEntry {
  /** Result text, 1-80 chars. */
  label: string;
  /** `[A-Za-z0-9_.-]{1,100}`; the field carrying `data-config-key` to jump to. */
  configKey?: string;
  /** <=10 extra search terms of 1-40 chars. */
  keywords?: string[];
}

/** One session-card section a plugin manifest MAY declare (`cardSections`). */
export interface PluginCardSection {
  /** Section id (`[a-z0-9-]{1,64}`, not a core section id). */
  id: string;
  label: string;
  /** Session-card slot whose claims of this plugin the section gates. */
  slot: string;
}

/** One `toolCalls` display category a plugin manifest MAY declare (`toolCallCategories`). */
export interface PluginToolCallCategory {
  /** `[a-z][a-z0-9-]{0,31}`; never a core category. */
  id: string;
  label: string;
  /** Visibility when no `toolCalls.<id>` preference is stored. */
  default: boolean;
}

/**
 * The pi-dashboard-plugin manifest.
 * Declared as the `pi-dashboard-plugin` field in a package.json,
 * or as a top-level `dashboard-plugin.json` adjacent to package.json.
 */
export interface PluginManifest {
  /** Globally unique kebab-case plugin id. */
  id: string;
  /** Human-readable display name. */
  displayName: string;
  /**
   * Lower number = rendered earlier in multi-contribution slots.
   * Default 1000. First-party plugins use 100.
   */
  priority?: number;
  /** Relative path to the bundled client entry (from package root). The build-time source entry. */
  client?: string;
  /**
   * Package-relative path to a PREBUILT ES entry module for runtime delivery. Its directory is the
   * served asset root and must be a dedicated client output dir (not the package root, no server/bridge
   * entry inside). See change: decouple-plugins-from-core (design D10).
   */
  clientBundle?: string;
  /** Package-relative path to a prebuilt CSS file; must lie inside the `clientBundle` directory. */
  clientStyles?: string;
  /** Optional relative path to the server entry. */
  server?: string;
  /** Optional relative path to a pi-extension/bridge entry. */
  bridge?: string;
  /** Optional relative path to a JSON Schema 7 file for plugin config validation. */
  configSchema?: string;
  /**
   * Whether the plugin is enabled when `plugins.<id>.enabled` is unset in
   * `~/.pi/dashboard/config.json`. Defaults to true (the historical
   * `enabled !== false` behaviour). A plugin carrying real-user surface —
   * e.g. the browser relay driving the operator's SSO Chrome — sets
   * `defaultEnabled: false` so it ships opt-in.
   * Honoured by the server-side enabled checks (loader `isEnabled`, toggle
   * impact graph) and reported via `/api/health.plugins[].enabled`, which the
   * client's enabled-set consumes — no client change needed.
   * See change: add-browser-relay (GAP B).
   */
  defaultEnabled?: boolean;
  /** Slot claims. */
  claims: PluginClaim[];
  /**
   * Optional declarative requirements probed by the runtime and surfaced as
   * `PluginStatus.requirements` / `missingRequirements`.
   * See change: add-plugin-activation-ui (Layer 1.5).
   */
  requires?: PluginRequirements;
  /**
   * Operating systems the plugin supports (non-empty, no duplicates). On a host
   * whose OS is not listed the loader skips the server entry and claims, does
   * not probe `requires`, and reports `PluginStatus.unsupportedPlatform`.
   * Omitted = every OS. See change: add-platform-scoped-plugin-requirements.
   */
  platforms?: PluginPlatform[];
  /**
   * Env-style vault binding names this plugin reads through `ctx.vault`. A name
   * is readable only after the user approves the declaration in Settings; a
   * declaration added by an update needs its own approval. Capability contract,
   * not isolation. See change: add-credential-vault (D4).
   */
  vaultBindings?: string[];
  /**
   * Other plugin ids this plugin requires (hard, transitive). When a
   * dependency is missing from discovery or disabled in config, the loader
   * SHALL skip this plugin's server entry and surface the gap via
   * `PluginStatus.missingDeps`. Cycles soft-fail at discovery (loaded: false
   * for every plugin in the cycle).
   *
   * See change: add-plugin-activation-ui (Layer 2 — dependency graph).
   */
  dependsOn?: string[];
  /**
   * When true, the plugin is a test fixture and SHALL be excluded from
   * production bundles (NODE_ENV=production).
   */
  fixture?: boolean;
  /**
   * Optional named export in the plugin's client entry holding this plugin's
   * i18n catalog (a {@link PluginI18nCatalog}). When set, the generated
   * registry imports it and the shell merges it under the `plugin.<id>.*`
   * namespace via `registerPluginCatalog`, exposing it through the plugin
   * context `t`. Keys are authored UNPREFIXED by the plugin.
   * See change: make-all-ui-text-i18n.
   */
  i18nCatalog?: string;
  /**
   * Optional project-type detection rules (max 8). Evaluated server-side, only
   * while this plugin is loaded and enabled. See change: add-project-scoped-apps.
   */
  projectTypes?: ProjectTypeRule[];
  /**
   * Event types this plugin owns: exact names or `prefix_*` (one trailing `*`).
   * The shell groups an owned event that no reducer slice consumed into one row
   * per type and names this plugin when it is unavailable. Ownership is known
   * for every registered plugin, enabled or not.
   * See change: decouple-plugins-from-core (design D5).
   */
  eventTypes?: string[];
  /**
   * Event types this plugin may emit into sessions via `ctx.emitEventToSession`
   * (exact names, no reserved host prefix). Absent / empty = emits nothing.
   * Distinct from the inbound `eventTypes`. Enforced at the server seam.
   * See change: harden-git-terminal-plugin-boundaries (D16).
   */
  emits?: string[];
  /**
   * Service-key prefix (ends with `.`, e.g. `"<id>.action."`) whose providers
   * widen THIS plugin's emit allowlist. A plugin that `provide`s a key
   * `<prefix><providerId>[.…]` and whose accepted contributions declare an
   * `emits` subset of its own manifest `emits` lets this plugin emit the
   * provider's whole manifest `emits`. Absent = no widening. Enforced at the
   * server emit seam. See change: decouple-automation-plugin-core-hooks.
   */
  consumesServicePrefix?: string;
  /**
   * Persisted `type: "custom"` entry types this plugin owns (e.g. flows:
   * `["flow-event"]`). An enabled plugin's types replay as their recorded
   * `{ seq, eventType, data }` protocol events; every declared type is kept out
   * of the generic custom-entry rendering. Malformed values contribute nothing.
   * See change: update-flows-plugin (D3).
   */
  replayEntryTypes?: string[];
  /**
   * Exact GET-only OAuth/return callback subpaths under `/api/plugins/<id>`
   * reachable without a dashboard session or network pass (the route's own
   * one-shot `state` parameter is the credential). Exact paths only: must start
   * with `/`, no `..`, no wildcards, no query/fragment.
   */
  publicCallbackPaths?: string[];
  /**
   * Custom event groups this plugin contributes (same fields as a shipped group).
   * Merged into `custom-event-groups.json` only in a server process where this
   * plugin's server entry loaded; patterns are capped at 256 chars and must
   * compile, else the group is skipped. Restart-to-apply. Malformed values
   * contribute nothing. See change: externalize-flows-and-subagents (D4).
   */
  eventGroups?: PluginEventGroup[];
  /**
   * Tiers of this plugin's own `/api/plugins/<id>/` routes. Rows outside that
   * prefix are rejected with a warning. Joins the route-tier lookup before the
   * plugin's routes mount; undeclared plugin routes stay fail-closed.
   * See change: externalize-flows-and-subagents (D10, C1).
   */
  routeTiers?: PluginRouteTier[];
  /**
   * MCP denylist entries for this plugin's own `/api/plugins/<id>/` prefix
   * (non-empty reason required). See change: externalize-flows-and-subagents (C8).
   */
  mcpDenylist?: PluginMcpDenylistEntry[];
  /**
   * MCP tools bound to this plugin's own `/api/plugins/<id>/` routes; read from the
   * workspace manifest by the MCP generator. Foreign prefixes are dropped.
   * See change: externalize-flows-and-subagents (task 7.11b).
   */
  mcpTools?: PluginMcpTool[];
  /**
   * Session-card sections this plugin owns: the shell toggles, lists and
   * focus-hides each id and gates the plugin's claims in `slot` by it.
   * See change: externalize-flows-and-subagents (C2).
   */
  cardSections?: PluginCardSection[];
  /**
   * Settings-search entries for this plugin's settings page (drop-don't-throw
   * validated; see `PluginSearchEntry`). See change: settings-hotfix (D2).
   */
  searchEntries?: PluginSearchEntry[];
  /**
   * `toolCalls` display categories this plugin owns (View menu / Settings
   * toggle, resolved through `default` when unset). A tool-renderer claim's
   * `displayCategory` must be core or declared here.
   * See change: externalize-flows-and-subagents (C3).
   */
  toolCallCategories?: PluginToolCallCategory[];
  /**
   * Host API range this plugin was built against: `^MAJOR.MINOR[.PATCH]` or an
   * exact `MAJOR.MINOR.PATCH`. Evaluated at discovery against
   * `PLUGIN_HOST_API_VERSION`; one range covers the server and client halves.
   * Required for `pi-package`-source plugins and `clientBundle` plugins.
   * See change: decouple-plugins-from-core (design D7).
   */
  hostApi?: string;
}

/**
 * A plugin's translation catalog: language code -> (unprefixed key -> value).
 * The runtime prefixes every key with `plugin.<id>.` on merge, so plugin keys
 * cannot collide with core keys or another plugin's keys. `en` is optional and
 * usually omitted (English lives at the call-site fallback).
 */
export type PluginI18nCatalog = Partial<Record<string, Record<string, string>>>;
