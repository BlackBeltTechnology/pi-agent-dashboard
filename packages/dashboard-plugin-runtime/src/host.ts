/**
 * HOST-ONLY surface of `@blackbelt-technology/dashboard-plugin-runtime/host`.
 *
 * Shell internals consumed by `packages/client` (slot consumers, registry,
 * providers, stores, intent renderer, graph helpers) and by plugin TESTS that
 * need to mount a shell. Not import-mapped, not part of the host API snapshot.
 * Plugin production code SHALL NOT import it (boundary gate). The package root
 * re-exports these names as `@deprecated` for one minor release.
 *
 * See change: decouple-plugins-from-core.
 */

export {
  claimsToRouteDescriptors,
} from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/route-descriptor.js";
// Browser alias registry: core reads. Plugin registration
// (`registerAliasProvider`, provider types) is public (`public.ts`, host API
// 3.2.0, promoted when the roles plugin became the first provider in P3).
// See change: extract-roles-from-core (D3).
export {
  type AliasResolution,
  aliasScope,
  aliasTabVisible,
  getAliasRegistryVersion,
  hasAliasProvider,
  listAliases,
  markClientPluginsLoaded,
  resolveAlias,
  setAliasProviderEnabledSet,
  subscribeAliasRegistry,
  useAliasList,
  useAliasRegistryVersion,
  useAliasResolution,
  useAliasTabVisible,
} from "./alias-registry.js";
export {
  buildGraph,
  computeToggleImpact,
  detectCycles,
  type Graph,
  type GraphNode,
  type ToggleImpact,
  topologicalSort,
  transitiveDependencies,
  transitiveDependents,
} from "./dependency-graph.js";
export {
  EditorPaneTabLabelSlot,
  EditorPaneTabSlot,
  type EditorPaneTabSlotProps,
  findEditorPaneTabClaim,
  useEditorPaneTabClaim,
} from "./editor-pane-tab.js";
export {
  createReturnTargetStore,
  EmbeddedAppReturnPill,
  EmbeddedAppShellProvider,
  isSafeDashboardPath,
  type ReturnTarget,
  type ReturnTargetStore,
  returnPillLabel,
} from "./embedded-app-shell.js";
export {
  createFolderMenuStore,
  FOLDER_MENU_GROUPS,
  FolderMenuProvider,
  type FolderMenuStore,
  isFolderMenuGroup,
  isValidFolderMenuContribution,
  type RegisteredFolderMenuItem,
  type ResolvedFolderMenuItem,
  resolveFolderMenuHomePages,
  selectFolderMenuItems,
  useFolderMenuItems,
  useFolderMenuRefreshRunner,
  useFolderMenuStore,
  useResolvedFolderMenuItems,
} from "./folder-menu-contributions.js";
export {
  clearFolderProjects,
  FOLDER_PROJECT_ERROR_TTL_MS,
} from "./folder-project.js";
export { HEADER_ICON_BTN, HEADER_ICON_SIZE } from "./header-icon-button.js";
// Home-frame verb handler registry: host lookup. Plugin registration
// (`registerHomeVerbHandler`, handler types) is public (`public.ts`).
// See change: extract-roles-from-core (D10).
export { getHomeVerbHandler, setHomeVerbEnabledSet } from "./home-verb-registry.js";
export {
  type IntentActionSender,
  IntentRenderer,
  type IntentRendererProps,
  isIntentNode,
  UnknownPrimitive,
} from "./intent-renderer.js";
export {
  type IntentKey,
  IntentStore,
  type IntentStoreEntry,
  intentStore,
  keyToString,
  useSlotIntents,
} from "./intent-store.js";
export {
  createOAuthFlowClient,
} from "./oauth-flow-client.js";
export {
  setSender,
} from "./plugin-action-bridge.js";
export {
  applyPluginConfigUpdate,
  CurrentPluginLayer,
  getPluginConfig,
  initPluginConfigs,
  PluginContextProvider,
  type PluginContextProviderProps,
  useSlotRegistry,
  useSlotRegistryOrNull,
} from "./plugin-context.js";
export {
  getPromptComponentInfo,
  isWidgetBarPrompt,
  type PromptComponentInfo,
  useHasWidgetBarPrompt,
} from "./prompt-component-registry.js";
export {
  SLOT_PILL_LEGEND,
} from "./SlotPill.js";
export {
  randomUuid,
} from "./secure-context.js";
export {
  clearSessionData,
  publishSessionData,
  subscribeSessionDataKey,
} from "./session-data-store.js";
export {
  findCustomEntryProjector,
  findFinalizerForEventType,
  findPluginSessionReducers,
  findSessionEventReducer,
  findToolRowFinalizer,
  listToolRowFinalizers,
  registerCustomEntryProjector,
  registerSessionEventReducer,
  registerToolRowFinalizer,
  setSessionReducerEnabledSet,
  unregisterSessionReducers,
} from "./session-event-reducers.js";
export {
  clearSessionEvents,
  publishSessionEvent,
  publishSessionEvents,
  seedSessionEventsIfEmpty,
} from "./session-events-store.js";
export {
  FolderSettingsPageProvider,
  PluginSettingsPageProvider,
  type RegisteredSource,
  resolveSaveLabel,
  SettingsDraftProvider,
  type SettingsDraftRegistry,
  usePluginSettingsPageId,
} from "./settings-draft-context.js";
export {
  ShellSessionsProvider,
  type ShellSessionsProviderProps,
  type ShellSessionsValue,
  useShellSession,
  useShellSessionOrNull,
} from "./shell-sessions-context.js";
export {
  getSlotClaimsVersion,
  subscribeSlotClaimsVersion,
  useSlotClaimsVersion,
} from "./slot-claims-invalidation.js";
export {
  AnchoredPopoverSlot,
  AppBarStatusSlot,
  CommandRouteSlot,
  ComposerContextGroupSlot,
  ComposerDockProcessGroupSlot,
  type ComposerKeyDispatch,
  ComposerPanelSlot,
  ComposerToolbarActionSlot,
  type ComposerToolbarHost,
  ContentHeaderStickySlot,
  ContentInlineFooterSlot,
  ContentViewSlot,
  FolderSettingsPageBadgeSlot,
  FolderSettingsPageSlot,
  PluginCardSectionSlot,
  ResourcePageSectionSlot,
  SessionCardActionBarSlot,
  SessionCardBadgeSlot,
  SessionCardFlowsSlot,
  SessionCardMemorySlot,
  SettingsSectionByPluginSlot,
  SettingsSectionSlot,
  ShellHeadlessSlot,
  ShellOverlayRouteSlot,
  SidebarFolderSectionSlot,
  ToolbarGroup,
  ToolRendererSlot,
  useCardSectionHasContent,
  useDeclaredCardSections,
  useDeclaredToolCallCategories,
  useFolderSettingsPages,
  useShellOverlayRouteDepth,
  useShellOverlayRouteMatched,
  useShellOverlayRoutePresentation,
  useSlotHasAnyClaims,
  useSlotHasClaimsForSession,
  useSlotHasVisibleClaimsForSession,
  useSlotPluginIds,
  WorkspaceActionBarSlot,
  WorktreeCardSectionSlot,
} from "./slot-consumers.js";
export {
  SlotErrorBoundary,
} from "./slot-error-boundary.js";
export {
  type ClaimEntry,
  createSlotRegistry,
  type DeclaredCardSection,
  type DeclaredToolCallCategory,
  type FolderDescriptor,
  forActionId,
  forCommand,
  forCustomType,
  forFolder,
  forSession,
  forSessionRendered,
  forToolName,
  type PluginActivationSummary,
  type PluginSummary,
  type SlotRegistry,
} from "./slot-registry.js";
export { registerWorkerUrlPolicy } from "./worker-url.js";
