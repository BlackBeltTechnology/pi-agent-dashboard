import { inferPlatform, pathKey } from "@blackbelt-technology/pi-dashboard-shared/session-group-path.js";
import type { OpenSpecArtifact } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { mdiAccessPointNetwork, mdiDownload } from "@mdi/js";
import type React from "react";
import { type ComponentProps, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Redirect, Route, Switch, useLocation, useRoute, useSearch, useSearchParams } from "wouter";
import { useHistoryState } from "wouter/use-browser-location";
import { GrantPromptHost } from "./components/access-grant/GrantPromptHost.js";
import { CanvasDriver } from "./components/canvas/CanvasDriver.js";
import { ChatView, type ChatViewHandle } from "./components/chat/ChatView.js";
import { CommandInput } from "./components/chat/CommandInput.js";
import { ComposerDockHost } from "./components/chat/ComposerDockHost.js";
import { useDockAccordion } from "./components/chat/composer-dock-model.js";
import { useBtwSurface } from "./components/chat/useBtwSurface.js";
import { ConnectionStatusBanner } from "./components/connectivity/ConnectionStatusBanner.js";
import { LockoutScreen } from "./components/connectivity/LockoutScreen.js";
import type { AccessItem } from "./components/connectivity/ServerSelector.js";
import { ServerSelector } from "./components/connectivity/ServerSelector.js";
import type { DirectorySettingsPage } from "./components/DirectorySettings/DirectorySettings.js";
import { buildFolderSettingsActions } from "./components/DirectorySettings/folder-actions.js";
import { LazyDirectorySettings as DirectorySettings } from "./components/DirectorySettings/LazyDirectorySettings.js";
import { SessionDiffProvider } from "./components/diff/SessionDiffContext.js";
import { FolderSplitProvider } from "./components/folder/FolderSplitProvider.js";
import { RouteBackedOverlay } from "./components/overlay/RouteBackedOverlay.js";
import { InstallBanner } from "./components/packages/InstallBanner.js";
import { PiUpdateBadge } from "./components/packages/PiUpdateBadge.js";
import { PluginStalenessBanner } from "./components/packages/PluginStalenessBanner.js";
import { RuntimePluginReloadNotice } from "./components/packages/RuntimePluginReloadNotice.js";
// Flow components are no longer imported by the shell. They render
// exclusively via plugin slot claims (content-header-sticky,
// content-view, content-inline-footer, command-route). See change:
// pluginize-flows-via-registry.
import { MarkdownPreviewView } from "./components/preview/MarkdownPreviewView.js";
import { PreviewOverlayView } from "./components/preview/PreviewOverlayView.js";
import { NotificationStackHost } from "./components/primitives/NotificationStackHost.js";
import { Toast, useToast } from "./components/primitives/Toast.js";
import { QuestionStack } from "./components/questions/QuestionStack.js";
import { AcpEndedCallout } from "./components/session/AcpEndedCallout.js";
import { FileAccessToastHost } from "./components/session/FileAccessToastHost.js";
import { MissingRequiredBanner } from "./components/session/MissingRequiredBanner.js";
import { SessionBanner } from "./components/session/SessionBanner.js";
import { SessionHeader } from "./components/session/SessionHeader.js";
import { SidebarSessionList } from "./components/session/SidebarSessionList.js";
import { SpawnErrorToastHost } from "./components/session/SpawnErrorToastHost.js";
import { TokenStatsBar } from "./components/session/TokenStatsBar.js";
// Settings panel: lazy boundary (own chunk, off the cold-landing entry).
// See change: shrink-client-entry-lazy-islands.
import { LazySettingsPanel as SettingsPanel } from "./components/settings/LazySettingsPanel.js";
import { LandingPage } from "./components/shell/LandingPage.js";
import { HamburgerButton, MobileOverlay } from "./components/shell/MobileOverlay.js";
import { MobileShell } from "./components/shell/MobileShell.js";
import { PluginToastHost } from "./components/shell/PluginToastHost.js";
import { ResizableSidebar } from "./components/shell/ResizableSidebar.js";
import { SessionContentGate } from "./components/shell/SessionContentGate.js";
import { type SessionRouteView, ShellContent, type ShellContentRenderers } from "./components/shell/ShellContent.js";
import { SessionSplitView, SplitRouteSync } from "./components/split/SessionSplitView.js";
import { SplitWorkspaceProvider } from "./components/split/SplitWorkspaceContext.js";
import { allTagsInUse } from "./components/tags/all-tags.js";
import { TerminalLimitNotice } from "./components/terminal/TerminalLimitNotice.js";
import { CommitDialogProvider } from "./components/worktree/CommitDialog.js";
import { LazyWorktreeSpawnDialog } from "./components/worktree/lazy-worktree-dialogs.js";
import { useAppHidden } from "./hooks/useAppHidden.js";
import { useContentViews } from "./hooks/useContentViews.js";
import { useDocumentTitle } from "./hooks/useDocumentTitle.js";
import { useDraftSweep } from "./hooks/useDraftSweep.js";
import { useHistoryLoadState } from "./hooks/useHistoryLoadState.js";
import { useIdleFx } from "./hooks/useIdleFx.js";
import { selectInflightBashTools } from "./hooks/useInflightBashTools.js";
import { useInstallPrompt } from "./hooks/useInstallPrompt.js";
import { useLaunchSource } from "./hooks/useLaunchSource.js";
import { useMessageHandler } from "./hooks/useMessageHandler.js";
import { useMobile } from "./hooks/useMobile.js";
import { useNetworkDenied } from "./hooks/useNetworkDenied.js";
import { useOpenSpecReader } from "./hooks/useOpenSpecReader.js";
import { type OpenSpecGetInflight, useOpenSpecReconcile } from "./hooks/useOpenSpecReconcile.js";
import { usePiResourceFileFetch } from "./hooks/usePiResourceFileFetch.js";
import { useRemoteAccessIndicator } from "./hooks/useRemoteAccessIndicator.js";
import { useSidebarState } from "./hooks/useSidebarState.js";
import { useStaleToolReconcile } from "./hooks/useStaleToolReconcile.js";
import { isOutboxAction, useWebSocket } from "./hooks/useWebSocket.js";
import { fetchArchivedSessionById } from "./lib/api/archived-sessions-api.js";
import { getInitialWsUrl, LAST_SERVER_KEY, performServerSwitch } from "./lib/api/server-switch.js";
import { openStagingSocket } from "./lib/api/staging-socket.js";
import { EMPTY_CANVAS_STATE } from "./lib/canvas/canvas-gate.js";
import { useCanvasToolScalars } from "./lib/canvas/use-canvas-tool-scalars.js";
import { composerLiveness, isComposerWorking } from "./lib/chat/composer-liveness.js";
// SubagentDetailPage no longer imported by the shell — it's registered via
// the subagents-plugin's `shell-overlay-route` claim and mounted through
// `<ShellOverlayRouteSlot>` below. See change: add-flow-agent-popout.
import { applyPromptTimeout, carryInteractiveRequests, createInitialState, deriveBannerState, reduceEvent, resolveInteractiveRequest, type SessionState } from "./lib/chat/event-reducer.js";
import { nextBackfillRange } from "./lib/chat/history-gap.js";
import { refreshChat } from "./lib/chat/refresh-chat.js";
import { currentModelState } from "./lib/current-model-state.js";
import { maybeAutoInitWorktreeOnSpawn } from "./lib/git/auto-init-worktree.js";
import { resolveWorktreeAvailability } from "./lib/git/folder-worktree-availability.js";
import { fetchActiveInits } from "./lib/git/git-api.js";
import { refreshGitStatus } from "./lib/git/git-status-cache.js";
import { initApproval } from "./lib/git/worktree-init-approval.js";
import { resendActiveCwdSubscriptions, setInitSender } from "./lib/git/worktree-init-bus.js";
import { useWorktreeInitConfirmConnection } from "./lib/git/worktree-init-confirm.js";
import { initStore } from "./lib/git/worktree-init-store.js";
import { CHAT_HEADER_BOUND, CHAT_HEADER_WEIGHT } from "./lib/layout/chat-pane-row-class.js";
import { useEditorTabOpenListener } from "./lib/layout/editor-tab-open.js";
import { getMobileDepth } from "./lib/layout/mobile-depth.js";
import { goBack as goBackAction, returnTo } from "./lib/nav/history-back.js";
import {
  initNavTracker,
  popNav,
  predecessor,
  recordNavigation,
  resetNavStack,
} from "./lib/nav/nav-tracker.js";
import {
  captureBackground,
  clearBackground,
  isOverlayRoute,
  isPluginDialog,
  recordLauncher,
  resolveBackground,
  resolveDismissTarget,
  shouldCaptureBackground,
  splitLocation,
} from "./lib/nav/overlay-background.js";
import {
  buildFolderEditorUrl,
  buildFolderSettingsUrl,
  buildOpenSpecArchiveUrl,
  buildOpenSpecBoardUrl,
  buildOpenSpecPreviewUrl,
  buildOpenSpecSpecsUrl,
  buildSessionDiffUrl,
} from "./lib/nav/route-builders.js";
import { useArchiveRoute } from "./lib/nav/useArchiveRoute.js";
import { viewTargetToEditorPath } from "./lib/nav/view-route.js";
import { OpenSpecMapContext } from "./lib/openspec/OpenSpecMapContext.js";
import { useOpenSpecConfig } from "./lib/openspec/openspec-config-api.js";
import { computeRenderedCwds } from "./lib/openspec/rendered-cwds.js";
import { useArchiveEntries } from "./lib/openspec/useAttachmentResolution.js";
import { dispatchPluginMessage } from "./lib/package/plugins-api.js";
import { appendWsTicket, getApiBearer, isDevicePaired, mintWsTicket, onDeviceBearerNotice } from "./lib/pairing/device-auth.js";
import { pipelineTrustStore } from "./lib/pipeline-trust/pipeline-trust-store.js";
import { createEmbeddedAppShell } from "./lib/plugins/embedded-app-shell.js";
import { showPluginToast } from "./lib/plugins/plugin-toast.js";
import { hydrateEditorLimitsConfig } from "./lib/preview/editor-limits-config.js";
import { hydrateMermaidRepairConfig } from "./lib/preview/mermaid-repair-config.js";
import { questionStore } from "./lib/questions/question-store.js";
import { reviewArrivals } from "./lib/questions/review-arrivals.js";
import { openRemoteAccess, restoreOpenerFocus } from "./lib/remote-access/open-request.js";
import { reachabilityStore } from "./lib/remote-access/reachability-store.js";
import { buildHistoryPhaseMap, hasChatContent } from "./lib/replay/history-load-phase.js";
import { extractUserPromptHistory } from "./lib/replay/message-history.js";
import { rehydrateSession } from "./lib/replay/rehydrate-session.js";
// Strategy A (reduce-session-replay-traffic): durable replay cursor.
import { deriveServerKey, replayCache } from "./lib/replay/replay-cache.js";
import { createReplayPersister } from "./lib/replay/replay-persist.js";
import { viewedSession } from "./lib/session/archived-read-only-session.js";
import { LiveSessionStatesProvider } from "./lib/session/LiveSessionStatesContext.js";
import { setSpawnDefaults as mirrorSpawnDefaults } from "./lib/spawn/spawn-choice-memory.js";
import { siblingSpawnOpts } from "./lib/spawn/spawn-opts.js";
import { deleteDraft, readAllDrafts, writeDraft } from "./lib/state/draft-storage.js";
import { ModelConfigProvider, type ModelConfigValue } from "./lib/state/ModelConfigContext.js";
import { notificationHistory } from "./lib/state/notification-history.js";
import { clearRecoveryOffer } from "./lib/state/recovery-offer-bus.js";
import { resetSudoCredentialBusForServerSwitch } from "./lib/state/sudo-credential-bus.js";
import { dockSurfaces, requestPluginDockSurface } from "./lib/util/dock-surfaces.js";
import { decodeFolderPath, encodeFolderPath } from "./lib/util/folder-encoding.js";

// Stable tracker facade for the depth-aware back action
// (change: fix-mobile-back-depth-aware).
const NAV_TRACKER = { predecessor, popNav };

// D2 (change: add-lazy-terminal-diff-bootstrap): the session diff view is a lazy
// boundary so the @git-diff-view family is not in the cold-landing graph. Each
// render site gets its OWN `Suspense`; in particular the
// `shellRenderers.renderDiff` callback below needs a local boundary or its
// suspension escapes into the shell.
// Pairing approval host: own chunk, off the cold-landing entry (mdi-chunk-size
// cap). See change: add-pairing-approval-dialog.
// Electron-only header badge: its own chunk, off the entry gzip cap.
// See change: electron-runtime-overlay-updates.
// Per-session View popover: its own chunk, off the entry gzip cap.
// See change: add-set-global-view.
// Sudo credential dialog host: its own chunk, off the entry gzip cap (mdi-chunk-size).
// The request/cache bus stays in the entry (useMessageHandler); only the UI is lazy.
// See change: add-sudo-credential-prompt.
const SudoCredentialHost = lazy(() =>
  import("./components/SudoCredentialDialog.js").then((m) => ({ default: m.SudoCredentialHost })),
);
// Banner feeds without DOM: both read state that waits for them (session decorators, recovery bus, package queue), so they load
// after the first paint, off the entry gzip cap. See change: centralize-notification-center.
const RecoveryOfferHost = lazy(() =>
  import("./components/session/RecoveryOfferHost.js").then((m) => ({ default: m.RecoveryOfferHost })),
);
const PackageRunBannerHost = lazy(() =>
  import("./components/packages/PackageRunBannerHost.js").then((m) => ({ default: m.PackageRunBannerHost })),
);
const ToastSlot = lazy(() => import("./components/extension-ui/ToastSlot.js").then((m) => ({ default: m.ToastSlot })));
// Details drawer: opened on demand, kept out of the entry chunk (mdi-chunk-size cap). See change: add-context-breakdown-view.
const ContextBreakdownDrawer = lazy(() =>
  import("./components/session/ContextBreakdownDrawer.js").then((m) => ({ default: m.ContextBreakdownDrawer })),
);
const ChatViewMenu = lazy(() =>
  import("./components/chat/ChatViewMenu.js").then((m) => ({ default: m.ChatViewMenu })),
);
const RuntimeUpdateBadge = lazy(() =>
  import("./components/packages/RuntimeUpdateBadge.js").then((m) => ({ default: m.RuntimeUpdateBadge })),
);
// Provisioning dialog host: its own chunk, off the entry gzip cap (mdi-chunk-size).
// See change: add-access-provisioning.
const ProvisionPromptHost = lazy(() =>
  import("./components/access-grant/ProvisionPromptHost.js").then((m) => ({ default: m.ProvisionPromptHost })),
);
// Pipeline-trust approval dialog: own chunk like the provisioning host; its store is wired eagerly below.
// See change: dashboard-grant-pipeline-trust.
const PipelineTrustHost = lazy(() =>
  import("./components/access-grant/PipelineTrustHost.js").then((m) => ({ default: m.PipelineTrustHost })),
);
const WorktreeInitPromptHost = lazy(() =>
  import("./components/worktree/WorktreeInitPromptHost.js").then((m) => ({ default: m.WorktreeInitPromptHost })),
);
const PairingApprovalHost = lazy(() =>
  import("./components/pairing-approval/PairingApprovalHost.js").then((m) => ({ default: m.PairingApprovalHost })),
);
// Page-level file-handler instance layer: its own chunk, off the entry gzip cap (mdi-chunk-size).
// See change: add-editor-pane-file-handlers.
const FileHandlerLayer = lazy(() =>
  import("./components/editor-pane/file-handler/FileHandlerLayer.js").then((m) => ({ default: m.FileHandlerLayer })),
);
// Page-level unsaved-buffer dialog (Save / Discard / Cancel): lazy, off the entry gzip cap.
// See change: fix-file-link-editor-routing (D3).
const UnsavedChangesHost = lazy(() =>
  import("./components/editor-pane/UnsavedChangesHost.js").then((m) => ({ default: m.UnsavedChangesHost })),
);
const FileDiffView = lazy(() =>
  import("./components/diff/FileDiffView.js").then((m) => ({ default: m.FileDiffView })),
);
// Route-only views: each its own chunk, fetched on first navigation — never on the cold landing
// (mdi-chunk-size LAZY_SUBSYSTEMS). One shared boundary per view; the lazy target is never statically
// imported here. See change: lazy-load-route-views-and-previews.
const OpenSpecBoardView = createLazyBoundary<ComponentProps<typeof import("./components/openspec/OpenSpecBoardView.js").OpenSpecBoardView>>(() =>
  import("./components/openspec/OpenSpecBoardView.js").then((m) => ({ default: m.OpenSpecBoardView })),
);
const ArchiveBrowserView = createLazyBoundary<ComponentProps<typeof import("./components/openspec/ArchiveBrowserView.js").ArchiveBrowserView>>(() =>
  import("./components/openspec/ArchiveBrowserView.js").then((m) => ({ default: m.ArchiveBrowserView })),
);
const SpecsBrowserView = createLazyBoundary<ComponentProps<typeof import("./components/openspec/SpecsBrowserView.js").SpecsBrowserView>>(() =>
  import("./components/openspec/SpecsBrowserView.js").then((m) => ({ default: m.SpecsBrowserView })),
);
const OpenSpecArtifactDialog = createLazyBoundary<ComponentProps<typeof import("./components/openspec/OpenSpecArtifactDialog.js").OpenSpecArtifactDialog>>(
  () => import("./components/openspec/OpenSpecArtifactDialog.js").then((m) => ({ default: m.OpenSpecArtifactDialog })),
  { fallback: null, overlay: true, dismiss: (p) => p.onClose() },
);
const FolderEditorView = createLazyBoundary<ComponentProps<typeof import("./components/folder/FolderEditorView.js").FolderEditorView>>(() =>
  import("./components/folder/FolderEditorView.js").then((m) => ({ default: m.FolderEditorView })),
);
const ZrokInstallGuide = createLazyBoundary<ComponentProps<typeof import("./components/packages/ZrokInstallGuide.js").ZrokInstallGuide>>(
  () => import("./components/packages/ZrokInstallGuide.js").then((m) => ({ default: m.ZrokInstallGuide })),
  { fallback: <PaneSkeleton /> },
);
// Folder home (pre-session pane + starters + spawn choices): its own chunk, off the
// entry gzip cap. See change: redesign-directory-home-split.
const FolderHomeContainer = lazy(() =>
  import("./components/folder/FolderHomeContainer.js").then((m) => ({ default: m.FolderHomeContainer })),
);

import { applyPluginConfigUpdate, ContentHeaderStickySlot, ContentInlineFooterSlot, ContentViewSlot, createSlotRegistry, EmbeddedAppReturnPill, EmbeddedAppShellProvider, FolderMenuProvider, initPluginConfigs, PluginContextProvider, registerCustomEntryProjector, registerSessionEventReducer, registerToolRowFinalizer, ShellHeadlessSlot, ShellOverlayRouteSlot, ShellSessionsProvider, useShellOverlayRouteDepth, useShellOverlayRouteMatched, useShellOverlayRoutePresentation } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import type { ArchivedSessionSummary, ServerToBrowserMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import type { CardSectionPrefs } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import { claimsToRouteDescriptors } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/route-descriptor.js";
import type { ProviderRefreshError } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import type { GroupByPrefs } from "@blackbelt-technology/pi-dashboard-shared/session-group-by.js";
import type { TerminalSession } from "@blackbelt-technology/pi-dashboard-shared/terminal-types.js";
import type { CommandInfo, DashboardSession, FileEntry, ImageContent, ModelInfo, OpenSpecData, OpenSpecGroup, SteerEntryView } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { GenericExtensionDialog } from "./components/extension-ui/GenericExtensionDialog.js";
import { DialogPortal } from "./components/primitives/DialogPortal.js";
import { ErrorBoundary } from "./components/primitives/ErrorBoundary.js";
import { createLazyBoundary, PaneSkeleton } from "./components/primitives/LazyBoundary.js";
import { SearchableSelectDialog, type SelectOption } from "./components/primitives/SearchableSelectDialog.js";
import { SessionNotFound } from "./components/session/SessionNotFound.js";
import { FirstLaunchDisplayModal, shouldShowFirstLaunch } from "./components/settings/FirstLaunchDisplayModal.js";
import { publishSetupEnv } from "./components/setup/setup-env-store.js";
import { EmbedExit, EmbedHome } from "./components/shell/EmbedExit.js";
import type { ToolContext } from "./components/tool-renderers/index.js";
import { makeToolContext } from "./components/tool-renderers/make-tool-context.js";
import { AddFoldersDialog } from "./components/workspace/AddFoldersDialog.js";
import { PLUGIN_REGISTRY } from "./generated/plugin-registry.js";
import { useCardFxAttributes } from "./hooks/useCardFxAttributes.js";
import { useEmbedMode } from "./hooks/useEmbedMode.js";
import { useEndedSessionComposer } from "./hooks/useEndedSessionComposer.js";
import { useOpenSpecActions } from "./hooks/useOpenSpecActions.js";
import { usePendingPromptTimeout } from "./hooks/usePendingPromptTimeout.js";
import { usePluginEnabledSet } from "./hooks/usePluginEnabledSet.js";
import { type PendingSpawnEntry, useSessionActions } from "./hooks/useSessionActions.js";
import { useCanonicalRouteUrl, useSessionRouteResolution, useVanishedRedirect } from "./hooks/useSessionRouteResolution.js";
import { useViewDispatcher } from "./hooks/useViewDispatcher.js";
import { useVisibleTranscriptsDispatcher } from "./hooks/useVisibleTranscriptsDispatcher.js";
import { ApiContext, deriveApiBase, setGlobalApiBase, VITE_API_URL } from "./lib/api/api-context.js";
import { buildContextUsageMap } from "./lib/context-usage.js";
import { noteConnected } from "./lib/environment/locality-store.js";
import { useClientEnvironment } from "./lib/environment/useClientEnvironment.js";
import { t as i18nT, registerPluginCatalog, useI18n } from "./lib/i18n/i18n.js";
import { useHistoryOwner } from "./lib/identity/history-owner.js";
import { loginRedirectFor } from "./lib/identity/login-session.js";
import { registerPluginRouteDescriptors } from "./lib/nav/back-target.js";
import { setEventTypeOwners } from "./lib/plugins/event-type-owners.js";
import { setPluginEntryTypes } from "./lib/plugins/plugin-entry-types.js";
import {
  RUNTIME_PLUGINS_REGISTERED_EVENT,
  regroupAllSessionStates,
  startRuntimePluginLoader,
  useRuntimePluginNames,
} from "./lib/plugins/runtime-plugin-loader.js";
import { LiveSessionCwdsProvider, liveCwdKey } from "./lib/preview/use-mermaid-source.js";
import { logRejection } from "./lib/report-error.js";
import { runUrgencyMigration } from "./lib/session/group-by-migration.js";
import { addLookupOnly, mergeLookupRows as mergeLookupRowsIntoMap } from "./lib/session/lookup-merge.js";
import { deriveRetryProjection } from "./lib/session/retry-projection.js";
import { SessionAssetsProvider } from "./lib/session/SessionAssetsContext.js";
import { deriveSelectedSessionId } from "./lib/session/selectedSessionId.js";
import { selectViewedSessionId } from "./lib/session/selectViewedSessionId.js";
import { clearLegacyCollapsedGroups, decideCollapsedFoldersMigration, readLegacyCollapsedGroups, writeLegacyCollapsedGroups } from "./lib/session/session-filter-storage.js";
import { publishSessionStates, useMirroredInteractiveRequests, useMirroredPluginState } from "./lib/session/session-state-mirror.js";
import { type CardSectionsContextValue, CardSectionsProvider } from "./lib/state/CardSectionsContext.js";
import { DisplayPrefsProvider, resolveSessionOverride } from "./lib/state/DisplayPrefsContext.js";
import { openArtifactForViewport } from "./lib/util/artifact-view-gate.js";
import { randomUuid } from "./lib/util/random-uuid.js";

// Populate the slot registry from the build-time generated plugin manifest.
// PLUGIN_REGISTRY is `[]` on a fresh checkout (committed stub) — slot consumers
// then render zero contributions, which is fine. The vite plugin overwrites the
// generated file on dev start and on every build.
const _pluginRegistry = createSlotRegistry();
for (const entry of PLUGIN_REGISTRY) {
  // Manifest summary for EVERY bundled plugin (claims or not, enabled or not):
  // keeps `displayName` + `eventTypes` available to the event-ownership lookup.
  // See change: decouple-plugins-from-core (design D5 item 3).
  _pluginRegistry.registerPlugin({
    id: entry.manifest.id,
    displayName: entry.manifest.displayName,
    eventTypes: entry.manifest.eventTypes,
    cardSections: entry.manifest.cardSections,
    toolCallCategories: entry.manifest.toolCallCategories,
  });
  for (const claim of entry.claims) {
    _pluginRegistry.addClaim(claim);
  }
  // Reducer contributions the plugin's client entry exports: registered on its
  // behalf (declarative — no import side effect). Filtered by the same enabled
  // set as claims (`usePluginEnabledSet`). See change: decouple-plugins-from-core.
  if (entry.sessionEventReducer) registerSessionEventReducer(entry.manifest.id, entry.sessionEventReducer);
  for (const finalizer of entry.toolRowFinalizers ?? []) registerToolRowFinalizer(entry.manifest.id, finalizer);
  for (const projector of entry.customEntryProjectors ?? []) registerCustomEntryProjector(entry.manifest.id, projector);
  // Merge each plugin's i18n catalog under plugin.<id>.* so plugin surfaces
  // resolve via the plugin-context `t`. Idempotent; language-partitioned.
  // See change: make-all-ui-text-i18n.
  registerPluginCatalog(entry.manifest.id, entry.catalog);
}

// Ownership is a reducer input (availability is not): seed it before any event
// reduces. See change: decouple-plugins-from-core.
setEventTypeOwners(_pluginRegistry.getEventTypeOwners());
// Plugin-declared persisted entry types (every bundled plugin, enabled or not)
// never render as generic custom rows. See change: update-flows-plugin (D3).
setPluginEntryTypes(PLUGIN_REGISTRY.flatMap((e) => e.manifest.replayEntryTypes ?? []));

// Feed plugin `shell-overlay-route` claims into the back-target classifier so
// the depth-aware back action resolves plugin routes (declared depth/parent)
// instead of the old depth-0 dead no-op. See change:
// fix-plugin-and-scoped-back-navigation.
// The build-time copy is kept: the runtime loader re-registers build-time ∪ runtime (the store replaces its list).
const _buildTimeRoutes = claimsToRouteDescriptors(PLUGIN_REGISTRY.flatMap((entry) => entry.claims));
registerPluginRouteDescriptors(_buildTimeRoutes);
const _buildTimePluginIds: ReadonlySet<string> = new Set(PLUGIN_REGISTRY.map((entry) => entry.manifest.id));

const wsProtocol = window.location.protocol === "https:" ? "wss:" : "ws:";
// Stable empty-array reference for sessions with no pending images.
// Frozen so accidental mutation throws in strict mode.
const EMPTY_IMAGES: readonly ImageContent[] = Object.freeze([]);
/** Stable empty command list — a fresh `[]` per render would re-render the composer. */
const EMPTY_COMMANDS: CommandInfo[] = Object.freeze([]) as unknown as CommandInfo[];

/**
 * URL-driven OpenSpec preview overlay.
 *
 * Receives cwd/change/artifact from the route params and looks up the
 * artifacts list from `openspecMap[cwd]`. On cold load with empty
 * `openspecMap`, renders a loading spinner; once WS replay populates the
 * map but the change is still not found, renders an inline "Not found"
 * with a back button.
 *
 * See change: overlay-url-routing.
 */
export function OpenSpecPreview({
  cwd,
  changeName,
  initialArtifact,
  openspecMap,
  onBack,
}: {
  cwd: string;
  changeName: string;
  initialArtifact: string;
  openspecMap: Map<string, OpenSpecData>;
  onBack: () => void;
}) {
  // URL is the single source of truth for the active artifact. Switching tabs
  // pushes the new artifact URL; `activeTab` derives from `initialArtifact`
  // (the route's `:artifactId`). See change: fix-openspec-artifact-tab-url-sync.
  const [, navigate] = useLocation();
  const openspecData = openspecMap.get(cwd);
  const change = openspecData?.changes.find((c) => c.name === changeName);
  const artifacts: OpenSpecArtifact[] = change?.artifacts ?? [];

  // Cold-load: openspecMap empty (WS hasn't settled yet for this cwd).
  // Render a loading spinner instead of "Not found" until WS replay finishes.
  const isWaitingForReplay = !openspecData;

  // Always invoke the reader hook (rules-of-hooks). Pass an empty artifacts
  // list during waiting-for-replay; the placeholder JSX below masks the
  // reader's output in that case.
  const reader = useOpenSpecReader(cwd, changeName, initialArtifact, artifacts);

  if (isWaitingForReplay) {
    return (
      <MarkdownPreviewView
        title={`${changeName} — loading…`}
        isLoading
        onBack={onBack}
      />
    );
  }

  if (!change) {
    return (
      <MarkdownPreviewView
        title={`${changeName} — not found`}
        content={`The OpenSpec change \`${changeName}\` was not found in this folder.\n\n[← Back](#)`}
        error={`No change named "${changeName}" in ${cwd}.`}
        onBack={onBack}
      />
    );
  }

  return (
    <MarkdownPreviewView
      title={reader.title}
      content={reader.content}
      isLoading={reader.isLoading}
      error={reader.error}
      tabs={reader.tabs}
      activeTab={reader.activeTab}
      onTabChange={(tabId) => navigate(buildOpenSpecPreviewUrl(cwd, changeName, tabId))}
      onBack={onBack}
    />
  );
}

/**
 * URL-driven pi-resource file preview overlay.
 *
 * Reads `path` and `title` from the URL search string and fetches
 * `/api/pi-resource-file?path=...` on mount.
 * See change: overlay-url-routing.
 */
function PiResourceFileRoute({
  filePath,
  title,
  onBack,
}: { filePath: string; title: string; onBack: () => void }) {
  const r = usePiResourceFileFetch(filePath);
  return (
    <MarkdownPreviewView
      title={title}
      content={r.content}
      isLoading={r.isLoading}
      error={r.error}
      onBack={onBack}
    />
  );
}

// Referentially-stable empty steering array so the common (no-pending) case
// does not hand ChatView a fresh [] literal every render, which would defeat
// its React.memo. See change: reduce-chat-render-cpu-umbrella (Phase 4).
const EMPTY_STEERING: readonly (SteerEntryView | string)[] = [];
/** A frozen underlay renders a dock it can never open. */
const NOOP_OPEN_LANE = () => {};

export default function App() {
  const { t, language } = useI18n();
  // Canvas chip slot at the top of the LIVE composer stack. State-backed
  // (callback ref) so unmount yields `null` → CanvasDriver's safe-area fallback.
  // See changes: fix-canvas-chip-tray-overlay, fix-chat-transcript-layout.
  const [composerAnchor, setComposerAnchor] = useState<HTMLElement | null>(null);
  // Pause all CSS animations while the window is hidden to the tray /
  // backgrounded, so the renderer + GPU stop continuous compositing.
  // See change: throttle-idle-ui-animations.
  useAppHidden();
  // Pause ALL animations 5s after the last input, so a visible-but-untouched
  // dashboard stops driving compositor frames. See change:
  // fix-long-session-ux-degradation (§7, design D8).
  useIdleFx();
  const [wsUrl, setWsUrl] = useState(getInitialWsUrl);
  const { send, onMessage, status, ws, onOutboxExpiry } = useWebSocket(wsUrl);
  // Stable identity: the plugin runtime's `usePluginSend` memoizes on this prop,
  // and a fresh closure per render made every effect that depends on `send`
  // re-run — the browser relay's LiveViewTile re-subscribed on every render.
  // See change: add-browser-relay.
  const pluginSend = useCallback(
    (msg: unknown) => dispatchPluginMessage(msg, (m) => send(m as Parameters<typeof send>[0])),
    [send],
  );
  // Worktree-init bus needs a way to send subscribe/unsubscribe
  // messages over the same socket. See change: generalize-worktree-init-hook.
  useEffect(() => {
    setInitSender(send);
    return () => setInitSender(null);
  }, [send]);
  // Boot rehydration: seed the cwd-keyed init store from the server's
  // active-inits registry so a refresh mid-run keeps streaming and a refresh
  // just-after-terminal shows done-flash / failed-sticky. Runs once the socket
  // is open so `seed`'s re-subscribe reaches the server.
  // See change: friendlier-worktree-init.
  useEffect(() => {
    if (status !== "connected") return;
    let alive = true;
    // Re-attach cwd subscriptions the reconnect dropped, then reconcile state
    // with the server's authoritative registry.
    resendActiveCwdSubscriptions();
    // Reconcile (not seed): an EMPTY snapshot must still prune a stale running
    // chip left by a run that finished + evicted while the ws was down.
    const generation = initStore.generation();
    void fetchActiveInits().then((runs) => { if (alive) initStore.reconcile(runs, generation); });
    return () => { alive = false; };
  }, [status]);
  // Re-read the server's locality verdict on every (re)connect (a failed read is retried here).
  // See change: add-client-environment-detection (design D7).
  useEffect(() => {
    if (status === "connected") noteConnected();
  }, [status]);
  // Drives the slot-registry enable filter from /api/health.plugins[] +
  // plugin_config_update broadcasts. The returned `startedAt` is also
  // consumed inside the Plugins tab via this same hook re-call, so we don't
  // thread it through props here.
  // See change: add-plugin-activation-ui.
  usePluginEnabledSet(_pluginRegistry);
  const { messages: toastMessages, showToast, dismissToast } = useToast();
  // A rotated device bearer that could not be persisted: one warning per page session.
  // See change: harden-auth-credentials (D5).
  useEffect(
    () =>
      onDeviceBearerNotice(() =>
        showToast(
          t(
            "pairing.bearerNotPersisted",
            undefined,
            "This browser couldn't save its renewed access. It works until you close this tab; pair again if you are asked to.",
          ),
          "warning",
          { key: "device-bearer-not-persisted", noAutoDismiss: true },
        ),
      ),
    // biome-ignore lint/correctness/useExhaustiveDependencies: subscribe once; showToast identity changes per render
    [],
  );
  const apiBase = useMemo(() => {
    const base = deriveApiBase(wsUrl) || VITE_API_URL;
    setGlobalApiBase(base);
    return base;
  }, [wsUrl]);
  // Shell services for embedded plugin apps (`<EmbeddedApp>`): authenticated
  // root-relative transport + folder codec. Created once; the bases are read at
  // call time so a server switch is honoured. See change: add-plugin-app-host.
  // A network-guard 403 on the active server (not a transport outage) → the
  // banner's "Network not allowed" surface + Request access. See change: add-lan-knock-pairing.
  const networkDenied = useNetworkDenied(status, apiBase);
  const apiBaseRef = useRef(apiBase);
  apiBaseRef.current = apiBase;
  const wsUrlRef = useRef(wsUrl);
  wsUrlRef.current = wsUrl;
  const embeddedAppShell = useMemo(
    () =>
      createEmbeddedAppShell({
        fetch: (input, init) => window.fetch(input, init),
        getApiBearer,
        isDevicePaired,
        mintWsTicket,
        appendWsTicket,
        apiBase: () => apiBaseRef.current,
        wsBase: () => wsUrlRef.current.match(/^wss?:\/\/[^/?#]+/)?.[0] ?? `${wsProtocol}//${window.location.host}`,
        encodeFolder: encodeFolderPath,
        decodeFolder: decodeFolderPath,
      }),
    [],
  );
  const [overlayLocation, rawNavigate] = useLocation();
  // D24: sign-in lost mid-page (expiry, restart…) ⇒ the dashboard is replaced
  // by the core login page `/login?returnTo=<this page>`; nothing of it stays.
  useEffect(() => {
    const to = loginRedirectFor(status, window.location.pathname, window.location.search);
    if (to) rawNavigate(to, { replace: true });
  }, [status, overlayLocation, rawNavigate]);
  const overlaySearch = useSearch();
  // Closing Settings returns focus to the chip that opened Remote access (settings-hotfix task 9.12).
  const wasInSettings = useRef(false);
  useEffect(() => {
    const inSettings = overlayLocation.startsWith("/settings");
    if (wasInSettings.current && !inSettings) restoreOpenerFocus();
    wasInSettings.current = inSettings;
  }, [overlayLocation]);
  // Instrument the single navigation path so every navigate records into the
  // in-app depth-tagged nav tracker (change: fix-mobile-back-depth-aware).
  // wouter pushState/replaceState does not fire popstate, so record here; the
  // tracker's own popstate listener realigns on browser back/forward.
  const navigate = useCallback(
    (to: string, opts?: { replace?: boolean; state?: unknown }) => {
      recordNavigation(to, opts);
      rawNavigate(to, opts);
    },
    [rawNavigate],
  );
  // Plugin-server-initiated tab opens (`editor_tab_open`), acted on only while
  // on that session's chat/editor route. See change: add-browser-editor-pane-tab (D5).
  useEditorTabOpenListener(overlayLocation, navigate);
  // Seed the stack with the cold-load location and attach the popstate listener.
  useEffect(() => {
    resetNavStack(window.location.pathname + window.location.search);
    return initNavTracker();
  }, []);
  const [match, params] = useRoute("/session/:id");
  // Legacy /terminal/:id route removed — see change:
  // fix-terminal-half-height-dual-mount. The standalone /folder/:cwd/terminals
  // route + TerminalsView were removed by terminals-in-tabbed-panes; terminals
  // now open as `term:<id>` tabs inside the folder-scoped editor pane
  // (/folder/:encodedCwd/editor), auto-surfaced there.
  // Bare directory home page (design D1). wouter's regexparam compiles
  // `/folder/:encodedCwd` to `^/folder/([^/]+?)/?$`; `[^/]+?` never crosses `/`,
  // so it cannot match `/folder/:enc/terminals` — no shadowing of deeper folder
  // routes. See change: add-directory-home-page.
  const [folderHomeMatch, folderHomeParams] = useRoute("/folder/:encodedCwd");
  const [folderEditorMatch, folderEditorParams] = useRoute("/folder/:encodedCwd/editor");
  // Second optional segment carries the plugin id on `/settings/plugins/<id>`.
  // `SettingsPanel` owns the interpretation (only under `plugins`); the shell
  // just has to MATCH the deeper URL, or a bookmarked plugin page falls through
  // to the dashboard root. See change: plugin-settings-pages (design D2).
  const [settingsMatch] = useRoute("/settings/:page?/:sub?");
  const [tunnelSetupMatch] = useRoute("/tunnel-setup");
  const [setupRouteMatch] = useRoute("/setup");
  // Shell-owned overlay routes (overlay-url-routing).
  const [openspecPreviewRouteMatch, openspecPreviewParams] = useRoute("/folder/:encodedCwd/openspec/:changeName/:artifactId");
  // `archive` is the CLI's archive dir, never a change name: those URLs belong to
  // the archive routes. See change: resolve-archived-attached-proposal (D6).
  const openspecPreviewMatch = openspecPreviewRouteMatch && openspecPreviewParams?.changeName !== "archive";
  const [openspecBoardMatch, openspecBoardParams] = useRoute("/folder/:encodedCwd/openspec");
  const archiveRoute = useArchiveRoute();
  const archiveMatch = archiveRoute !== null;
  const [specsMatch, specsParams] = useRoute("/folder/:encodedCwd/openspec/specs");
  const [piResourcesMatch, piResourcesParams] = useRoute("/folder/:encodedCwd/pi-resources");
  // Directory Settings page — depth-1 detail surface that mirrors global
  // /settings (NOT a depth-2 overlay). See change:
  // directory-settings-page-and-scoped-md-editing.
  const [folderSettingsMatch, folderSettingsParams] = useRoute<{ encodedCwd: string; page?: string; sub?: string }>("/folder/:encodedCwd/settings/:page?/:sub?");
  // `/view` overlay routes (change: render-file-previews).
  const [fileViewMatch, fileViewParams] = useRoute("/folder/:encodedCwd/view");
  const [urlViewMatch] = useRoute("/pi-view");
  const [urlViewSearch] = useSearchParams();
  const fileViewSearch = urlViewSearch; // useSearchParams is route-independent
  const urlViewUrl = urlViewMatch ? urlViewSearch.get("url") : null;
  const fileViewPath = fileViewMatch ? fileViewSearch.get("path") : null;
  const fileViewCwd = fileViewMatch && fileViewParams ? decodeFolderPath(fileViewParams.encodedCwd) : null;
  const [diffMatch, diffParams] = useRoute("/session/:id/diff");
  // Internal Monaco editor pane route. See change: add-internal-monaco-editor-pane.
  const [editorMatch, editorParams] = useRoute("/session/:id/editor");
  // Subagent inspector popout route. See change: add-subagent-inspector §7.
  // Plugin-owned overlay routes (subagent popout, flow-agent popout, etc.)
  // dispatch via `<ShellOverlayRouteSlot>` from dashboard-plugin-runtime.
  // No per-route useRoute() here. See change: add-flow-agent-popout.
  const [piResourceFileMatch] = useRoute("/pi-resource");
  const [piResourceFileSearch] = useSearchParams();
  const piResourceFilePath = piResourceFileSearch.get("path");
  const piResourceFileTitle = piResourceFileSearch.get("title") ?? "";
  // Decoded overlay cwds (memo-free; cheap base64url decode).
  const openspecPreviewCwd = openspecPreviewMatch && openspecPreviewParams ? decodeFolderPath(openspecPreviewParams.encodedCwd) : null;
  const openspecBoardCwd = openspecBoardMatch && openspecBoardParams ? decodeFolderPath(openspecBoardParams.encodedCwd) : null;
  const archiveCwd = archiveRoute?.cwd ?? null;
  const specsCwd = specsMatch && specsParams ? decodeFolderPath(specsParams.encodedCwd) : null;
  const piResourcesCwd = piResourcesMatch && piResourcesParams ? decodeFolderPath(piResourcesParams.encodedCwd) : null;
  const folderSettingsCwd = folderSettingsMatch && folderSettingsParams ? decodeFolderPath(folderSettingsParams.encodedCwd) : null;
  const VALID_FOLDER_SETTINGS_PAGES = ["add-ons", "library", "session-cards", "agent-instructions", "folder-access", "addon", "instructions", "cards", "skills", "agents", "extensions", "prompts", "themes"] as const;
  const folderSettingsPageRaw = folderSettingsMatch ? folderSettingsParams?.page : undefined;
  const folderSettingsPage: DirectorySettingsPage =
    folderSettingsPageRaw && (VALID_FOLDER_SETTINGS_PAGES as readonly string[]).includes(folderSettingsPageRaw)
      ? (folderSettingsPageRaw as DirectorySettingsPage)
      : "add-ons";
  const folderSettingsSub = folderSettingsMatch ? folderSettingsParams?.sub ?? null : null;
  // What Folder settings' "Folder" section runs (Pin / Remove from sidebar / Project setup / Refresh). See change: redesign-settings-ux-and-onboarding (16.3).
  const folderActionsFor = (cwd: string) => buildFolderSettingsActions(cwd, {
    sessions: sessions.values(),
    pinnedDirectories,
    workspaces,
    send: (msg) => send(msg),
    onPin: (dirPath) => { setPinnedDirectories((prev) => prev.includes(dirPath) ? prev : [...prev, dirPath]); send({ type: "pin_directory", path: dirPath }); },
    onUnpin: (dirPath) => { setPinnedDirectories((prev) => prev.filter((p) => p !== dirPath)); send({ type: "unpin_directory", path: dirPath }); },
    onRemoveFromWorkspace: (id, path) => send({ type: "remove_folder_from_workspace", id, path }),
    onShutdown: handleShutdownSession,
    onSpawnSession: handleSpawnSession,
  });
  const editorFile = editorMatch ? fileViewSearch.get("file") : null;
  // `/view <url>` deep-link param (mutually exclusive with `file`; `file` wins).
  // See change: open-view-command-in-editor-pane (D1/D6).
  const editorUrl = editorMatch ? fileViewSearch.get("url") : null;
  // Repeatable `?tab=<virtual-path>` plugin-tab deep link. Stable string key so
  // a re-render does not churn SplitRouteSync. See change: add-browser-editor-pane-tab (D3).
  const editorTabsKey = editorMatch ? fileViewSearch.getAll("tab").join("\u0001") : "";
  const editorTabs = useMemo(() => (editorTabsKey ? editorTabsKey.split("\u0001") : undefined), [editorTabsKey]);
  const editorLineRaw = editorMatch ? fileViewSearch.get("line") : null;
  const editorLineParsed = editorLineRaw ? Number.parseInt(editorLineRaw, 10) : Number.NaN;
  const editorLine = Number.isInteger(editorLineParsed) && editorLineParsed > 0 ? editorLineParsed : null;
  // Deliberate-open intent (design D8): the flows plugin stamps a fresh
  // `openNonce` into the history entry on every file-button open, so a target
  // re-opened after the user closed the pane (or only its tab) — an identical
  // URL — is still a NEW intent for `SplitRouteSync`'s apply-once key. Read only
  // while the editor route matches; a host navigation without the nonce leaves
  // the key exactly as it was before this change. The app mounts the default
  // `<Router>` (main.tsx), so this is wouter's browser hook.
  const editorHistoryNonce = (useHistoryState() as { openNonce?: unknown } | null)?.openNonce;
  const editorOpenNonce =
    editorMatch && (typeof editorHistoryNonce === "number" || typeof editorHistoryNonce === "string")
      ? String(editorHistoryNonce)
      : "";
  // Subagent popout decoded params + parent-session label.
  // See change: add-subagent-inspector §7.
  // Plugin overlay routes are tracked by the slot consumer hook.
  // We pass `_pluginRegistry` explicitly because this hook is called from
  // App's body — BEFORE the `<PluginContextProvider>` (rendered later in
  // App's JSX) wraps the tree, so `useSlotRegistryOrNull()` would return
  // null at this call site. See change: fix-flows-plugin-polish
  // (hook-outside-provider fix).
  const pluginOverlayMatched = useShellOverlayRouteMatched(_pluginRegistry);
  // `presentation: "page"` opts a claim out of the mobile depth panel as well as
  // the desktop dialog (D3a) — it renders full-viewport on both. Read here in
  // App's body for the same reason as `pluginOverlayMatched` above.
  const pluginOverlayPresentation = useShellOverlayRoutePresentation(_pluginRegistry);
  // A `presentation: "content"` claim's declared depth drives the mobile depth
  // (overrides the overlay depth 2). See change: add-plugin-app-host.
  const pluginOverlayDepth = useShellOverlayRouteDepth(_pluginRegistry);
  const hasShellOverlayRoute =
    !!openspecPreviewMatch || !!openspecBoardMatch || !!archiveMatch || !!specsMatch ||
    !!piResourcesMatch || !!diffMatch || !!editorMatch ||
    !!(fileViewMatch && fileViewPath) || !!(urlViewMatch && urlViewUrl) ||
    pluginOverlayMatched;
  const hasPiResourceRouteFlag = !!piResourceFileMatch && !!piResourceFilePath;
  // The three preview routes share one overlay container (5.3). Each conjunct
  // requires its payload, not just the route match: `/pi-view` with no `url=`
  // must fall through to the content region exactly as it does today, or a
  // malformed link would open an empty dialog over a scrim with nothing in it.
  const previewOverlayOpen =
    hasPiResourceRouteFlag ||
    !!(fileViewMatch && fileViewCwd && fileViewPath) ||
    !!(urlViewMatch && urlViewUrl);
  // The RAW id of the session / diff / editor route. It is resolved to a canonical
  // held id by `useSessionRouteResolution` below (`selectedId`); nothing past that
  // point reads the raw param. See change: add-session-ui-deep-links-for-agents (D3).
  const routeSessionId =
    deriveSelectedSessionId(!!match, params, !!diffMatch, diffParams) ??
    (editorMatch ? editorParams?.id : undefined);

  // Seek-to-card reveal request. A one-shot `{ sessionId, nonce }`: the Seek
  // button in SessionHeader bumps `nonce` so re-seeking the SAME session (its
  // card may have been re-collapsed since) still re-fires the SessionList
  // reveal effect (keyed on nonce, not id). See change: add-seek-to-session-card.
  // A handled request is cleared, else a list that mounts again (sidebar expanded)
  // would pull the user back to it. See change: centralize-notification-center (D6).
  const [revealRequest, setRevealRequest] = useState<{ sessionId: string; nonce: number } | null>(null);
  const revealNonce = useRef(0);
  const seekToCard = useCallback((sessionId: string) => {
    revealNonce.current += 1;
    setRevealRequest({ sessionId, nonce: revealNonce.current });
  }, []);
  const clearRevealRequest = useCallback(() => setRevealRequest(null), []);

  // ── Read-only archived open (archive-sessions-lazy-load) ──
  // `/session/:id?archived=1` renders the transcript through the normal
  // subscribe-by-id path (the server hydrates archived ids from the index)
  // while the session stays OUT of the live `sessions` Map. The summary row
  // (fetched in the effect beside `archivedSummaryById`) only seeds the
  // header; the composer is hidden (readOnly).
  const archivedReadOnlyId =
    match && fileViewSearch.get("archived") === "1" ? routeSessionId : undefined;
  const folderHomeCwd = folderHomeMatch ? decodeFolderPath(folderHomeParams?.encodedCwd ?? "") : null;
  const folderEditorCwd = folderEditorMatch ? decodeFolderPath(folderEditorParams?.encodedCwd ?? "") : null;
  // One-shot terminal-focused entry: `?focus=terminal` on the folder editor
  // route. See change: fix-terminals-action-opens-terminal (D1).
  const [folderEditorSearch] = useSearchParams();
  const focusTerminalRequest = !!folderEditorMatch && folderEditorSearch.get("focus") === "terminal";
  const sidebar = useSidebarState();
  const chatViewRef = useRef<ChatViewHandle>(null);
  const isMobile = useMobile();
  // `?embed=1`: this tab shows the session without the session-list chrome.
  // See change: add-session-ui-deep-links-for-agents (D5).
  const embed = useEmbedMode();
  const installPrompt = useInstallPrompt();
  const remoteAccess = useRemoteAccessIndicator();
  const launchSource = useLaunchSource();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sessions, setSessions] = useState<Map<string, DashboardSession>>(new Map());
  const [sessionStates, setSessionStates] = useState<Map<string, SessionState>>(new Map());
  const sessionStatesRef = useRef(sessionStates);
  sessionStatesRef.current = sessionStates;
  // Plugin hooks read session state from the mirror, so only consumers of a
  // changed value re-render. See change: reduce-client-per-event-cost (D3).
  useLayoutEffect(() => publishSessionStates(sessionStates), [sessionStates]);
  // Per-session dashboard-local `/view` preview rows. Lives separately from
  // event-reducer state so the reducer never sees them. Merged with
  // `state.messages` by timestamp when passing to ChatView.
  // See change: render-file-previews.

  // Per-session chat-input drafts. Hydrated once from localStorage on mount,
  // then persisted (debounced) whenever the map changes.
  const [drafts, setDrafts] = useState<Map<string, string>>(() => readAllDrafts());
  // Track the previous drafts snapshot so the persist effect can compute a
  // precise write-set (added/changed keys) and delete-set (removed/emptied keys).
  const prevDraftsRef = useRef<Map<string, string>>(drafts);
  // Per-session pending pasted-image attachments. Lifted out of
  // useImagePaste's local useState into App so they survive the
  // unmount/remount of <CommandInput> caused by content-area route
  // changes (Settings, terminals, OpenSpec preview, …) and so they
  // do NOT leak across session switches. NOT persisted to
  // localStorage — base64 blobs are large and per-reload reset is
  // acceptable (see openspec/specs/chat-input-state).
  const [pendingImagesMap, setPendingImagesMap] = useState<Map<string, ImageContent[]>>(new Map());
  const [sessionCommands, setSessionCommands] = useState<Map<string, CommandInfo[]>>(new Map());
  // sessionFlows state was removed; the flow list is plugin-owned (the flows
  // plugin's catalog event). See change: pluginize-flows-via-registry;
  // flows-dock-chip-and-panel-actions.
  const [fileResults, setFileResults] = useState<{ query: string; files: FileEntry[] } | null>(null);
  // Per-session rel-paths that changed on disk while open in the editor pane
  // (drives the changed-on-disk banner). See change: split-editor-workspace.
  const [changedOnDisk, setChangedOnDisk] = useState<Map<string, Map<string, number>>>(() => new Map());
  // Per-session auto-canvas state (coexists with the URL-driven preview routes).
  // Folded from `canvas_intent` / `canvas_server_chip`. See change: auto-canvas.
  const [canvasMap, setCanvasMap] = useState<Map<string, import("./lib/canvas/canvas-gate.js").CanvasState>>(() => new Map());
  const [openspecMap, setOpenspecMap] = useState<Map<string, OpenSpecData>>(new Map());
  // Non-mobile artifact dialog (local-state, URL unchanged). Mobile keeps the
  // full-page preview route. See change: openspec-artifact-dialog-desktop.
  const [artifactDialog, setArtifactDialog] = useState<{ cwd: string; changeName: string; artifactId: string } | null>(null);
  // Folder-HEAD branch map (`cwd → branch | null`), synced via `git_head_update`.
  // See change: refresh-folder-header-branch.
  const [folderGitMap, setFolderGitMap] = useState<Map<string, string | null>>(new Map());
  const [openspecGroupsMap, setOpenspecGroupsMap] = useState<Map<string, { groups: OpenSpecGroup[]; assignments: Record<string, string>; changeOrder?: Record<string, string[]> }>>(new Map());
  // Worktree-spawn dialog for the OpenSpec board route (board is a top-level
  // overlay; SessionList's own dialog isn't in scope here).
  // See change: redesign-openspec-board.
  const [boardWorktreeForChange, setBoardWorktreeForChange] = useState<{ cwd: string; changeName: string } | null>(null);
  const [modelsMap, setModelsMap] = useState<Map<string, ModelInfo[]>>(new Map());
  // Per-session provider refresh failures from the latest `models_list`; drives
  // the model dropdown's footer notice.
  // See change: upgrade-model-selector-primitives.
  const [modelRefreshErrorsMap, setModelRefreshErrorsMap] = useState<Map<string, ProviderRefreshError[]>>(new Map());
  const [spawnResult, setSpawnResult] = useState<{ success: boolean; message: string } | null>(null);
  const [spawnErrors, setSpawnErrors] = useState<Map<string, import("./hooks/useMessageHandler.js").SpawnErrorDetail>>(new Map());
  const [resumeErrors, setResumeErrors] = useState<Map<string, string>>(new Map());
  // The most recent spawn that failed after the server accepted it (failed
  // `spawn_result` / `spawn_register_timeout` echoing its `requestId`). The
  // folder home re-enables Start when the id is its own. `seq` makes a repeated
  // id observable. See change: redesign-directory-home-split.
  const [failedSpawn, setFailedSpawn] = useState<{ requestId: string; seq: number } | null>(null);
  const onSpawnFailed = useCallback(
    (requestId: string) => setFailedSpawn((prev) => ({ requestId, seq: (prev?.seq ?? 0) + 1 })),
    [],
  );
  // Settings default model / thinking level — pre-selected (and tagged) on the
  // folder home. Hydrated from GET /api/config, refreshed on `config_updated`.
  const [spawnDefaults, setSpawnDefaults] = useState<{ defaultModel: string; defaultThinkingLevel: string }>({
    defaultModel: "",
    defaultThinkingLevel: "",
  });
  // Quick-spawn paths read the Settings defaults from the spawn-choice store.
  // See change: add-spawn-model-choice (D6).
  useEffect(() => mirrorSpawnDefaults(spawnDefaults), [spawnDefaults]);
  const [spawningCwds, setSpawningCwds] = useState<Set<string>>(new Set());
  const spawningCwdsRef = useRef<Set<string>>(spawningCwds);
  spawningCwdsRef.current = spawningCwds;
  const spawnTimeoutsRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  // Maps client-minted requestId → cwd, used to correlate session_added
  // back to the originating click for auto-select after spawn AND fork.
  // Lives alongside `spawningCwds` (which keeps placeholder + disabled-button
  // behavior cwd-keyed). See change: spawn-correlation-token.
  const pendingSpawnsRef = useRef<Map<string, PendingSpawnEntry>>(new Map());
  const [sessionOrderMap, setSessionOrderMap] = useState<Map<string, string[]>>(new Map());
  // ── fix-connect-snapshot-frame-loss (D7/D9) ── Snapshot-window ended
  // totals, per-group page offsets, and the snapshot generation counter that
  // re-runs OpenSpec reconciliation after every applied snapshot.
  const [endedTotalsMap, setEndedTotalsMap] = useState<Map<string, number>>(new Map());
  const [pagedCount, setPagedCount] = useState<Map<string, number>>(new Map());
  // close-registry-frame-shed-gaps (D3): paging reply generation (releases the
  // in-flight mark on ANY reply, incl. an empty one) and the per-group
  // exhausted marks (server reported `hasMore:false`). Owned here, derived in
  // `useMessageHandler`, consumed by `SessionList`.
  const [pageReplyGen, setPageReplyGen] = useState<Map<string, number>>(new Map());
  const [pageExhausted, setPageExhausted] = useState<Set<string>>(new Set());
  // archive-sessions-lazy-load: folder group key → archived count, replaced
  // by `sessions_snapshot`, maintained by `session_archived` /
  // `archived_count_updated`. Drives the per-folder `Archive (N)` fold.
  const [archivedCountMap, setArchivedCountMap] = useState<Map<string, number>>(new Map());
  // Platform the server keys `archivedCountMap` with; SessionList folds folder
  // paths with it. See change: fix-archive-fold-key-and-filter-chips.
  const [pathKeyPlatform, setPathKeyPlatform] = useState<NodeJS.Platform | undefined>(undefined);
  // Read-only archived deep link (`/session/:id?archived=1`): summary row
  // fetched from `/api/sessions/archived/:id` to seed the header when the
  // session is not (and must not be) in the live `sessions` Map.
  const [archivedSummaryById, setArchivedSummaryById] = useState<Map<string, ArchivedSessionSummary>>(new Map());
  // Ids whose summary fetch failed: the archived header + pane say "unavailable"
  // instead of "loading". See change: fix-archived-session-view-header-and-stale-artifact-tab (D1b).
  const [archivedSummaryFailed, setArchivedSummaryFailed] = useState<Set<string>>(new Set());
  // Fetch the summary that seeds the read-only header (skip when the id is
  // live-resident — a restored session renders from the `sessions` Map).
  useEffect(() => {
    const id = archivedReadOnlyId;
    if (!id || sessions.has(id) || archivedSummaryById.has(id) || archivedSummaryFailed.has(id)) return;
    let alive = true;
    fetchArchivedSessionById(id)
      .then((item) => {
        if (alive) setArchivedSummaryById((prev) => new Map(prev).set(id, item));
      })
      .catch(() => {
        // The transcript still renders via the replay; header + pane show "unavailable".
        if (alive) setArchivedSummaryFailed((prev) => new Set(prev).add(id));
      });
    return () => {
      alive = false;
    };
  }, [archivedReadOnlyId, sessions, archivedSummaryById, archivedSummaryFailed]);
  const [snapshotGeneration, setSnapshotGeneration] = useState(0);
  // ── Session route resolution (add-session-ui-deep-links-for-agents D3) ──
  // `/session/:id` → canonical held id, with a server lookup for ids outside the
  // windowed snapshot. `selectedId` is the CANONICAL id (undefined while pending /
  // not found), computed synchronously, so subscription, history, drafts, mark-read,
  // the viewed tracker and the diff fetch never see a prefix or a mis-cased id.
  const [lookupOnlyIds, setLookupOnlyIds] = useState<Set<string>>(() => new Set());
  const mergeLookupRows = useCallback((rows: DashboardSession[]) => {
    setSessions((prev) => mergeLookupRowsIntoMap(prev, rows));
    setLookupOnlyIds((prev) => addLookupOnly(prev, rows.map((r) => r.id)));
  }, []);
  const sessionRoute = useSessionRouteResolution({
    routeId: routeSessionId,
    sessions,
    snapshotGeneration,
    archivedReadOnlyId,
    mergeLookupRows,
    onAuthRequired: () => {
      const to = loginRedirectFor("auth_required", window.location.pathname, window.location.search);
      if (to) rawNavigate(to, { replace: true });
    },
  });
  const selectedId = sessionRoute.canonicalId;
  // A reveal nobody handled (sidebar collapsed) is over once another session is open.
  useEffect(() => {
    setRevealRequest((prev) => (prev && prev.sessionId !== selectedId ? null : prev));
  }, [selectedId]);
  const selectedSessionIdRef = useRef<string | undefined>(selectedId);
  selectedSessionIdRef.current = selectedId;
  const diffSessionId = diffMatch ? (selectedId ?? null) : null;
  // Drives the server-side viewed-session tracker for unread state.
  // See change: session-card-unread-stripes.
  useViewDispatcher({
    viewedSessionId: selectViewedSessionId(match, selectedId ? { id: selectedId } : undefined),
    connectionStatus: status,
    send,
  });
  // Tells the server which transcripts need full-rate streaming.
  // See change: reduce-live-stream-bandwidth.
  useVisibleTranscriptsDispatcher({ connectionStatus: status, socket: ws, send });
  // Terminal snapshot applied ON THE CURRENT CONNECTION — the readiness gate
  // for the one-shot `?focus=terminal` entry (design D2a). Gated on
  // `status === "connected"` so a focus entry during an offline/connecting
  // window cannot act on the previous connection's stale terminal set. See
  // change: fix-terminals-action-opens-terminal.
  const terminalsReady = status === "connected" && snapshotGeneration > 0;
  // Live `sessions` mirror for useMessageHandler (order filtering + live
  // endedTotals transitions read it synchronously outside setState updaters).
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  // Shared by useOpenSpecReconcile (marks) and useMessageHandler (releases on
  // `final:true` openspec_get_result).
  const openspecGetInflightRef = useRef<Map<string, OpenSpecGetInflight>>(new Map());
  const [pinnedDirectories, setPinnedDirectories] = useState<string[]>([]);
  // Favorite model labels ("provider/id"), server-persisted. Synced via
  // `favorite_models_updated`; cold-loaded from GET /api/favorite-models.
  // See change: enrich-model-selector-capabilities-favorites.
  const [favoriteModels, setFavoriteModels] = useState<string[]>([]);
  // folder-workspaces: full workspace list, kept in sync via workspaces_updated broadcast.
  const [workspaces, setWorkspaces] = useState<import("@blackbelt-technology/pi-dashboard-shared/browser-protocol.js").Workspace[]>([]);
  // persist-folder-collapse-server-side: canonical collapsed folder keys, kept
  // in sync via the `collapsed_folders_updated` broadcast (delivered in the
  // connect snapshot too). Server is the single source of truth — no optimistic
  // mirror, matching the `workspaces_updated` convention below.
  const [collapsedFolders, setCollapsedFolders] = useState<string[]>([]);
  // add-focus-mode-and-card-block-toggles: accordion pinned-open folders, same
  // channel + same server-owned convention as collapsedFolders.
  const [expandedFolders, setExpandedFolders] = useState<string[]>([]);
  // Configured sidebar folder behavior (Settings → Sessions), hydrated from
  // /api/config on mount and on `config_updated {section:"sessions"}`.
  const [configFolderListMode, setConfigFolderListMode] = useState<"classic" | "accordion">("classic");
  const [folderAttentionPeek, setFolderAttentionPeek] = useState<boolean>(true);
  // session-list-group-by: server-owned grouping prefs (`group_by_prefs_updated`,
  // sent in the connect burst before any folder-materializing frame).
  // `undefined` until the snapshot lands — also the urgency migration's gate.
  const [groupByPrefs, setGroupByPrefs] = useState<GroupByPrefs | undefined>(undefined);
  // configurable-session-card-sections: session-card section visibility
  // snapshot, synced via `card_sections_updated`. Server-authoritative.
  const [cardSections, setCardSections] = useState<CardSectionPrefs>({});
  const [pinDialogOpen, setPinDialogOpen] = useState(false);
  const [terminals, setTerminals] = useState<Map<string, TerminalSession>>(new Map());
  const pendingTerminalCwdRef = useRef<string | null>(null);
  const lastCreatedTerminalIdRef = useRef<string | null>(null);
  // UI preference: show worktree spawn buttons. Fetched from /api/config on
  // mount. Defaults to true while loading. See change:
  // openspec-worktree-spawn-button.
  const [gitWorktreeEnabled, setGitWorktreeEnabled] = useState<boolean>(true);
  // OpenSpec fleet switches from dashboard config, hydrated by the mount-time
  // /api/config fetch below: `offerInitialization` suppresses the ABSENT
  // folder-section offer fleet-wide (D3); `enabled` additionally gates the
  // folder menu's re-enable item. Defaults match the server's
  // (true / true). See change: add-openspec-init-affordances.
  const [openspecOfferInitialization, setOpenspecOfferInitialization] = useState<boolean>(true);
  const [openspecEnabled, setOpenspecEnabled] = useState<boolean>(true);
  const [discoveredServers, setDiscoveredServers] = useState<import("./components/connectivity/ServerSelector.js").DiscoveredServerInfo[]>([]);
  // Global chat-display preferences. `undefined` until the initial GET
  // /api/preferences/display response lands. When the server returns
  // `displayPrefs: undefined` the FirstLaunchDisplayModal opens.
  // See change: configurable-chat-display.
  const [displayPrefs, setDisplayPrefs] = useState<import("@blackbelt-technology/pi-dashboard-shared/display-prefs.js").DisplayPrefs | undefined>(undefined);
  // "Auto-hide surfaced rows" (default on): off ignores every surface time limit.
  useEffect(() => {
    dockSurfaces.setAutoHide(displayPrefs?.dockSurfaceAutoHide ?? true);
  }, [displayPrefs?.dockSurfaceAutoHide]);
  const [displayPrefsLoaded, setDisplayPrefsLoaded] = useState(false);
  // Confirmed-seedless signal: true ONLY when the mount GET succeeds AND
  // returns `displayPrefs === undefined`. Distinct from `loaded && undefined`
  // because `setDisplayPrefsLoaded(true)` runs in the fetch `finally` even on
  // a failed GET — a 403/flap must NOT open the first-launch modal.
  // See change: fix-first-launch-display-modal-stuck-on-mobile.
  const [displayPrefsSeedless, setDisplayPrefsSeedless] = useState(false);
  const subscribedRef = useRef(new Set<string>());
  const maxSeqMapRef = useRef(new Map<string, number>());
  // Strategy A (reduce-session-replay-traffic): durable replay-cache writer +
  // "already rehydrated from IndexedDB" guard so reconnect re-subscribes don't
  // re-read (and clobber) live state. See change: reduce-session-replay-traffic.
  // Durable entries are scoped to the server that wrote them (`host:port`), so a
  // colliding sessionId can never serve another server's history. The ref mirrors
  // the derived key every render, so it is never stale relative to `wsUrl`; the
  // persister reads it at FLUSH time and rehydrate at read time.
  // See change: purge-replay-cache-on-reset-paths.
  const serverKey = useMemo(() => deriveServerKey(wsUrl), [wsUrl]);
  const serverKeyRef = useRef(serverKey);
  serverKeyRef.current = serverKey;
  const replayPersisterRef = useRef(
    createReplayPersister(replayCache, undefined, () => serverKeyRef.current),
  );
  const rehydratedRef = useRef(new Set<string>());
  // Per-session "history loading" flag: true between sending `subscribe`
  // and the first content / terminal / failure / timeout. Drives the
  // ChatView loading indicator. See change: show-chat-history-loading-indicator.
  // Per-session "replay in flight" flag: armed with `loadingHistory` on every
  // `subscribe`, but cleared only by the TERMINAL `event_replay` batch (or the
  // failure edge / safety net) rather than by first content. Drives the
  // ChatView in-flight pill. See change: show-replay-in-flight-indicator.
  // Both flags, their timers, the failed mark and the elapsed clock live in
  // `useHistoryLoadState` (reconnect reset included).
  // See change: show-session-history-load-state (design D2).
  const hasChatContentFor = useCallback(
    (id: string) => hasChatContent(sessionStatesRef.current.get(id), sessionsRef.current.get(id)?.pendingQueues?.steering),
    [],
  );
  const {
    loadingHistory, setLoadingHistory, loadingHistoryTimersRef,
    replayInFlight, setReplayInFlight, replayInFlightTimersRef,
    historyLoadFailed, historyLoadStartedAt,
    beginLoadingHistory, beginReplayInFlight,
    markHistoryLoadFailed, clearHistoryLoadFailed, resetAllHistoryLoad,
  } = useHistoryLoadState({ status, hasContent: hasChatContentFor });
  // Per-session windowed-replay gap. Non-empty only for sessions the server
  // bounded via `maxReplayEvents`. See change: lazy-load-session-history.
  const [historyGaps, setHistoryGaps] = useState<Map<string, import("./lib/chat/history-gap.js").HistoryGapState>>(new Map());
  // Bumped once per successful backfill splice; drives ChatView's scroll-anchor
  // restore. See change: lazy-load-session-history.
  const [historySpliceRev, setHistorySpliceRev] = useState(0);
  // After overlay-url-routing: shell overlays are URL-driven via the
  // useRoute matches declared above. `previewState`, `specsBrowserCwd`,
  // `archiveBrowserCwd`, `diffViewSessionId`, and the three useContentViews
  // `useState`s are gone; their values are derived from URL params.
  // Flow YAML / agent detail / architect detail remain plugin-owned and
  // are NOT migrated by this change (see proposal §6).

  const {
    handleOpenDirectorySettings,
    handleViewPiResourceFile,
  } = useContentViews({ navigate });

  // Transactional server switching — see openspec/changes/safe-server-switch.
  // Opens a staging WebSocket first; only commits state/localStorage after
  // it reaches OPEN. On failure, live connection is preserved intact.
  const inFlightSwitchKeyRef = useRef<string | null>(null);
  const [inFlightSwitchKey, setInFlightSwitchKey] = useState<string | null>(null);
  const handleServerSwitch = useCallback((host: string, port: number) => {
    const key = `${host}:${port}`;
    if (inFlightSwitchKeyRef.current) return; // ignore duplicate clicks
    inFlightSwitchKeyRef.current = key;
    setInFlightSwitchKey(key);
    const wsProto = wsProtocol === "wss:" ? "wss:" : "ws:";
    // Discarded with a stated handler — the switch reports its own failures via
    // `notifyError`, but an unexpected rejection must still be observable.
    // See change: cleanup-client-plugin-promises.
    void performServerSwitch(
      { host, port, wsProtocol: wsProto },
      {
        openStagingSocket,
        clearInMemoryState: () => {
          setSessions(new Map());
          setSessionStates(new Map());
          setSessionCommands(new Map());
          setOpenspecMap(new Map());
          setFolderGitMap(new Map());
          setOpenspecGroupsMap(new Map());
          setTerminals(new Map());
          // Readiness must be connection-scoped: clearing terminals without
          // zeroing the snapshot generation leaves `terminalsReady` (`
          // snapshotGeneration > 0`) true against an empty set, so a
          // `?focus=terminal` entry would create a terminal instead of waiting
          // for the new server's snapshot. See change:
          // fix-terminals-action-opens-terminal.
          setSnapshotGeneration(0);
          // Snapshot-window bookkeeping is scoped to one server's registry —
          // stale endedTotals / page offsets from server A must not render
          // against server B. See change: fix-connect-snapshot-frame-loss.
          setEndedTotalsMap(new Map());
          setArchivedCountMap(new Map());
          // An open setup-script prompt or a pending approval belongs to the old
          // server. See change: worktree-init-confirm-over-ws (D9).
          initApproval.reset();
          setPathKeyPlatform(undefined);
          setPagedCount(new Map());
          // Per-session refresh failures are scoped to one server's bridges;
          // a stale notice from server A must not render against server B.
          // See change: upgrade-model-selector-primitives.
          setModelRefreshErrorsMap(new Map());
          // Gap bookkeeping is scoped to ONE server's replay window. Server B
          // may hold the same sessionId and replay it unwindowed; a surviving
          // `tailMinSeq` / `gapCount` from server A would then splice a false
          // divider into a transcript that has no gap at all.
          // See change: lazy-load-session-history.
          setHistoryGaps(new Map());
          setHistorySpliceRev(0);
          // Flags, timers, failed marks and clocks are one server's too; a
          // stale timer would mark a false failure against server B.
          // See change: show-session-history-load-state (design D2).
          resetAllHistoryLoad();
          subscribedRef.current.clear();
          // Strategy A (reduce-session-replay-traffic): drop the replay-cursor
          // guards too. Otherwise switching back to a server that still has the
          // same sessionId skips rehydration (rehydratedRef hit) and resubscribes
          // with a stale maxSeq against the now-empty sessionStates map.
          maxSeqMapRef.current.clear();
          rehydratedRef.current.clear();
          // Drop the replay buffers accumulated against the PREVIOUS server.
          // `flush()` stamps entries with the key current at flush time, so a
          // surviving buffer would be persisted under the new server's identity.
          // Purely in-memory: the durable store is deliberately NOT purged, since
          // entries are server-scoped and stay valid for a switch back.
          // See change: purge-replay-cache-on-reset-paths.
          replayPersisterRef.current.resetBuffers();
          // A recovery offer is scoped to one server boot; drop it so a
          // stale offer from server A can't reopen IDs on server B.
          // See change: reopen-sessions-after-shutdown.
          clearRecoveryOffer();
          // Pending sudo prompts / cache metadata belong to server A; they must
          // not render (or answer) through server B's socket. Subscribers stay.
          resetSudoCredentialBusForServerSwitch();
          // Setup runs and past toasts belong to server A too.
          // See change: centralize-notification-center (D3, D7).
          initStore.resetForServerSwitch();
          notificationHistory.reset();
          // The next server's first `questions_update` is a baseline (never rings)
          // and server A's pending review arrivals must not outlive it.
          // See change: add-review-rows-to-question-stack.
          questionStore.reset();
          reviewArrivals.reset();
        },
        setWsUrl,
        persistLastServer: (h, p) => {
          localStorage.setItem(LAST_SERVER_KEY, `${h}:${p}`);
        },
        notifyError: (msg) => showToast(msg, "error"),
      },
    )
      .catch(logRejection("App.performServerSwitch"))
      .finally(() => {
        inFlightSwitchKeyRef.current = null;
        setInFlightSwitchKey(null);
      });
  }, []);

  // Parse current server host/port from wsUrl
  const currentServerHost = useMemo(() => {
    try {
      const u = new URL(wsUrl.replace("ws://", "http://").replace("wss://", "https://"));
      return u.hostname;
    } catch { return "localhost"; }
  }, [wsUrl]);
  const currentServerPort = useMemo(() => {
    try {
      const u = new URL(wsUrl.replace("ws://", "http://").replace("wss://", "https://"));
      return parseInt(u.port, 10) || 8000;
    } catch { return 8000; }
  }, [wsUrl]);

  const clearSpawningCwd = useCallback((cwd: string) => {
    setSpawningCwds((prev) => {
      if (!prev.has(cwd)) return prev;
      const next = new Set(prev);
      next.delete(cwd);
      return next;
    });
    const timer = spawnTimeoutsRef.current.get(cwd);
    if (timer) {
      clearTimeout(timer);
      spawnTimeoutsRef.current.delete(cwd);
    }
  }, []);

  // Add a cwd to the spawning set + arm a 30s safety timeout, guarding
  // against double-add/double-timeout. Used by WorktreeSpawnDialog's
  // `onSpawnStart` so a placeholder appears from dialog submit (covering
  // the createWorktree window), before `handleSpawnSession` runs.
  // See change: add-worktree-spawn-placeholder-card.
  const addSpawningCwd = useCallback((cwd: string) => {
    setSpawningCwds((prev) => {
      if (prev.has(cwd)) return prev;
      const next = new Set(prev);
      next.add(cwd);
      return next;
    });
    if (!spawnTimeoutsRef.current.has(cwd)) {
      const timer = setTimeout(() => {
        spawnTimeoutsRef.current.delete(cwd);
        clearSpawningCwd(cwd);
      }, 30_000);
      spawnTimeoutsRef.current.set(cwd, timer);
    }
  }, [clearSpawningCwd]);

  // Live snapshot of visible-cwd inputs for the off-screen spawn_error
  // toast fallback. Updated every render so the latest pinned/workspace/
  // session set drives the isVisibleCwd check inside useMessageHandler.
  // See change: harden-worktree-spawn.
  const cwdVisibilityInputsRef = useRef({
    pinnedDirectories: [] as ReadonlyArray<string>,
    workspaces: [] as ReadonlyArray<{ folders: ReadonlyArray<string> }>,
    sessions: [] as ReadonlyArray<{ cwd: string }>,
  });
  cwdVisibilityInputsRef.current = {
    pinnedDirectories,
    workspaces,
    sessions: Array.from(sessions.values()).map((s) => ({ cwd: s.cwd })),
  };

  // Single send point for the pending-prompt resync (`prompt_resync_request`,
  // design D9 of fix-pending-prompt-lost-on-replay): the refresh coordinator
  // AND the desync affordance both fire it, so exactly one request goes out per
  // refresh / affordance activation. `requestId` correlates the reply so the
  // server delivers it requester-scoped as a critical frame.
  // Declared BEFORE `handleRefreshChat`, which lists it as a dependency.
  const requestPromptResync = useCallback((id: string) => {
    send({
      type: "prompt_resync_request",
      sessionId: id,
      // `crypto.randomUUID` is secure-context-only and the dashboard is
      // legitimately served over plain HTTP on LAN IPs; randomUuid() has a
      // getRandomValues fallback, so the refresh resync is never inert there.
      requestId: randomUuid(),
    });
  }, [send]);

  // Chat refresh: invalidate the durable entry BEFORE resetting in-memory state,
  // so an interrupted refresh can't leave a reset view paired with a surviving
  // cache entry (which rehydrates as authoritative on the next load). One shared
  // callback for the header + mobile actions so the two cannot drift.
  // See change: purge-replay-cache-on-reset-paths.
  const handleRefreshChat = useCallback((sid: string) => {
    void refreshChat(sid, {
      dropPersisted: (id) => replayPersisterRef.current.drop(id),
      // The refresh reset carries unanswered interactive requests + their
      // `ui-<requestId>` rows, exactly like the four reducer-side reset sites,
      // so the dialog a resync restores cannot be erased by the reset the
      // refresh itself performs (design D8/D9).
      // See change: fix-pending-prompt-lost-on-replay.
      resetSessionState: (id) =>
        setSessionStates((prev) => {
          const next = new Map(prev);
          next.set(id, { ...createInitialState(), ...carryInteractiveRequests(prev.get(id)) });
          return next;
        }),
      resetCursor: (id) => {
        maxSeqMapRef.current.set(id, 0);
      },
      markSubscribed: (id) => {
        subscribedRef.current.delete(id);
        subscribedRef.current.add(id);
      },
      subscribe: (id) => send({ type: "subscribe", sessionId: id, lastSeq: 0 }),
      // Called with `{ restart: true }` (a refresh is a new load).
      // See change: show-session-history-load-state (design D5).
      beginLoadingHistory,
      beginReplayInFlight: (id) => beginReplayInFlight(id),
      requestPromptResync,
    }).catch(logRejection("App.handleRefreshChat"));
  }, [send, beginLoadingHistory, beginReplayInFlight, requestPromptResync]);

  /**
   * Request the gap slice adjacent to the head. Single-flight is enforced
   * server-side too (a second concurrent request is refused with `in_flight`,
   * not queued); the local `pending` flip is the UI half of the same rule.
   * See change: lazy-load-session-history (D6, D9).
   */
  const handleLoadEarlier = useCallback(() => {
    const sid = selectedSessionIdRef.current;
    if (!sid) return;
    const gap = historyGaps.get(sid);
    // D11: the trigger stays disarmed until the initial replay has terminated.
    // A resolved gap (`twoSidedTerminus`) is also disarmed at resolution —
    // belt-and-braces: the terminus renders no button, and the auto-load
    // predicate is head-free-only, but the state must not offer a handle.
    if (!gap || !gap.armed || gap.pending || gap.twoSidedTerminus) return;
    const { fromSeq, toSeq } = nextBackfillRange(gap);
    if (toSeq < fromSeq) return;
    setHistoryGaps((prev) => {
      const next = new Map(prev);
      next.set(sid, { ...gap, pending: true, failed: false });
      return next;
    });
    send({ type: "history_backfill", sessionId: sid, fromSeq, toSeq });
  }, [send, historyGaps]);

  const handleMessage = useMessageHandler(
    { setSessions, setSessionStates, setSessionCommands, setFileResults, setChangedOnDisk, setOpenspecMap, setFolderGitMap, setOpenspecGroupsMap, setModelsMap, setModelRefreshErrorsMap, setSpawnResult, setSessionOrderMap, setPinnedDirectories, setCollapsedFolders, setExpandedFolders, setCardSections, setGroupByPrefs, setFavoriteModels, setWorkspaces, setTerminals, setDiscoveredServers, setSpawnErrors, setResumeErrors, setDisplayPrefs, setLoadingHistory, setReplayInFlight, setCanvasMap, setHistoryGaps, setHistorySpliceRev, setEndedTotalsMap, setArchivedCountMap, setPathKeyPlatform, setPagedCount, setPageReplyGen, setPageExhausted, setSnapshotGeneration, setLookupOnlyIds },
    { send, navigate, clearSpawningCwd, spawningCwdsRef, subscribedRef, pendingTerminalCwdRef, lastCreatedTerminalIdRef, maxSeqMapRef, selectedSessionIdRef, pendingSpawnsRef, onSpawnFailed, cwdVisibilityInputsRef, loadingHistoryTimersRef, replayInFlightTimersRef, replayPersister: replayPersisterRef.current, showToast, sessionsRef, openspecGetInflightRef, endedTotalsMap, markHistoryLoadFailed, clearHistoryLoadFailed },
  );

  // D7: rendered cwds the OpenSpec reconciliation may pull for — non-ended
  // session cards, pinned folder cards, and the selected session's pane (any
  // status). Deliberately over-approximates the sidebar's filter state: the
  // pull is bounded by the settled-map / in-flight gates, not filter
  // exactness. Ended cards and stub groups never enter the set.
  // See change: fix-connect-snapshot-frame-loss.
  const archiveSessionList = useMemo(() => [...sessions.values()], [sessions]);
  // Dock surfaces accept requests only for known sessions and sweep the stored closes of the rest.
  // An empty map is the pre-snapshot state, never "every session is gone".
  // See change: move-canvas-server-chip-to-dock-lane (D1, D2).
  useEffect(() => {
    if (sessions.size > 0) dockSurfaces.setKnownSessions(sessions.keys());
  }, [sessions]);
  // Live session cwds → gates "Apply fix to file" in file previews (md-read/write
  // 403 any other cwd). A primitive key keeps the provider value stable across
  // session churn. See change: add-preview-apply-fix-to-file.
  const sessionCwdKey = useMemo(() => liveCwdKey(archiveSessionList.map((s) => s.cwd)), [archiveSessionList]);
  const archiveCandidates = useArchiveEntries(archiveCwd, openspecMap);
  const renderedCwds = useMemo(
    () =>
      computeRenderedCwds({
        sessions: archiveSessionList,
        pinnedDirectories,
        selectedSession: selectedId ? sessions.get(selectedId) : undefined,
        // Active route surfaces: a direct load of an OpenSpec board/preview for an
        // unpinned, ended-only folder renders no card, so without these the route
        // directory would never pull and the view would stay loading.
        routeCwds: [openspecPreviewCwd, openspecBoardCwd],
        archive: archiveCwd ? { cwd: archiveCwd, entries: archiveCandidates.entries } : null,
      }),
    [archiveSessionList, sessions, pinnedDirectories, selectedId, openspecPreviewCwd, openspecBoardCwd, archiveCwd, archiveCandidates.entries],
  );

  useOpenSpecReconcile({
    renderedCwds,
    openspecMap,
    send,
    status,
    snapshotGeneration,
    inflightRef: openspecGetInflightRef,
  });

  useEffect(() => {
    return onMessage(handleMessage);
  }, [onMessage, handleMessage]);

  // Pipeline-trust frames feed a tiny eager store (a snapshot sent before the lazy host chunk
  // loads is kept); a closed socket drops its requests, the next connect re-sends them.
  // See change: dashboard-grant-pipeline-trust.
  useEffect(() => pipelineTrustStore.connect(onMessage, send), [onMessage, send]);
  useEffect(() => {
    if (ws === null) pipelineTrustStore.clear();
  }, [ws]);
  useWorktreeInitConfirmConnection({ onMessage, send, ws, wsUrl });

  // Stale running-tool reconcile: heal a tool card whose terminal
  // `tool_execution_end` was dropped on the WS hop, via the independent HTTP
  // tool-result route. Session-scoped (survives transcript virtualization).
  // See change: fix-stuck-tool-card-on-dropped-event.
  useStaleToolReconcile(sessionStates, setSessionStates, apiBase);
  // Drop prompt-answer drafts once their request leaves `pending` (state-driven). See change: fix-input-state-consistency.
  useDraftSweep(sessionStates);
  // Runtime plugins (design D10/D21): load the admitted listing once the API base is known (a remote
  // server or a page without an import map loads nothing), and re-fetch on every `plugins_changed`.
  // See change: decouple-plugins-from-core (tasks 6.14, 6.17).
  // biome-ignore lint/correctness/useExhaustiveDependencies: `apiBase` is the re-run trigger; the loader reads it via `getApiBase()`
  useEffect(
    () => startRuntimePluginLoader({ registry: _pluginRegistry, buildTimeIds: _buildTimePluginIds, buildTimeRoutes: _buildTimeRoutes }),
    [apiBase],
  );
  // A runtime plugin that owns event types: earlier raw rows of those types become one group row (D5 item 4, R8).
  useEffect(() => {
    const onRegistered = (e: Event) => {
      const detail = (e as CustomEvent<{ owners?: Parameters<typeof regroupAllSessionStates>[1]; reducerIds?: string[] }>).detail;
      if (detail?.owners?.length) setSessionStates((prev) => regroupAllSessionStates(prev, detail.owners!));
      // A late reducer slice / finalizer never sees events already reduced: re-fold every subscribed
      // session through the chat-refresh path (drop cache, reset, `lastSeq: 0`).
      // See change: externalize-flows-and-subagents (D13).
      if (detail?.reducerIds?.length) for (const sid of [...subscribedRef.current]) handleRefreshChat(sid);
    };
    window.addEventListener(RUNTIME_PLUGINS_REGISTERED_EVENT, onRegistered);
    return () => window.removeEventListener(RUNTIME_PLUGINS_REGISTERED_EVENT, onRegistered);
  }, [handleRefreshChat]);

  // Fetch the gitWorktreeEnabled preference on mount.
  // See change: openspec-worktree-spawn-button.
  useEffect(() => {
    fetch(`${apiBase}/api/config`)
      .then((r) => r.json())
      .then((d) => {
        if (d.success && typeof d.data?.gitWorktreeEnabled === "boolean") {
          setGitWorktreeEnabled(d.data.gitWorktreeEnabled);
        }
        // Seed plugin configs from persisted config.json so plugin settings
        // (e.g. flows.editFlow) survive reload. The POST write path persists +
        // broadcasts; this is the missing read-back/hydration half.
        // See change: fix-plugin-config-write-persistence.
        if (d.success && d.data?.plugins && typeof d.data.plugins === "object") {
          initPluginConfigs(d.data.plugins as Record<string, Record<string, unknown>>);
        }
        // On-demand AI mermaid repair gate (opt-in; server resolves enabled/model).
        // See change: add-mermaid-ai-repair.
        hydrateMermaidRepairConfig(d);
        // Editor large-file limit mirror (the CappedViewer gate waits on it).
        // See change: gate-changed-on-disk-by-content.
        hydrateEditorLimitsConfig(d);
        if (d.success) {
          setConfigFolderListMode(d.data?.folderListMode === "accordion" ? "accordion" : "classic");
          if (typeof d.data?.folderAttentionPeek === "boolean") setFolderAttentionPeek(d.data.folderAttentionPeek);
          setSpawnDefaults({
            defaultModel: typeof d.data?.defaultModel === "string" ? d.data.defaultModel : "",
            defaultThinkingLevel: typeof d.data?.defaultThinkingLevel === "string" ? d.data.defaultThinkingLevel : "",
          });
        }
        // Hydrate the OpenSpec fleet switches the readiness affordances read
        // (folder-section offer suppression + menu re-enable gating).
        // See change: add-openspec-init-affordances.
        const os = d.data?.openspec;
        if (d.success && os && typeof os === "object") {
          if (typeof os.offerInitialization === "boolean") setOpenspecOfferInitialization(os.offerInitialization);
          if (typeof os.enabled === "boolean") setOpenspecEnabled(os.enabled);
        }
      })
      .catch(() => {});
  }, []);

  // Live bind facts for the toolbar Remote access button and its dialog (the
  // server replays this on every connect, so a restart converges too).
  // See change: add-remote-access-wizard.
  useEffect(() => {
    if (!onMessage) return;
    return onMessage((msg: any) => {
      if (msg?.type === "reachability_updated" && msg.reachability) reachabilityStore.set(msg.reachability);
    });
  }, [onMessage]);

  // Live re-hydration of the OpenSpec fleet switches: a PUT /api/config with
  // an openspec section (settings toggle, opt-out add/remove) broadcasts
  // `config_updated` — re-fetch so mounted folder sections re-gate without a
  // reload. See change: add-openspec-init-affordances.
  useEffect(() => {
    if (!onMessage) return;
    return onMessage((msg: any) => {
      if (
        msg?.type !== "config_updated" ||
        (msg.section !== "openspec" && msg.section !== "sessions" && msg.section !== "editor")
      ) {
        return;
      }
      fetch(`${apiBase}/api/config`)
        .then((r) => r.json())
        .then((d) => {
          // A raised/lowered editor large-file limit re-gates open tabs live.
          // See change: gate-changed-on-disk-by-content.
          if (msg.section === "editor") hydrateEditorLimitsConfig(d);
          if (d?.success && msg.section === "sessions") {
            setConfigFolderListMode(d.data?.folderListMode === "accordion" ? "accordion" : "classic");
            if (typeof d.data?.folderAttentionPeek === "boolean") setFolderAttentionPeek(d.data.folderAttentionPeek);
            setSpawnDefaults({
              defaultModel: typeof d.data?.defaultModel === "string" ? d.data.defaultModel : "",
              defaultThinkingLevel: typeof d.data?.defaultThinkingLevel === "string" ? d.data.defaultThinkingLevel : "",
            });
          }
          const os = d?.data?.openspec;
          if (d?.success && os && typeof os === "object") {
            if (typeof os.offerInitialization === "boolean") setOpenspecOfferInitialization(os.offerInitialization);
            if (typeof os.enabled === "boolean") setOpenspecEnabled(os.enabled);
          }
        })
        .catch(() => {});
    });
  }, [onMessage, apiBase]);

  // Fetch global chat-display prefs once on mount, then run the legacy
  // `show-debug-tools` localStorage migration (idempotent). The reply may
  // carry `displayPrefs: undefined`, in which case the FirstLaunchDisplay
  // Modal opens. See change: configurable-chat-display.
  useEffect(() => {
    let cancelled = false;
    // Discarded with a stated handler. See change: cleanup-client-plugin-promises.
    void (async () => {
      try {
        const r = await fetch(`${apiBase}/api/preferences/display`, { credentials: "include" });
        if (!r.ok) return;
        const body = await r.json() as { displayPrefs?: import("@blackbelt-technology/pi-dashboard-shared/display-prefs.js").DisplayPrefs };
        if (cancelled) return;
        setDisplayPrefs(body.displayPrefs);
        // Only a successful GET with no stored prefs is a genuine first launch.
        if (body.displayPrefs === undefined) setDisplayPrefsSeedless(true);
      } catch { /* ignore */ }
      finally {
        if (!cancelled) setDisplayPrefsLoaded(true);
      }
      // Legacy `show-debug-tools` migration. Runs once per browser; the key
      // is removed on first PATCH so subsequent renders no-op.
      try {
        const legacy = localStorage.getItem("show-debug-tools");
        if (legacy !== null) {
          await fetch(`${apiBase}/api/preferences/display`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ debugTools: legacy === "true" }),
            credentials: "include",
          });
          localStorage.removeItem("show-debug-tools");
        }
      } catch { /* ignore */ }
    })().catch(logRejection("App.loadDisplayPrefs"));
    return () => { cancelled = true; };
  }, [apiBase]);

  // persist-folder-collapse-server-side: one-shot migration of a pre-change
  // `dashboard:collapsedGroups` localStorage value up to the server.
  //
  // Runs only AFTER the connect snapshot (`snapshotGeneration > 0`), so the
  // server's current set is known and the merge is a UNION rather than a blind
  // overwrite. Sends only keys the server is known to lack — a no-op mutation
  // emits no echo (see `handleSetFolderCollapsed`), which would hang the
  // handshake — and clears the legacy key once every canonical legacy key is
  // present in the latest known set. A dropped socket leaves the key for the
  // next load; a 10-load attempt backstop drops it regardless.
  const migrationSentKeysRef = useRef<Set<string>>(new Set());
  const migrationCountedRef = useRef(false);
  useEffect(() => {
    if (snapshotGeneration === 0) return;
    const legacy = readLegacyCollapsedGroups();
    if (!legacy) return;
    const platform = inferPlatform([...legacy.keys, ...collapsedFolders]);
    const known = new Set(collapsedFolders.map((k) => pathKey(k, platform)));
    const countAttempt = !migrationCountedRef.current;
    const decision = decideCollapsedFoldersMigration({
      legacy,
      knownServerKeys: known,
      sentKeys: migrationSentKeysRef.current,
      platform,
      countAttempt,
    });
    if (countAttempt) migrationCountedRef.current = true;
    if (decision.clearLegacy) {
      if (decision.backstopDropped) {
        console.warn(
          "[collapsed-folders-migration] dropped unconfirmed legacy keys after the attempt backstop",
        );
      }
      clearLegacyCollapsedGroups();
      return;
    }
    for (const path of decision.toSend) {
      migrationSentKeysRef.current.add(path);
      send({ type: "set_folder_collapsed", path, collapsed: true });
    }
    if (decision.nextRecord) writeLegacyCollapsedGroups(decision.nextRecord);
  }, [snapshotGeneration, collapsedFolders, send]);

  // session-list-group-by: one-shot retirement of the localStorage urgency
  // toggle — sends once the grouping snapshot is known; clears the legacy key
  // only after the echoed snapshot confirms every folder (D8).
  const urgencyMigrationSentRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    runUrgencyMigration(
      groupByPrefs,
      (path, mode) => send({ type: "set_folder_group_by", path, mode }),
      urgencyMigrationSentRef.current,
    );
  }, [groupByPrefs, send]);

  // Clear subscriptions on reconnect so sessions get re-subscribed
  const prevStatusRef = useRef(status);
  // Bumped on every (re)connect: the server dropped this browser's file watchers,
  // so the editor pane re-declares its open files and re-verifies their
  // baselines. See change: gate-changed-on-disk-by-content (D1).
  const [connectionGeneration, setConnectionGeneration] = useState(0);
  useEffect(() => {
    if (status === "connected" && prevStatusRef.current !== "connected") {
      setConnectionGeneration((g) => g + 1);
      subscribedRef.current.clear();
      // sessionOrderMap is replaced atomically by the on-connect
      // `sessions_snapshot` message — no pre-reset needed.
      // See change: fix-stale-sessions-on-reconnect.
      setTerminals(new Map());
      // Re-scope the snapshot generation to this connection so the
      // `?focus=terminal` readiness gate waits for the reconnect snapshot
      // instead of acting on the stale generation. See change:
      // fix-terminals-action-opens-terminal.
      setSnapshotGeneration(0);
    }
    prevStatusRef.current = status;
  }, [status]);

  // Redirect to / if session ID in URL is not found after sessions have loaded.
  // An archived read-only deep link (`?archived=1`) is INTENTIONALLY absent from
  // the live `sessions` Map, so it must not be bounced. See change:
  // archive-sessions-lazy-load.
  // Replaced by `useSessionRouteResolution`: an id that never existed now shows
  // `SessionNotFound` in place; only a session that was HELD and vanished (archived
  // while viewed, or a server switch) still redirects home — once, after the lookup.
  useVanishedRedirect(sessionRoute.status, navigate);
  // A prefix / mis-cased id converges to the canonical URL (replace: no extra history entry).
  useCanonicalRouteUrl({
    status: sessionRoute.status,
    canonicalId: sessionRoute.canonicalId,
    routeId: routeSessionId,
    view: diffMatch ? "diff" : editorMatch ? "editor" : undefined,
    search: overlaySearch,
    navigate,
  });

  // Request global models once on connect, using any available session id as a
  // routing target (the bridge handler doesn't actually scope by it). Without
  // this the model selectors stay empty until something else (`session_start`,
  // etc.) triggers a `models_list`. Roles are requested by the roles plugin
  // itself when its settings surface mounts.
  // See change: fix-pi-flows-end-to-end (Group 5 — global models).
  const globalRefreshRequestedRef = useRef(false);
  useEffect(() => {
    if (status !== "connected" || globalRefreshRequestedRef.current) return;
    // Pick a session that's actually CONNECTED to a live pi process (the
    // bridge handler runs in pi; ended sessions have no live WS). Status
    // values: "active" | "idle" | "streaming" — anything but "ended".
    let liveSession: string | undefined;
    // Prefer a pi session: an ACP session refuses pi-only requests.
    // See change: add-acp-session-driver.
    for (const [id, s] of sessions) {
      if (s.status === "ended") continue;
      if (s.driver !== "acp") { liveSession = id; break; }
      liveSession ??= id;
    }
    if (!liveSession) return;
    globalRefreshRequestedRef.current = true;
    // Models are GLOBAL in pi-coding-agent. The bridge re-emits them on
    // session_start, but on a fresh dashboard load (no new pi sessions
    // starting) the client has no copy. Pull them via any live session id;
    // the handler in the bridge uses a local sessionId closure and doesn't
    // actually scope by it.
    send({ type: "request_models", sessionId: liveSession });
  }, [status, sessions, send]);

  // Re-arm the one-shot on reconnect.
  useEffect(() => {
    if (status !== "connected") globalRefreshRequestedRef.current = false;
  }, [status]);

  // Arm LOADING at selection, before paint: the lazy-subscribe effect below may
  // first await the IndexedDB replay-cache read, and without this the first
  // painted frame(s) show "No messages yet". Layout effects flush before paint
  // and before that passive effect; `doSubscribe()` re-arms idempotently
  // (startedAt kept). Runs after `useHistoryLoadState`'s reconnect-reset layout
  // effect in the same commit, so a reconnect re-arms rather than being wiped.
  // See change: show-session-history-load-state (design D3).
  // Arms `loadingHistory` ONLY: arming `replayInFlight` here would start the
  // in-flight pill's show-delay before the cache read, so a warm reload whose
  // cached content lands >300 ms later would flash the pill (replay-in-flight
  // F10). `doSubscribe()` arms it at the subscribe, as before; the card ring
  // still covers the gap (`loading = loadingHistory || replayInFlight`).
  useLayoutEffect(() => {
    if (!selectedId || status !== "connected") return;
    if (subscribedRef.current.has(selectedId)) return;
    if (hasChatContentFor(selectedId)) return;
    beginLoadingHistory(selectedId);
  }, [selectedId, status, hasChatContentFor, beginLoadingHistory]);

  // One derived phase per session, read by ChatView (selected entry) and
  // SessionList (whole map); neither re-derives. `status` alone drives
  // `waiting`, so it must be a dep. See change: show-session-history-load-state (D1).
  const historyPhaseMap = useMemo(
    () =>
      buildHistoryPhaseMap({
        loadingHistory,
        replayInFlight,
        historyLoadFailed,
        historyLoadStartedAt,
        selectedId,
        connected: status === "connected",
        hasContent: (id) => hasChatContent(sessionStates.get(id), sessions.get(id)?.pendingQueues?.steering),
      }),
    [loadingHistory, replayInFlight, historyLoadFailed, historyLoadStartedAt, sessionStates, sessions, selectedId, status],
  );
  const selectedHistoryPhase = selectedId ? historyPhaseMap.get(selectedId) : undefined;
  const handleRetryHistory = useCallback(() => {
    const sid = selectedSessionIdRef.current;
    if (sid) handleRefreshChat(sid);
  }, [handleRefreshChat]);

  // After overlay-url-routing: overlays are URL-driven, so a session switch
  // (which navigates to /session/:id) automatically clears any overlay route
  // matches. No imperative clear-on-switch needed. We keep `prevSelectedRef`
  // for the subscription side-effect below.
  const prevSelectedRef = useRef(selectedId);
  useEffect(() => {
    if (selectedId !== prevSelectedRef.current) {
      prevSelectedRef.current = selectedId;
    }
    // Lazy subscribe: load events for ended sessions when first selected.
    // Also re-subscribes the selected session after reconnect (status change
    // clears subscribedRef, and adding `status` here re-triggers the effect).
    if (selectedId && !subscribedRef.current.has(selectedId) && status === "connected") {
      subscribedRef.current.add(selectedId);
      const sid = selectedId;
      // Send subscribe with the resolved cursor, enter LOADING, and request
      // models if missing. Extracted so the cache-rehydrate path can call it
      // after the async IndexedDB read resolves.
      const doSubscribe = (lastSeq: number) => {
        send({ type: "subscribe", sessionId: sid, lastSeq });
        // Enter LOADING. Covers warm (in-memory replay / reconnect re-subscribe)
        // and cold (disk-load) paths uniformly, since the warm path never sends
        // an empty `isLast:false` start marker.
        // See change: show-chat-history-loading-indicator.
        beginLoadingHistory(sid);
        // The two flags always arm together; they diverge only on the clear
        // edge. See change: show-replay-in-flight-indicator.
        beginReplayInFlight(sid);
        // Request model list for this session if we don't have it yet (e.g. after page refresh)
        if (!modelsMap.has(sid)) {
          send({ type: "request_models", sessionId: sid });
        }
      };
      // Strategy A (reduce-session-replay-traffic): on the FIRST subscribe after
      // a page load (no live cursor yet, not previously rehydrated), try the
      // durable replay cache. A hit pre-seeds reduced state + the raw-event
      // buffer and subscribes with `lastSeq = persistedMaxSeq` so the server
      // delta-replays only the tail. Any miss/error degrades to `lastSeq: 0`.
      // Reconnect re-subscribes already hold a live cursor → skip the cache read.
      if (!maxSeqMapRef.current.has(sid) && !rehydratedRef.current.has(sid)) {
        rehydratedRef.current.add(sid);
        void rehydrateSession(sid, replayCache, serverKeyRef.current)
          .then((r) => {
            if (r) {
              setSessionStates((prev) => {
                const next = new Map(prev);
                // Don't clobber state that arrived live while the read was in flight.
                if (!next.has(sid)) next.set(sid, r.state);
                return next;
              });
              if (!maxSeqMapRef.current.has(sid)) maxSeqMapRef.current.set(sid, r.lastSeq);
              replayPersisterRef.current.seed(sid, r.events);
              doSubscribe(maxSeqMapRef.current.get(sid) ?? r.lastSeq);
            } else {
              doSubscribe(0);
            }
          })
          .catch(() => doSubscribe(0));
      } else {
        doSubscribe(maxSeqMapRef.current.get(sid) ?? 0);
      }
    }
  }, [selectedId, send, status]);

  // Cold-open subscription for plugin overlay routes is now the claim's
  // responsibility — each claim (e.g. SubagentDetailClaim)
  // subscribes on mount via `usePluginSend({ type: "subscribe", ... })`.
  // See change: add-flow-agent-popout.

  // `/view` now opens the editor pane (change: open-view-command-in-editor-pane);
  // the retired inline-row merge is gone — rendered chat = raw reducer messages.
  const selectedState = selectedId
    ? sessionStates.get(selectedId) ?? createInitialState()
    : createInitialState();

  // Per-session draft text + history recall for CommandInput.
  // `selectedDraft` / `selectedImages` / `selectedCommands` /
  // `selectedContextUsage` now live inside `renderSessionDetail`, derived from
  // its session-id argument. See change: add-route-backed-overlay-dialogs.
  // Per-session pending images. Returns the stable EMPTY_IMAGES ref
  // when the session has no entry, so unrelated re-renders don't
  // produce a fresh `[]` and re-render <CommandInput>.
  const selectedHistory = useMemo(
    () => extractUserPromptHistory(selectedState.messages),
    [selectedState.messages],
  );
  // Monotonic edit/write/bash count for the selected session — drives the
  // shared session-diff refetch (change: add-change-summary-table). Bash is
  // included so tool-created files (converter/image/script output detected via
  // git-status) surface after the command completes, not just Write/Edit.
  // See change: detect-tool-created-files.
  const diffChangeSignal = useMemo(
    () =>
      selectedState.messages.reduce(
        (n, m) =>
          n +
          (m.role === "toolResult" && /^(edit|write|bash)$/i.test(m.toolName ?? "") ? 1 : 0),
        0,
      ),
    [selectedState.messages],
  );

  // Debounced persistence for drafts. When the map changes, diff against the
  // previous snapshot and flush writes/deletes after a short idle window so we
  // don't hammer localStorage on every keystroke.
  useEffect(() => {
    const prev = prevDraftsRef.current;
    const timer = setTimeout(() => {
      // Writes: new or changed entries.
      for (const [sid, text] of drafts) {
        if (text === "") {
          // Empty string in the map = cleared draft, treat as delete.
          if (prev.get(sid) !== undefined) deleteDraft(sid);
          continue;
        }
        if (prev.get(sid) !== text) writeDraft(sid, text);
      }
      // Deletes: keys present before but gone now.
      for (const sid of prev.keys()) {
        if (!drafts.has(sid)) deleteDraft(sid);
      }
      prevDraftsRef.current = drafts;
    }, 300);
    return () => clearTimeout(timer);
  }, [drafts]);

  const setDraftForSelected = useCallback(
    (text: string) => {
      if (!selectedId) return;
      setDrafts((m) => {
        const existing = m.get(selectedId) ?? "";
        if (existing === text) return m;
        const next = new Map(m);
        next.set(selectedId, text);
        return next;
      });
    },
    [selectedId],
  );

  // Composer grammar/spell check is now fully owned by the grammar plugin
  // (composer-panel slot). See change: make-grammar-fully-plugin-contained.

  const clearDraftForSession = useCallback((sid: string) => {
    setDrafts((m) => {
      if (!m.has(sid)) return m;
      const next = new Map(m);
      next.delete(sid);
      return next;
    });
    // Also clear from localStorage eagerly so a reload before the debounce
    // window fires doesn't resurrect the cleared draft.
    deleteDraft(sid);
  }, []);

  // Per-session pending-image setter. Mutates pendingImagesMap for the
  // currently selected session. Deletes the entry when `next` is empty
  // so the map doesn't accumulate empty arrays.
  const setImagesForSelected = useCallback((next: ImageContent[]) => {
    if (!selectedId) return;
    setPendingImagesMap((m) => {
      const existing = m.get(selectedId);
      if (next.length === 0) {
        if (!m.has(selectedId)) return m;
        const out = new Map(m);
        out.delete(selectedId);
        return out;
      }
      if (existing === next) return m;
      const out = new Map(m);
      out.set(selectedId, next);
      return out;
    });
  }, [selectedId]);

  // Clear pending images for a specific session (used after a successful send).
  const clearImagesForSession = useCallback((sid: string) => {
    setPendingImagesMap((m) => {
      if (!m.has(sid)) return m;
      const next = new Map(m);
      next.delete(sid);
      return next;
    });
  }, []);

  // Safety timeout: clear stuck pendingPrompt after 30s and show error.
  // `pendingPrompt` is idle-scoped now (only ever set for a fresh-turn send),
  // so it can never co-exist with a mid-turn queue entry — no pause logic
  // needed. See change: optimistic-prompt-progress.
  // Arms only on `sending`: a `failed` bubble must never re-arm the timer and
  // be wiped 30s later. See change: fix-optimistic-prompt-stuck-sending.
  usePendingPromptTimeout(selectedState.pendingPrompt?.status === "sending", useCallback(() => {
    if (selectedId) {
      setSessionStates((prev) => {
        const next = new Map(prev);
        const current = next.get(selectedId);
        if (current) {
          // Keeps the bubble with the user's text, marked failed, instead of
          // silently dropping it. The `lastError` banner stays too.
          const settled = applyPromptTimeout(
            current,
            t("session.noResponse", undefined, "No response from session — the prompt may not have been received."),
          );
          if (settled !== current) next.set(selectedId, settled);
        }
        return next;
      });
    }
  }, [selectedId, setSessionStates]));


  // selectedFlows derivation removed — flows-plugin's SessionFlowActions
  // claim reads flows from the per-session-data store directly. See
  // change: pluginize-flows-via-registry.

  const selectedSession = selectedId ? sessions.get(selectedId) : undefined;
  // The editor pane's folder: live row, else the archived read-only row (the summary
  // seeds `cwd`, so a restored tab probes with the archived folder, never an empty one).
  const paneSession = viewedSession(selectedId, sessions, archivedReadOnlyId, archivedSummaryById);
  // ── Ended-session composer context (no live bridge to ask) ──────────────
  // Folder command list + model catalogue + the user's model/thinking pick for
  // an ENDED session. See change: redesign-directory-home-split (D9).
  const endedComposer = useEndedSessionComposer({
    selectedId,
    selectedSession,
    hasOwnCommands: !!selectedId && sessionCommands.has(selectedId),
    sessions,
  });
  const { getResumePick, setPickField: setResumePickField, clearPickField: clearResumePickField } = endedComposer;
  // Shared navigation to Settings → Providers — the model-selector empty-state
  // recovery link, consumed both directly (composer) and via ModelConfig (the
  // shell-bound `ui:model-selector` primitive). See change: open-empty-model-selector.
  const openProviderSettings = useCallback(() => navigate("/settings/providers"), [navigate]);
  const { model: currentModel, thinkingLevel: currentThinkingLevel } = currentModelState(selectedSession, selectedState);
  // Neutral model config for the selected session — sourced from
  // live session metadata (transcript fallback), `modelsMap`, and `favoriteModels`;
  // setters emit the existing browser messages. Consumed by the OpenSpec launch
  // dialogs AND by the shell-bound `ui:model-selector` primitive.
  // See changes: openspec-dialog-model-effort-selector,
  // upgrade-model-selector-primitives (design D2).
  const modelConfig = useMemo<ModelConfigValue>(
    () => ({
      model: currentModel,
      models: selectedId ? modelsMap.get(selectedId) : undefined,
      thinkingLevel: currentThinkingLevel,
      favorites: favoriteModels,
      setModel: (label) => {
        const slashIdx = label.indexOf("/");
        if (selectedId && slashIdx > 0) {
          clearResumePickField(selectedId, "model");
          send({ type: "set_model", sessionId: selectedId, provider: label.slice(0, slashIdx), modelId: label.slice(slashIdx + 1) });
        }
      },
      setThinkingLevel: (level) => {
        if (selectedId) {
          clearResumePickField(selectedId, "thinkingLevel");
          send({ type: "set_thinking_level", sessionId: selectedId, level });
        }
      },
      toggleFavorite: (label, makeFavorite) =>
        send({ type: makeFavorite ? "favorite_model" : "unfavorite_model", label }),
      refreshModels: () => {
        if (selectedId) send({ type: "request_models", sessionId: selectedId });
      },
      openProviderSettings,
      notify: (message) => showToast(message, "info"),
    }),
    [selectedId, currentModel, currentThinkingLevel, modelsMap, favoriteModels, send, showToast, openProviderSettings, clearResumePickField],
  );
  // Per-cwd OpenSpec workflow config — drives which action buttons render.
  // See change: redesign-session-card-and-composer (config-driven-workflow).
  const openspecConfig = useOpenSpecConfig(selectedSession?.cwd);
  const folderTitleCwd = folderEditorCwd
    ?? openspecPreviewCwd ?? archiveCwd ?? specsCwd
    ?? piResourcesCwd ?? folderSettingsCwd ?? null;
  useDocumentTitle(selectedSession, folderTitleCwd ?? undefined);
  const selectedCwd = selectedSession?.cwd;
  // Built via `makeToolContext` so the `fileLink` renderer is attached — a
  // hand-built literal here silently loses file-mention linkification with no
  // type error. See change: cleanup-import-cycles (D4b).
  // Depend on the SELECTED session's `pluginState` map, not the whole
  // `sessionStates` map: any other session's update minted a new context and
  // re-rendered every consumer, replacing the foreground transcript's markdown
  // DOM. `ToolContext.session` is narrowed to the `pluginState`-bearing subset so
  // the type matches what is actually kept fresh. See change:
  // fix-long-session-ux-degradation (D7), move-subagents-to-plugin (D8).
  const selectedPluginState = selectedId ? sessionStates.get(selectedId)?.pluginState : undefined;
  // `canvas` is the scalar ownership slice (key / sourceCallId / chipDeclarationId):
  // the memo moves only when one of them does, never on a phase/title/version change.
  // See change: improve-canvas-html-and-url-ux (D8).
  const canvasScalars = useCanvasToolScalars(selectedId ? canvasMap.get(selectedId) : undefined);
  const toolContext: ToolContext = useMemo(() => makeToolContext({
    cwd: selectedCwd,
    sessionId: selectedId,
    session: selectedPluginState ? { pluginState: selectedPluginState } : undefined,
    canvas: canvasScalars,
    send,
  }), [selectedCwd, selectedId, selectedPluginState, canvasScalars, send]);

  const contextUsageMap = useMemo(
    () => buildContextUsageMap(sessionStates, sessions),
    [sessionStates, sessions],
  );

  // Header context-usage value derived the same way the session card does:
  // shared two-tier map (live event-reducer value, else persisted fallback),
  // falling back to raw live state only if the map has no entry.
  // See change: align-content-header-context-usage.

  const sessionActions = useSessionActions({
    selectedId, send, navigate, setMobileOpen,
    sessions, setSessions, setSessionStates, sessionStatesRef, setSpawningCwds, setTerminals,
    clearSpawningCwd, spawnTimeoutsRef, pendingTerminalCwdRef, terminals,
    pendingSpawnsRef, getResumePick,
  });
  const {
    // Queue-mutation action senders removed entirely (pi exposes no mutation
    // primitives). QueuePanel is display-only; Stop is now the bare abort
    // (no yank-to-draft, which produced ghost duplicates). See change:
    // honest-mid-turn-queue-surface.
    handleAbort, handleForceKill, handleStopAfterTurn, handleCancelPending, handleRespondToUi, respondToSessionUi, handleSend,
    handleSelect, handleRenameSession, handleShutdownSession, handleKillProcess,
    handleSendPromptToSession, handleRetrySession, handleResumeSession, handleResumeSessionKeepPosition, handleSpawnSession,
    handleArchiveSession, handleUnarchiveSession, handleSetSessionTags, removeTagGlobally,
    handleCreateTerminal, handleKillTerminal, handleRenameTerminal, handleTerminalTitle,
    handleOpenInlineTerminal, handleCloseInlineTerminal,
    handleListFiles,
    // Bridge-owned follow-up buffer mutation senders. See change: rework-mid-turn-prompt-queue.
    removeFollowUpEntry, editFollowUpEntry, promoteFollowUpEntry, clearFollowUpEntries,
    removeSteeringEntry, clearSteeringEntries,
    markPromptUndelivered,
  } = sessionActions;
  // Chat states of every session, for a plugin pane showing a session that is not selected.
  // See change: agent-teams-docked-panel.
  const liveSessionStates = useMemo(() => ({ states: sessionStates, respondToUi: respondToSessionUi }), [sessionStates, respondToSessionUi]);

  // A prompt queued while the socket was not open is dropped if the reconnect
  // never lands inside the outbox window. Correct that to an honest,
  // connection-attributed failure rather than letting the 30 s session-blaming
  // wording stand. See change: stop-discarding-known-session-state (test-plan Q1).
  useEffect(() => {
    return onOutboxExpiry((msg, entryId) => {
      if (msg.type === "send_prompt") {
        markPromptUndelivered(msg.sessionId, entryId);
      } else if (isOutboxAction(msg)) {
        // One keyed toast however many actions were dropped.
        // See change: harden-protocol-reconnect.
        showToast(
          t("session.actionNotSentConnection", undefined, "Dashboard is offline. Your last action was not sent; try again when it is back."),
          "warning",
          { key: "outbox-action-dropped" },
        );
      }
    });
  }, [onOutboxExpiry, markPromptUndelivered, showToast, t]);

  // Stabilized ChatView callbacks: hoisted from inline arrows at the call site
  // so keystrokes into the command input (which re-render App) do not defeat
  // ChatView's React.memo. Deps include selectedId so a session switch still
  // rebinds. See change: reduce-chat-render-cpu-umbrella (Phase 4).
  const handleForkFromMessage = useCallback(
    (entryId: string) => {
      if (selectedId) handleResumeSession(selectedId, "fork", entryId);
    },
    [selectedId, handleResumeSession],
  );
  const handleCloseInlineTerminalForSelected = useCallback(
    (terminalId: string) => {
      if (selectedId) handleCloseInlineTerminal(selectedId, terminalId);
    },
    [selectedId, handleCloseInlineTerminal],
  );
  // Re-send the preserved text of a prompt the BROWSER refused to transmit
  // (connection-attributed failed arm). The marked exit, not a silent drop.
  // See change: stop-discarding-known-session-state.
  const handleRetryPendingPrompt = useCallback(() => {
    const pending = selectedState.pendingPrompt;
    if (!pending) return;
    handleSend(pending.text, pending.images as any, pending.delivery);
  }, [selectedState.pendingPrompt, handleSend]);
  // Ended session with no saved transcript: resume AND fork are both refused
  // server-side (`resume.session_file_unknown` — the `sessionFile` guard runs
  // before any mode branching), so the action that actually works is a fresh
  // session in the same folder. See change: stop-discarding-known-session-state.
  const handleForkPendingPrompt = useCallback(() => {
    const target = selectedId ? sessions.get(selectedId) : undefined;
    // Keyboard sibling spawn inherits the source session's agent, or for pi its
    // model + thinking level (no picker).
    // See changes: add-acp-session-driver (D16), add-spawn-model-choice (D7).
    if (target) handleSpawnSession(target.cwd, undefined, siblingSpawnOpts(target));
  }, [selectedId, sessions, handleSpawnSession]);
  const handleCollapseStreamingThinking = useCallback(() => {
    if (!selectedId) return;
    setSessionStates((prev) => {
      const cur = prev.get(selectedId);
      if (!cur || cur.streamingThinkingCollapsed) return prev;
      const next = new Map(prev);
      next.set(selectedId, { ...cur, streamingThinkingCollapsed: true });
      return next;
    });
  }, [selectedId, setSessionStates]);

  // Flow command interception is gone. /flows, /flows:new, /flows:edit,
  // /flows:delete are now handled by flows-plugin's command-route claims
  // (see manifest claims in packages/flows-plugin/package.json). The
  // shell's command-route slot consumer dispatches the matching plugin
  // contribution. See change: pluginize-flows-via-registry.

  // Extension UI System (Phase 1): currently-open module modal, and the
  // searchable picker shown via the Modules entry point.
  // See change: add-extension-ui-modal.
  const [extensionModuleOpen, setExtensionModuleOpen] = useState<{ sessionId: string; moduleId: string } | null>(null);
  const [extensionModulePickerOpen, setExtensionModulePickerOpen] = useState(false);
  // Session whose context-breakdown drawer is open (desktop). Open only while it equals the selected
  // session, so switching sessions closes it. See change: add-context-breakdown-view.
  const [breakdownDrawerFor, setBreakdownDrawerFor] = useState<string | null>(null);

  // Built-in slash commands the dashboard handles natively. If an extension
  // pushes a module whose `command` matches one of these, we drop the module
  // (the built-in wins) and warn the developer. (/flows commands are NOT
  // built-in; they're owned by flows-plugin via command-route claims.)
  const BUILTIN_SLASH_COMMANDS = useMemo(() => new Set([
    "/compact", "/reload", "/new", "/model", "/roles",
  ]), []);

  // Wrap handleSend to intercept extension UI module commands and clear
  // the per-session draft. Plugin command-route claims (e.g. /flows*)
  // are handled separately by the shell's command-route slot consumer.
  const wrappedHandleSend = useCallback((text: string, images?: ImageContent[], delivery?: "steer" | "followUp") => {
    const trimmed = text.trim();
    // Bare `!!` (no command) opens an inline interactive terminal card in the
    // chat stream. `!! <cmd>` / `! <cmd>` keep their one-shot bash semantics
    // (handled in the extension). Intercept here client-side so the trigger
    // matches the composer button's open path. See change: add-inline-terminal-card.
    if (trimmed === "!!" && selectedId && selectedCwd) {
      handleOpenInlineTerminal(selectedId, selectedCwd);
      clearDraftForSession(selectedId);
      clearImagesForSession(selectedId);
      return;
    }
    // Extension UI System (Phase 1): exact-match slash command opens the
    // matching module modal and suppresses the prompt send.
    // See change: add-extension-ui-modal.
    if (selectedId && trimmed.startsWith("/")) {
      const session = sessions.get(selectedId);
      const modules = session?.uiModules ?? [];
      const match = modules.find((m) => m.command === trimmed && !BUILTIN_SLASH_COMMANDS.has(m.command));
      if (match) {
        setExtensionModuleOpen({ sessionId: selectedId, moduleId: match.id });
        if (selectedId) {
          clearDraftForSession(selectedId);
          clearImagesForSession(selectedId);
        }
        return;
      }
      // Drop modules colliding with built-ins; warn once per id per session-tick.
      const colliding = modules.find((m) => m.command === trimmed && BUILTIN_SLASH_COMMANDS.has(m.command));
      if (colliding) {
        console.warn(`[extension-ui] Dropping module "${colliding.id}" — command ${colliding.command} collides with a built-in.`);
      }
    }
    handleSend(text, images, delivery);
    if (selectedId) {
      clearDraftForSession(selectedId);
      clearImagesForSession(selectedId);
    }
  }, [handleSend, selectedId, selectedCwd, handleOpenInlineTerminal, clearDraftForSession, clearImagesForSession, sessions, BUILTIN_SLASH_COMMANDS]);

  // wrappedHandleAbort removed. The yank-to-draft UX ("restoreQueuedMessages
  // ToEditor" parity) required pi to actually clear its queues on abort, which
  // it does not — pi.Agent.abort() only signals the AbortController, queues
  // persist. The yank therefore produced ghost duplicates (drafted-edited copy
  // + original drain). Stop now invokes bare handleAbort; queued messages stay
  // visible in QueuePanel / inline steering bubbles until pi drains them at
  // the next prompt. See change: honest-mid-turn-queue-surface.

  const openspecActions = useOpenSpecActions({
    send,
    openspecMap,
    navigate,
  });

  // Depth-aware back arrow: history.back() fast-path when the tracker proves a
  // shallower in-app predecessor, else navigate to the computed parent route.
  // Replaces goBackOrHome (change: fix-mobile-back-depth-aware).
  const goBack = useCallback(() => {
    goBackAction(
      navigate,
      window.location.pathname + window.location.search,
      NAV_TRACKER,
    );
  }, [navigate]);
  const {
    handleOpenSpecRefresh, handleBulkArchive, handleReadArtifact,
    handleAttachProposal, handleDetachProposal, handleReplaceProposal,
  } = openspecActions;

  // Viewport gate for badge clicks: non-mobile opens the local-state dialog
  // over the current view (URL unchanged); mobile keeps the full-page preview
  // route (`handleReadArtifact` → navigate). All 5 badge wiring sites call
  // this instead of `handleReadArtifact`. See change:
  // openspec-artifact-dialog-desktop.
  const openArtifact = useCallback(
    (cwd: string, changeName: string, artifactId: string) => {
      openArtifactForViewport(isMobile, { cwd, changeName, artifactId }, {
        navigateToPreview: (r) => handleReadArtifact(r.cwd, r.changeName, r.artifactId),
        openDialog: (r) => setArtifactDialog(r),
      });
    },
    [isMobile, handleReadArtifact],
  );

  // Crossing into mobile closes the dialog so a local-state modal is never
  // stranded over a route that subsequent badge clicks would navigate behind.
  useEffect(() => {
    if (isMobile) setArtifactDialog(null);
  }, [isMobile]);

  // Flow YAML viewer + agent source viewer moved into flows-plugin's
  // FlowYamlPreview (content-view route flow-yaml-preview) + the
  // FlowsUiStateContext setters. The shell no longer fetches yaml or
  // tracks per-agent source state. See change:
  // pluginize-flows-via-registry.

  // Compute set of session IDs that have active errors
  const errorSessionIds = useMemo(() => {
    const ids = new Set<string>();
    for (const [id, state] of sessionStates) {
      if (state.lastError) ids.add(id);
    }
    return ids;
  }, [sessionStates]);

  // Session IDs in an active provider-retry phase, plus the attempt number for
  // the card's activity label. Membership is `retryState` alone: the old
  // `!state.lastError` gate excluded the common case (a retry runs WHILE the
  // error card is up), which is why the card never showed a retry.
  // See change: unify-retry-visibility.
  const { retrySessionIds, retryAttemptMap } = useMemo(
    () => deriveRetryProjection(sessionStates),
    [sessionStates],
  );

  // Sessions whose last turn returned only reasoning, no answer (non-error
  // notice). Suppressed when a real error is also present.
  // See change: fix-gemini-subagent-silent-tool-schema-failure.
  const noticeSessionIds = useMemo(() => {
    const ids = new Set<string>();
    for (const [id, state] of sessionStates) {
      if (state.notice && !state.lastError) ids.add(id);
    }
    return ids;
  }, [sessionStates]);

  // Per-session map of unresolved `bash` toolCalls, consumed by the
  // SessionActivityBar inside each session card's PROCESS subcard.
  // See change: redesign-process-list-activity-bar.
  const inflightBashMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof selectInflightBashTools>>();
    for (const [id, state] of sessionStates) {
      const tools = selectInflightBashTools(state);
      if (tools.length > 0) map.set(id, tools);
    }
    return map;
  }, [sessionStates]);

  // Activity-bar stop button. Phase 1 maps every per-toolCall abort to the
  // session-level abort wire message (only abort path that exists today).
  // toolCallId is accepted for forward-compat; Phase 2 may add a per-toolCall
  // abort. See change: redesign-process-list-activity-bar (Q2 path b).
  const handleAbortTool = useCallback((sessionId: string, _toolCallId: string) => {
    send({ type: "abort", sessionId });
  }, [send]);

  // Union of all tags in use across sessions — feeds TagEditor autocomplete
  // (card + detail) and the sidebar tag filter group. Recomputes only when the
  // session list changes. See change: add-session-tags.
  const allTags = useMemo(() => allTagsInUse(Array.from(sessions.values())), [sessions]);

  // Connection-menu "Access" group: Remote access (opens Settings › Security & access › Remote access) + Install as app.
  // See change: declutter-sidebar-header; settings-hotfix (task 9.12: the dialog is retired).
  const accessItems = useMemo<AccessItem[]>(() => [
    {
      id: "remote-access",
      label: t("connection.remoteAccess", undefined, "Remote access"),
      sublabel: remoteAccess.label.replace(/^Remote access: /, ""),
      icon: mdiAccessPointNetwork,
      testId: "tunnel-btn",
      tone: remoteAccess.tone,
      opensDialog: true,
      onSelect: (trigger) => {
        openRemoteAccess(navigate, {}, trigger);
      },
    },
    ...(installPrompt.canInstall && !installPrompt.isInstalled
      ? [
          {
            id: "install-app",
            label: t("packages.installApp", undefined, "Install app"),
            icon: mdiDownload,
            testId: "install-btn",
            onSelect: () => {
              void installPrompt.prompt().catch(logRejection("App.installPrompt"));
            },
          },
        ]
      : []),
  ], [t, remoteAccess.label, remoteAccess.tone, navigate, installPrompt.canInstall, installPrompt.isInstalled, installPrompt.prompt]);

  // Memoized with stable inputs: a new element would re-render the whole sidebar.
  // See change: reduce-client-per-event-cost (D4).
  const connected = status === "connected";
  useHistoryOwner(connected, `${currentServerHost}:${currentServerPort}`);
  const forgetSudo = useCallback((sessionId: string) => send({ type: "sudo_credential_forget", sessionId }), [send]);
  const sidebarHeaderExtra = useMemo(() => (
    <div className="flex items-center gap-1">
      {launchSource !== null && launchSource !== "electron" && <PiUpdateBadge />}
      {launchSource === "electron" && (
        <Suspense fallback={null}>
          <RuntimeUpdateBadge />
        </Suspense>
      )}
      <ServerSelector
        remoteAccess={{ tone: remoteAccess.tone, state: remoteAccess.state, pending: remoteAccess.pending }}
        accessItems={accessItems}
        servers={discoveredServers}
        currentHost={currentServerHost}
        currentPort={currentServerPort}
        connected={connected}
        onSwitch={handleServerSwitch}
        inFlightSwitchKey={inFlightSwitchKey}
        onManageServers={() => navigate("/settings/remote")}
        onNotifyError={(msg) => showToast(msg, "error")}
      />
    </div>
  ), [launchSource, remoteAccess.tone, remoteAccess.state, remoteAccess.pending, accessItems, discoveredServers, currentServerHost, currentServerPort, connected, handleServerSwitch, inFlightSwitchKey, navigate, showToast]);

  const sessionList = (
    <SidebarSessionList
      sessions={archiveSessionList}
      selectedId={selectedId}
      onSelect={handleSelect}
      revealRequest={revealRequest}
      onRevealHandled={clearRevealRequest}
      onSeekToCard={seekToCard}
      contextUsageMap={contextUsageMap}
      openspecMap={openspecMap}
      openspecOfferInitialization={openspecOfferInitialization}
      openspecEnabled={openspecEnabled}
      folderGitMap={folderGitMap}
      openspecGroupsMap={openspecGroupsMap}
      sessionOrderMap={sessionOrderMap}
      endedTotalsMap={endedTotalsMap}
      pagedCount={pagedCount}
      lookupOnlyIds={lookupOnlyIds}
      pageReplyGen={pageReplyGen}
      pageExhausted={pageExhausted}
      connected={connected}
      onSessionsPage={(cwd, offset) => send({ type: "sessions_page", cwd, offset })}
      onReorderSessions={(cwd, sessionIds) => {
        setSessionOrderMap((prev) => {
          const next = new Map(prev);
          next.set(cwd, sessionIds);
          return next;
        });
        send({ type: "reorder_sessions", cwd, sessionIds });
      }}
      onSendPrompt={handleSendPromptToSession}
      onOpenSpecRefresh={handleOpenSpecRefresh}
      onBulkArchive={handleBulkArchive}
      onReadArtifact={openArtifact}
      onOpenDirectorySettings={handleOpenDirectorySettings}
      onOpenSpecs={(cwd) => navigate(buildOpenSpecSpecsUrl(cwd))}
      onOpenArchive={(cwd) => navigate(buildOpenSpecArchiveUrl(cwd))}
      onOpenBoard={(cwd) => navigate(buildOpenSpecBoardUrl(cwd))}
      onAttachProposal={handleAttachProposal}
      onDetachProposal={handleDetachProposal}
      onReplaceProposal={handleReplaceProposal}
      onRename={handleRenameSession}
      onShutdown={handleShutdownSession}
      onResume={handleResumeSession}
      onResumeKeepPosition={handleResumeSessionKeepPosition}
      onArchiveSession={handleArchiveSession}
      onUnarchiveSession={handleUnarchiveSession}
      archivedCountMap={archivedCountMap}
      archiveKeyPlatform={pathKeyPlatform}
      onSpawnSession={handleSpawnSession}
      spawningCwds={spawningCwds}
      addSpawningCwd={addSpawningCwd}
      clearSpawningCwd={clearSpawningCwd}
      spawnResult={spawnResult}
      onSpawnResultSeen={() => setSpawnResult(null)}
      pinnedDirectories={pinnedDirectories}
      onOpenPinDialog={() => setPinDialogOpen(true)}
      onPinDirectory={(dirPath) => {
        setPinnedDirectories((prev) => prev.includes(dirPath) ? prev : [...prev, dirPath]);
        send({ type: "pin_directory", path: dirPath });
      }}
      onUnpinDirectory={(dirPath) => {
        setPinnedDirectories((prev) => prev.filter((p) => p !== dirPath));
        send({ type: "unpin_directory", path: dirPath });
      }}
      onReorderPinnedDirs={(paths) => {
        setPinnedDirectories(paths);
        send({ type: "reorder_pinned_dirs", paths });
      }}
      onReorderWorkspaces={(ids) => send({ type: "reorder_workspaces", ids })}
      onReorderWorkspaceFolders={(id, paths) => send({ type: "reorder_workspace_folders", id, paths })}
      onMoveFolderToWorkspace={(path, toWorkspaceId, index) => send({ type: "move_folder_to_workspace", path, toWorkspaceId, index })}
      // persist-folder-collapse-server-side — server-owned state, no optimistic
      // mirror: dispatch `set_folder_collapsed` and let `collapsed_folders_updated`
      // arrive (matches the workspace-collapse convention below).
      collapsedGroups={collapsedFolders}
      onSetFolderCollapsed={(path, collapsed) => send({ type: "set_folder_collapsed", path, collapsed })}
      // add-focus-mode-and-card-block-toggles — accordion pinned-open set + config.
      expandedGroups={expandedFolders}
      onSetFolderExpanded={(path, expanded) => send({ type: "set_folder_expanded", path, expanded })}
      folderListMode={configFolderListMode}
      folderAttentionPeek={folderAttentionPeek}
      // session-list-group-by — server-owned, no optimistic mirror.
      groupByPrefs={groupByPrefs}
      onSetFolderGroupBy={(path, mode) => send({ type: "set_folder_group_by", path, mode })}
      onSetLaneCollapsed={(path, lane, collapsed) => send({ type: "set_lane_collapsed", path, lane, collapsed })}
      // folder-workspaces — optimistic UI is intentionally omitted: server
      // is the single source of truth and broadcasts `workspaces_updated`
      // for every mutation, so we just dispatch and let the broadcast
      // arrive (matches the pattern of other workspace-scoped state).
      workspaces={workspaces}
      onCreateWorkspace={(name) => send({ type: "create_workspace", name })}
      onRenameWorkspace={(id, name) => send({ type: "rename_workspace", id, name })}
      onDeleteWorkspace={(id) => send({ type: "delete_workspace", id })}
      onSetWorkspaceCollapsed={(id, collapsed) => send({ type: "set_workspace_collapsed", id, collapsed })}
      onAddFolderToWorkspace={(id, path) => send({ type: "add_folder_to_workspace", id, path })}
      onRemoveFolderFromWorkspace={(id, path) => send({ type: "remove_folder_from_workspace", id, path })}
      onKillTerminal={handleKillTerminal}
      onRenameTerminal={handleRenameTerminal}
      onCollapseSidebar={sidebar.toggleCollapse}
      commandsMap={sessionCommands}
      onKillProcess={handleKillProcess}
      onSetProcessDrawer={(sessionId, collapsed) => send({ type: "set_session_process_drawer", sessionId, collapsed })}
      onRemoveTagGlobally={removeTagGlobally}
      inflightBashMap={inflightBashMap}
      historyPhaseMap={historyPhaseMap}
      onAbortTool={handleAbortTool}
      gitWorktreeEnabled={gitWorktreeEnabled}
      errorSessionIds={errorSessionIds}
      noticeSessionIds={noticeSessionIds}
      retrySessionIds={retrySessionIds}
      retryAttemptMap={retryAttemptMap}
      spawnErrors={spawnErrors}
      onDismissSpawnError={(cwd) => setSpawnErrors((prev) => { const next = new Map(prev); next.delete(cwd); return next; })}
      resumeErrors={resumeErrors}
      onDismissResumeError={(id) => setResumeErrors((prev) => { const next = new Map(prev); next.delete(id); return next; })}
      headerExtra={sidebarHeaderExtra}
      onForgetSudo={forgetSudo}
    />
  );

  // The notification center outside the session list (collapsed rail, embed mode): no card to
  // reveal, so an entry opens its session directly. See change: centralize-notification-center (D6).
  const renderNotificationControl = (placement: "rail" | "embed") => (
    <QuestionStack
      placement={placement}
      sessions={archiveSessionList}
      retrySessionIds={retrySessionIds}
      connected={connected}
      onOpenSession={handleSelect}
      onForgetSudo={forgetSudo}
    />
  );

  // Full-page OpenSpec board overlay element. Shared across the three overlay
  // render sites (desktop + responsive layouts). See change: redesign-openspec-board.
  // Parameterised by cwd for the same reason as `renderDirectoryHome`.
  const renderOpenSpecBoardView = (openspecBoardCwd: string) => (
    <OpenSpecBoardView
      cwd={openspecBoardCwd}
      data={openspecMap.get(openspecBoardCwd) ?? { initialized: false, pending: false, changes: [], hasOpenspecDir: false }}
      sessions={Array.from(sessions.values())}
      openspecMap={openspecMap}
      groupsState={openspecGroupsMap.get(openspecBoardCwd)}
      onBack={goBack}
      onRefresh={() => handleOpenSpecRefresh(openspecBoardCwd)}
      onReadArtifact={(changeName, artifactId) => openArtifact(openspecBoardCwd, changeName, artifactId)}
      onNavigateToSession={handleSelect}
      onOpenSpecs={() => navigate(buildOpenSpecSpecsUrl(openspecBoardCwd))}
      onOpenArchive={() => navigate(buildOpenSpecArchiveUrl(openspecBoardCwd))}
      onSpawnSession={handleSpawnSession}
      onSpawnAttachedWorktree={(c, changeName) => setBoardWorktreeForChange({ cwd: c, changeName })}
      onResumeSession={handleResumeSession}
      onArchiveSession={handleArchiveSession}
      onSendPrompt={handleSendPromptToSession}
      onAttachProposal={handleAttachProposal}
      onDetachProposal={handleDetachProposal}
      onReplaceProposal={handleReplaceProposal}
      onBulkArchive={() => handleBulkArchive(openspecBoardCwd)}
      // Folder-level availability, NOT `gitBranch` (populated only for the
      // live poll work-set, so the board's button vanished when the last
      // main-cwd session ended). Pure + O(sessions) on an already-rendered
      // path; cannot be a `useMemo` here because the cwd is a render-fn arg.
      // See change: fix-openspec-board-worktree-button-gating.
      worktreeAvailability={resolveWorktreeAvailability({
        cwd: openspecBoardCwd,
        sessions: Array.from(sessions.values()),
        folderGitMap,
        gitWorktreeEnabled,
      })}
      selectedId={selectedId}
    />
  );

  const connectionBanner = (
    <>
      {status === "connecting" && (
        <div className="bg-yellow-600/20 text-yellow-400 text-xs px-3 py-1 text-center">
          {t("connection.connecting", undefined, "Connecting...")}
        </div>
      )}
      {status === "offline" && !networkDenied && (
        <div className="bg-red-600/20 text-red-400 text-xs px-3 py-1 text-center">
          {t("connection.offline", undefined, "Server offline")}
        </div>
      )}
    </>
  );

  // ── Route-backed overlay background (D1, option C) ────────────────────────
  // The launching location is frozen at navigation time so the overlay can
  // render it underneath itself. `captureBackground` ignores overlay routes, so
  // sitting at `/settings` never overwrites the capture — which is what keeps
  // an in-overlay navigation from moving the dismissal target mid-surface.
  const fullLocation = overlayLocation + (overlaySearch ? `?${overlaySearch}` : "");
  // Where the PREVIOUS render sat, so an overlay opened from another overlay can
  // be dismissed back into it (D5). This is not the background: settings is not
  // part of the shell content tree, so an underlay pinned to it would render
  // nothing. Two questions, two answers — see overlay-background.ts.
  const previousLocationRef = useRef(fullLocation);
  useEffect(() => {
    const from = previousLocationRef.current;
    previousLocationRef.current = fullLocation;
    if (from !== fullLocation) recordLauncher(from, fullLocation);
    // Plugin claim routes are overlay routes too, but `isOverlayRoute` only
    // knows the static list — the registry is dynamic. Skipping the capture
    // here stops a plugin overlay freezing ITSELF as its own underlay; a
    // "content" claim skips it too so it never becomes a dialog's underlay.
    // See change: add-plugin-app-host.
    if (shouldCaptureBackground(pluginOverlayPresentationRef.current)) captureBackground(fullLocation);
  }, [fullLocation]);
  const overlayBackground = resolveBackground(fullLocation);
  // A plugin claim renders as a DIALOG unless it opted out with
  // `presentation: "page"` (D2/D3a). Only the dialog case is lifted out of the
  // content region; a page claim keeps rendering in place.
  // See change: add-route-backed-overlay-dialogs (task 4.7 wiring).
  // `presentation: "content"` renders in the content area beside the sidebar
  // like the OpenSpec board, so it is NOT lifted either. See change:
  // add-plugin-app-host.
  const pluginOverlayAsDialog = pluginOverlayMatched && isPluginDialog(pluginOverlayPresentation);
  const pluginOverlayPresentationRef = useRef(pluginOverlayMatched ? pluginOverlayPresentation : null);
  pluginOverlayPresentationRef.current = pluginOverlayMatched ? pluginOverlayPresentation : null;
  // Memoised: it flows into the overlay's dismiss-guard context value, so a
  // fresh identity each render would re-render every consumer under the overlay.
  // See change: add-route-backed-overlay-dialogs (audit finding, task 8.7).
  const dismissOverlay = useCallback(() => {
    const target = resolveDismissTarget(fullLocation);
    // Leaving to a base route: drop the capture; landing re-captures it as the
    // next overlay's background. Returning INTO a launching overlay: keep it, so
    // the underlay stays put; the arrival pops the launcher stack.
    if (!isOverlayRoute(splitLocation(target).path)) clearBackground();
    // Pop/replace, never push: a pushed dismiss grows an overlay/launcher trail
    // that browser Back walks forever. See change: fix-overlay-dismiss-flip-loop.
    returnTo(navigate, target, NAV_TRACKER);
  }, [fullLocation, navigate]);

  // Live-selection aliases, captured BEFORE the shadowing block below.
  const liveSelectedId = selectedId;
  useEffect(() => {
    setBreakdownDrawerFor((open) => (open === selectedId ? open : null));
  }, [selectedId]);
  // A state reset drops the breakdown: close the drawer so the next frame does not reopen it.
  const hasSelectedBreakdown = !!selectedState.contextBreakdown;
  useEffect(() => {
    if (!hasSelectedBreakdown) setBreakdownDrawerFor(null);
  }, [hasSelectedBreakdown]);
  const closeBreakdownDrawer = useCallback(() => setBreakdownDrawerFor(null), []);
  const liveSelectedHistory = selectedHistory;
  // Composer dock accordion: ONE open lane for the live selection, reset to
  // collapsed on every selection change, never auto-expanded.
  // See change: add-composer-dock (task 2.2).
  const dockAccordion = useDockAccordion(liveSelectedId);
  // Side thread (`/btw`): shared by the dock lane and the main composer. Both are `undefined`
  // for a session without the `btw` capability. See change: add-btw-side-thread (task 5.4).
  const btwSurface = useBtwSurface({
    sessionId: liveSelectedId,
    capable: (liveSelectedId ? sessions.get(liveSelectedId)?.capabilities?.btw : undefined) === 1,
    state: liveSelectedId ? sessionStates.get(liveSelectedId)?.btw : undefined,
    toolContext,
    send,
    openLane: dockAccordion.openLane,
    setOpenLane: dockAccordion.setOpenLane,
  });

  // Session chat, parameterised by session id so a FROZEN underlay can render a
  // session that is not the live selection. The four `selected*` names below
  // deliberately SHADOW their live counterparts, which is what lets the ~360
  // lines of JSX stay byte-identical instead of being rewritten reference by
  // reference. No hooks are called inside, so conditional invocation is safe.
  // See change: add-route-backed-overlay-dialogs.
  const renderSessionDetail = (sessionIdArg: string, frozen = false) => {
    const selectedId = sessionIdArg;
    // Read-only archived open (archive-sessions-lazy-load): the session is
    // not in the live `sessions` Map by design — synthesize a header row from
    // the fetched summary. The synthesized session NEVER feeds the composer
    // (`readOnly` gates it off below).
    const readOnly = !frozen && selectedId === archivedReadOnlyId;
    // The URL says "read-only archived open" (`?archived=1`): the header drops every
    // mutating control even if the id became live meanwhile (D1).
    const archivedView = selectedId === archivedReadOnlyId;
    const selectedSession = viewedSession(selectedId, sessions, readOnly ? archivedReadOnlyId : undefined, archivedSummaryById);
    const headerSession = viewedSession(selectedId, sessions, archivedView ? archivedReadOnlyId : undefined, archivedSummaryById);
    const selectedCwd = selectedSession?.cwd;
    const selectedState = sessionStates.get(selectedId) ?? createInitialState();
    // Reconciled composer liveness: the server session status is authoritative when
    // known, the reducer status is the fallback. A NEW local — never write back onto
    // `selectedState`, which feeds ChatView (the transcript stays event-sourced).
    // See change: fix-composer-liveness-on-reload (D2/D3).
    const composerStatus = composerLiveness(selectedState.status, selectedSession?.status);
    const selectedDraft = drafts.get(selectedId) ?? "";
    const selectedImages = pendingImagesMap.get(selectedId) ?? (EMPTY_IMAGES as ImageContent[]);
    const ownCommands = sessionCommands.get(selectedId);
    const folderList =
      !ownCommands && !readOnly && sessionIdArg === liveSelectedId ? endedComposer.folderCommands : undefined;
    const selectedCommands: CommandInfo[] = ownCommands ?? folderList?.commands ?? EMPTY_COMMANDS;
    const selectedCommandsOrigin = folderList?.origin;
    // An ended session's chips show the user's pending pick, else the last known value.
    const endedView = !readOnly && sessionIdArg === liveSelectedId && endedComposer.isEnded;
    const endedPick = endedView ? endedComposer.pick : undefined;
    const selectedContextUsage = contextUsageMap.get(selectedId) ?? selectedState.contextUsage;
    // Reuse the memoised history for the LIVE session; only a frozen underlay
    // pays the extraction, and only for a session it is actually showing.
    const selectedHistory =
      sessionIdArg === liveSelectedId ? liveSelectedHistory : extractUserPromptHistory(selectedState.messages);
    return (
    <div className="flex-1 flex flex-col min-w-0 h-full">
      {connectionBanner}
      {embed && !frozen && (
        <div className="flex items-center justify-end gap-2 border-b border-[var(--border-primary)] px-2 py-1">
          {renderNotificationControl("embed")}
          <EmbedExit navigate={navigate} />
        </div>
      )}
      {archivedView && !headerSession ? (
        // Archived summary still loading / failed: a header-sized placeholder, never the
        // empty `SessionHeader` branch ("No session selected"). See D1b.
        <div
          className="px-4 py-2 border-b border-[var(--border-primary)] text-sm text-[var(--text-tertiary)]"
          data-testid="archived-header-placeholder"
        >
          {archivedSummaryFailed.has(selectedId)
            ? t("session.archivedUnavailable", undefined, "Archived session unavailable")
            : t("session.archivedLoading", undefined, "Loading archived session…")}
        </div>
      ) : (
      <SessionHeader
        session={headerSession}
        state={selectedState}
        onRename={archivedView ? undefined : handleRenameSession}
        allTags={allTags}
        onSetTags={selectedId && !archivedView ? (tags) => handleSetSessionTags(selectedId, tags) : undefined}
        onSeekToCard={selectedId && !archivedView ? () => seekToCard(selectedId) : undefined}
        showBack
        onBack={goBack}
        onResume={!readOnly && !archivedView && selectedId ? (mode) => handleResumeSession(selectedId, mode) : undefined}
        contextUsage={selectedContextUsage}
        showContextRing={selectedSession?.displayPrefsOverride?.contextUsageBar ?? displayPrefs?.contextUsageBar ?? true}
        onOpenContextBreakdown={!isMobile && !frozen && selectedId ? () => setBreakdownDrawerFor(selectedId) : undefined}
        renderViewMenu={selectedSession && !readOnly && selectedCwd && selectedId ? ({ iconOnly }) => (
          <Suspense fallback={null}>
            <ChatViewMenu
              sessionId={selectedId}
              iconOnly={iconOnly}
              currentOverride={selectedSession?.displayPrefsOverride ?? undefined}
              send={(msg) => send({ type: "setSessionDisplayPrefs", sessionId: selectedId, override: msg.override })}
            />
          </Suspense>
        ) : undefined}
        mobileActions={isMobile && archivedView ? { onRefresh: () => handleRefreshChat(selectedId) } : isMobile ? {
          openspecChanges: selectedCwd ? openspecMap.get(selectedCwd)?.changes : undefined,
          onArchive: () => handleArchiveSession(selectedId),
          onResume: (mode) => handleResumeSession(selectedId, mode),
          onShutdown: () => handleShutdownSession(selectedId),
          onAttachProposal: (changeName) => handleAttachProposal(selectedId, changeName),
          onDetachProposal: () => handleDetachProposal(selectedId),
          onSendPrompt: (text) => wrappedHandleSend(text),
          onReadArtifact: (changeName, artifactId) => openArtifact(selectedCwd!, changeName, artifactId),
          onRefresh: () => handleRefreshChat(selectedId),
        } : undefined}
        commands={selectedCommands}
        onSendPrompt={wrappedHandleSend}
        hasFileChanges={selectedState.hasFileChanges}
        onOpenDiffView={() => navigate(buildSessionDiffUrl(selectedId))}
        onOpenExtensionModulePicker={() => setExtensionModulePickerOpen(true)}
        onRefresh={() => handleRefreshChat(selectedId)}
      />
      )}
      {!isMobile && (() => {
        // Effective pref = override ?? global ?? true (default visible while
        // prefs load). "Token stats bar" gates the butterfly chart + stats;
        // "Context usage bar" independently gates the header context ring.
        // See changes: configurable-chat-display, reorganize-session-header.
        const statsOverride = selectedSession?.displayPrefsOverride?.tokenStatsBar;
        const showStats = statsOverride ?? displayPrefs?.tokenStatsBar ?? true;
        if (!showStats) return null;
        return (
          <TokenStatsBar
            turnStats={selectedState.turnStats}
            tokensIn={selectedState.tokensIn}
            tokensOut={selectedState.tokensOut}
            cacheRead={selectedState.cacheRead}
            cacheWrite={selectedState.cacheWrite}
            cost={selectedState.cost}
            onTurnClick={(turnIndex) => chatViewRef.current?.scrollToTurn(turnIndex)}
            showStats={showStats}
          />
        );
      })()}
      {/* This chain reads LIVE route matches and is still load-bearing: on
          desktop `/session/:id/diff` and the `/folder/:cwd/pi-resources`
          redirect reach their surface through here, because `ShellContent`
          skips those branches once a session is selected.

          A FROZEN underlay must not evaluate it. The live matches answer for
          the OVERLAY's URL, so the underlay behind a preview would render that
          preview again instead of the session it was pinned to.
          See change: add-route-backed-overlay-dialogs (CodeRabbit, PR #536). */}
      {!frozen && openspecBoardMatch && openspecBoardCwd ? (
        renderOpenSpecBoardView(openspecBoardCwd)
      ) : !frozen && archiveMatch && archiveCwd ? (
        <ArchiveBrowserView cwd={archiveCwd} onBack={goBack} sessions={archiveSessionList} deepLink={archiveRoute?.entry ? { entry: archiveRoute.entry, artifact: archiveRoute.artifact } : undefined} />
      ) : !frozen && specsMatch && specsCwd ? (
        <SpecsBrowserView cwd={specsCwd} onBack={goBack} />
      ) : !frozen && piResourceFileMatch && piResourceFilePath ? (
        <PiResourceFileRoute
          filePath={piResourceFilePath}
          title={piResourceFileTitle}
          onBack={goBack}
        />
      ) : !frozen && piResourcesMatch && piResourcesCwd ? (
        <Redirect to={buildFolderSettingsUrl(piResourcesCwd, "add-ons")} replace />
      ) : !frozen && folderSettingsMatch && folderSettingsCwd && folderSettingsPageRaw === "packages" ? (
        <Redirect to={buildFolderSettingsUrl(folderSettingsCwd, "add-ons")} replace />
      ) : !frozen && folderSettingsMatch && folderSettingsCwd ? (
        <DirectorySettings
          cwd={folderSettingsCwd}
          page={folderSettingsPage}
          sub={folderSettingsSub}
          groupByPrefs={groupByPrefs}
          onSetFolderGroupBy={(path, mode) => send({ type: "set_folder_group_by", path, mode })}
          folderActions={folderActionsFor(folderSettingsCwd)}
          onBack={goBack}
        />
      ) : !frozen && openspecPreviewMatch && openspecPreviewCwd && openspecPreviewParams ? (
        <OpenSpecPreview
          cwd={openspecPreviewCwd}
          changeName={decodeURIComponent(openspecPreviewParams.changeName)}
          initialArtifact={decodeURIComponent(openspecPreviewParams.artifactId)}
          openspecMap={openspecMap}
          onBack={goBack}
        />
      ) : !frozen && fileViewMatch && fileViewCwd && fileViewPath ? (
        <PreviewOverlayView
          target={{ kind: "file", cwd: fileViewCwd, path: fileViewPath }}
          onBack={goBack}
        />
      ) : !frozen && urlViewMatch && urlViewUrl ? (
        <PreviewOverlayView
          target={{ kind: "url", url: urlViewUrl }}
          onBack={goBack}
        />
      ) : !frozen && diffMatch && diffSessionId ? (
        <Suspense fallback={<div className="flex h-full items-center justify-center text-sm text-[var(--text-tertiary)]">{i18nT("status.loadingDiff", undefined, "Loading diff…")}</div>}>
          <FileDiffView sessionId={diffSessionId} onBack={goBack} />
        </Suspense>
      ) : (
        <div className="flex flex-1 min-h-0 min-w-0">
        <div className="flex flex-1 flex-col min-h-0 min-w-0">
        <SessionSplitView
          chat={
            <>
          {/* Plugin slot: content-header-sticky — contributions from
              flows-plugin (FlowDashboardClaim) and future plugins. The
              shell renders zero flow-specific content. See change:
              pluginize-flows-via-registry. */}
          {selectedSession && (
            // Shrinkable row (D6): its own `overflow-y-auto` makes the flex
            // automatic minimum 0, so it takes a share of a pane deficit and
            // scrolls internally instead of clipping the card grid. Weight +
            // bound come from the row table; no pixel floor (an empty slot
            // renders 0px). See change: consolidate-flow-agent-cards.
            <div
              className="sticky top-0 z-10 overflow-y-auto"
              style={{ flexShrink: CHAT_HEADER_WEIGHT, minHeight: CHAT_HEADER_BOUND }}
            >
              <ContentHeaderStickySlot session={selectedSession} />
            </div>
          )}
          <ErrorBoundary fallback={
            <div className="flex-1 flex items-center justify-center p-8">
              <div className="text-center space-y-2">
                <div className="text-red-400 text-sm">{t("shell.chatError", undefined, "Chat view encountered an error")}</div>
                <button onClick={() => window.location.reload()} className="text-xs text-blue-400 hover:underline">{t("shell.reloadPage", undefined, "Reload page")}</button>
              </div>
            </div>
          }>
            {/* A refused inline terminal (PTY cap) reports in the chat slot.
                See change: harden-server-capability-bounds. */}
            {selectedSession && <TerminalLimitNotice cwd={selectedSession.cwd} inline />}
            <SessionAssetsProvider assets={selectedSession?.assets}>
            <ChatView ref={chatViewRef} sessionId={selectedId} state={selectedState} sessionEnded={selectedSession?.status === "ended"} toolContext={toolContext} transcriptLinks promptRail onRespondToUi={handleRespondToUi} onPromptResync={requestPromptResync} onAbort={handleAbort} onForceKill={handleForceKill} onForkFromMessage={selectedId ? handleForkFromMessage : undefined} onRetryPendingPrompt={selectedId ? handleRetryPendingPrompt : undefined} onForkPendingPrompt={selectedId ? handleForkPendingPrompt : undefined} onCloseInlineTerminal={selectedId ? handleCloseInlineTerminalForSelected : undefined} pendingSteering={selectedSession?.pendingQueues?.steering ?? EMPTY_STEERING} onCancelSteer={selectedId ? removeSteeringEntry : undefined} onClearSteers={selectedId ? clearSteeringEntries : undefined} loadingHistory={selectedId ? loadingHistory.get(selectedId) ?? false : false} retainedTranscript={selectedSession?.retainedTranscript} replayInFlight={selectedId ? replayInFlight.get(selectedId) ?? false : false} historyGap={selectedId ? historyGaps.get(selectedId) : undefined} onLoadEarlier={selectedId ? handleLoadEarlier : undefined} historySpliceRev={historySpliceRev} onCollapseStreamingThinking={selectedId ? handleCollapseStreamingThinking : undefined} historyPhase={selectedHistoryPhase?.phase ?? "idle"} historyStartedAt={selectedHistoryPhase?.startedAt} onRetryHistory={selectedId ? handleRetryHistory : undefined} />
            </SessionAssetsProvider>
          </ErrorBoundary>
          {/* Single-card error-lifecycle surface. Sticky above the command
              input: ONE card showing the error string plus a live retry
              sub-line (bare attempt + countdown from pi's own retry settings).
              Observe-only: pi owns the retry loop; the banner has NO Stop
              retrying control (the always-present session Stop is the sole
              abort entry point). The trailing control's icon states its action:
              a chevron that COLLAPSES while retrying (component-local — it never
              clears `retryState`, so the session Stop stays mounted), and a real
              ✕ once retrying stops. Settled provider errors offer one-shot
              Retry via a hidden non-user turn on the active bridge; success,
              abort, or removal hides the surface.
              See change: error-banner-observe-only, fix-retry-error-lifecycle. */}
          {selectedId && sessions.get(selectedId)?.driver === "acp" && (
            <AcpEndedCallout session={sessions.get(selectedId)!} onNewSession={handleForkPendingPrompt} />
          )}
          <SessionBanner
            state={deriveBannerState(selectedState)}
            retryRevision={selectedState.lastError?.timestamp}
            // Retry is pi-only (ACP sessions: no pi to re-run a turn). See change: add-acp-session-driver (D12).
            onRetry={selectedId && sessions.get(selectedId)?.driver !== "acp" ? () => handleRetrySession(selectedId) : undefined}
            onDismiss={selectedId ? () => {
              setSessionStates((prev) => {
                const next = new Map(prev);
                const current = next.get(selectedId!);
                // Clear-only — never aborts, and NEVER writes `retryState`.
                // While a retry is pending the banner collapses locally instead
                // of calling this, so we only ever reach here on a settled
                // error. Clearing `retryState` here would unmount the session
                // Stop that `CommandInput` derives from it, leaving a live loop
                // with no handle.
                // See change: raw-error-render-and-retry-authority (D1).
                if (current?.lastError) {
                  next.set(selectedId!, { ...current, lastError: undefined });
                }
                return next;
              });
            } : undefined}
          />
          {/* Canvas chip slot: content height (0 px while empty), inset `mx-5` like
              the dock, directly above it. CanvasDriver portals the chip tray in, so
              chips sit inside the chat column and the transcript shrinks to make
              room (never covered). Not aria-hidden: it holds interactive chips. Live
              stack only — a frozen underlay never provides it (→ fixed fallback).
              See change: fix-chat-transcript-layout (D5); was fix-canvas-chip-tray-overlay. */}
          {!frozen && !readOnly && (
            <div
              data-testid="composer-stack-anchor"
              className="shrink-0 mx-5"
              ref={setComposerAnchor}
            />
          )}
          {/* Composer dock: the session's live context (Processes, Changes, OpenSpec,
              Queue, Context lanes + the YOLO footer) directly above the composer card,
              replacing the context strip, StatusBar, QueuePanel and YoloComposerStrip.
              `composer-stack-anchor` (the canvas chip slot) sits directly above it, so
              chips sit on the dock's top edge, or the card's when no dock renders. The follow-up
              queue is DISPLAY-ONLY plus bridge-owned mutation senders (Edit/Remove/Promote/
              Clear all); `pendingQueues.followUp` is normalised inside the lanes hook.
              See change: add-composer-dock (task 8.1). */}
          {!readOnly && (
            <>
          <ComposerDockHost
            session={selectedSession}
            state={selectedState}
            cwd={selectedCwd}
            working={isComposerWorking(composerStatus, retrySessionIds.has(selectedId))}
            live={!frozen}
            openLane={frozen ? null : dockAccordion.openLane}
            onOpenLaneChange={frozen ? NOOP_OPEN_LANE : dockAccordion.setOpenLane}
            columnEl={frozen ? null : composerAnchor?.parentElement ?? null}
            onKillProcess={(pgid) => handleKillProcess(selectedId, pgid)}
            onShowTool={(toolCallId) => chatViewRef.current?.scrollToTool(toolCallId)}
            onNavigateToSession={handleSelect}
            allSessions={Array.from(sessions.values())}
            onShutdownSession={handleShutdownSession}
            onReview={() => navigate(buildSessionDiffUrl(selectedId))}
            changes={selectedCwd ? openspecMap.get(selectedCwd)?.changes : undefined}
            openspecHasDir={selectedCwd ? openspecMap.get(selectedCwd)?.hasOpenspecDir : undefined}
            openspecPending={selectedCwd ? openspecMap.get(selectedCwd)?.pending : undefined}
            openspecReadiness={selectedCwd ? openspecMap.get(selectedCwd)?.readiness : undefined}
            openspecConfig={openspecConfig}
            groups={selectedCwd ? openspecGroupsMap.get(selectedCwd)?.groups : undefined}
            assignments={selectedCwd ? openspecGroupsMap.get(selectedCwd)?.assignments : undefined}
            onSendPrompt={(text, images) => wrappedHandleSend(text, images)}
            onAttach={(changeName) => handleAttachProposal(selectedId, changeName)}
            onDetach={() => handleDetachProposal(selectedId)}
            onReadArtifact={selectedCwd ? (changeName, artifactId) => openArtifact(selectedCwd, changeName, artifactId) : undefined}
            onRefresh={selectedCwd ? () => handleOpenSpecRefresh(selectedCwd) : undefined}
            onEditFollowUp={editFollowUpEntry}
            onRemoveFollowUp={removeFollowUpEntry}
            onPromoteFollowUp={promoteFollowUpEntry}
            onClearFollowUps={() => clearFollowUpEntries("all")}
            btw={frozen ? undefined : btwSurface.lane}
            canvasChip={frozen ? null : canvasMap.get(selectedId)?.chip}
          />
          <CommandInput
            commands={selectedCommands}
            onSend={wrappedHandleSend}
            onListFiles={handleListFiles}
            fileResults={fileResults}
            disabled={false}
            sessionStatus={composerStatus}
            currentTool={selectedState.currentTool}
            streamingText={selectedState.streamingText || undefined}
            retrying={selectedState.retryState !== undefined}
            onAbort={handleAbort}
            onForceKill={handleForceKill}
            onStopAfterTurn={handleStopAfterTurn}
            pendingPrompt={selectedState.pendingPrompt?.status}
            onCancelPending={handleCancelPending}
            sessionId={selectedId}
            draft={selectedDraft}
            onDraftChange={setDraftForSelected}
            history={selectedHistory}
            images={selectedImages}
            onImagesChange={setImagesForSelected}
            currentCwd={selectedSession?.cwd}
            onViewLocal={(target) => {
              if (!selectedId) return;
              // `/view` now opens its target in the editor pane via the deep-link
              // route (SplitRouteSync bridges `?file=`/`?url=` into the split),
              // replacing the retired inline PreviewCard surface. See change:
              // open-view-command-in-editor-pane (D1/D2).
              navigate(viewTargetToEditorPath(selectedId, target));
            }}
            onOpenInlineTerminal={selectedId && selectedCwd ? () => handleOpenInlineTerminal(selectedId, selectedCwd) : undefined}
            sessionMessages={selectedState.messages}
            commandsOrigin={selectedCommandsOrigin}
            unsetLabel={endedView ? t("directoryHome.piDefault", undefined, "pi default") : undefined}
            model={endedPick?.model ?? currentModel}
            models={endedView ? endedComposer.models : modelsMap.get(selectedId)}
            favorites={favoriteModels}
            onToggleFavorite={(label, makeFavorite) =>
              send({ type: makeFavorite ? "favorite_model" : "unfavorite_model", label })
            }
            thinkingLevel={endedPick?.thinkingLevel ?? currentThinkingLevel}
            onSelectModel={(modelStr) => {
              // Ended session: no bridge to `set_model` — remember the pick; it
              // rides the resuming prompt. See change: redesign-directory-home-split.
              if (endedView) {
                setResumePickField(selectedId, "model", modelStr);
                return;
              }
              const slashIdx = modelStr.indexOf("/");
              if (slashIdx > 0) {
                const provider = modelStr.slice(0, slashIdx);
                const modelId = modelStr.slice(slashIdx + 1);
                clearResumePickField(selectedId, "model");
                send({ type: "set_model", sessionId: selectedId, provider, modelId });
              }
            }}
            onSelectThinkingLevel={(level) => {
              if (endedView) {
                setResumePickField(selectedId, "thinkingLevel", level);
                return;
              }
              clearResumePickField(selectedId, "thinkingLevel");
              send({ type: "set_thinking_level", sessionId: selectedId, level });
            }}
            onRefreshModels={() => selectedId && send({ type: "request_models", sessionId: selectedId })}
            onOpenProviderSettings={openProviderSettings}
            modelRefreshErrors={modelRefreshErrorsMap.get(selectedId)}
            contextUsage={selectedContextUsage}
            btw={frozen ? undefined : btwSurface.composer}
          />
            </>
          )}
          {/* Plugin slot: content-inline-footer — contributions from flows-plugin (per-session inline footer) and other plugins.
              Host-owned `shrink-0` wrapper so EVERY contribution in this slot is
              protected from the chat pane's bottom clip, without each plugin having
              to know it renders into a flex column. See change: fix-quota-widget-clipping. */}
          {selectedSession && (
            <div className="shrink-0">
              <ContentInlineFooterSlot session={selectedSession} />
            </div>
          )}
          {/* Extension UI System (Phase 1): module picker + generic modal. */}
          {/* See change: add-extension-ui-modal. */}
          {extensionModulePickerOpen && selectedId && (() => {
            const session = sessions.get(selectedId);
            const modules = session?.uiModules ?? [];
            const options: SelectOption[] = modules.map((m) => ({
              value: m.id,
              label: m.title,
              description: m.description ?? m.command,
              badge: m.category,
            }));
            return (
              <SearchableSelectDialog
                title={t("extension.modules", undefined, "Extension Modules")}
                options={options}
                placeholder={t("extension.searchModules", undefined, "Search modules...")}
                emptyMessage={t("extension.noModules", undefined, "No modules available")}
                onSelect={(moduleId) => {
                  setExtensionModuleOpen({ sessionId: selectedId, moduleId });
                  setExtensionModulePickerOpen(false);
                }}
                onCancel={() => setExtensionModulePickerOpen(false)}
              />
            );
          })()}
          {extensionModuleOpen && (() => {
            const session = sessions.get(extensionModuleOpen.sessionId);
            const module = session?.uiModules?.find((m) => m.id === extensionModuleOpen.moduleId);
            if (!module) return null;
            const dataEvent = module.view.dataEvent;
            const rows = dataEvent ? (session?.uiDataMap?.[dataEvent] ?? []) : [];
            return (
              <GenericExtensionDialog
                module={module}
                rows={rows}
                onDispatch={({ action, event, params }) => {
                  send({
                    type: "ui_management",
                    sessionId: extensionModuleOpen.sessionId,
                    action,
                    event,
                    params,
                  });
                }}
                onClose={() => setExtensionModuleOpen(null)}
              />
            );
          })()}
            </>
          }
        />
        </div>
        {!isMobile && !frozen && breakdownDrawerFor === selectedId && selectedState.contextBreakdown && selectedContextUsage && (
          <Suspense fallback={null}>
            <ContextBreakdownDrawer
              breakdown={selectedState.contextBreakdown}
              usage={selectedContextUsage}
              onClose={closeBreakdownDrawer}
            />
          </Suspense>
        )}
        </div>
      )}
    </div>
    );
  };


  // Get terminals for a specific folder cwd
  const getTerminalsForCwd = useCallback((cwd: string) => {
    return Array.from(terminals.values()).filter((t) => t.cwd === cwd);
  }, [terminals]);

  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const handleEditorClose = useCallback(() => navigateRef.current("/"), []);

  // (D3) Consume `?focus=terminal` once honoured: strip it with a REPLACE
  // navigation so no history entry is added and an overlay-remount cannot
  // re-fire the one-shot. See change: fix-terminals-action-opens-terminal.
  const handleFolderFocusConsumed = useCallback(() => {
    if (!folderEditorCwd) return;
    navigateRef.current(buildFolderEditorUrl(folderEditorCwd), { replace: true });
  }, [folderEditorCwd]);

  // Folder view content (folder-scoped editor pane — hosts terminal tabs).
  const folderViewContent = useMemo(() => {
    if (folderEditorCwd) {
      return (
        <FolderEditorView
          cwd={folderEditorCwd}
          onClose={handleEditorClose}
          terminals={getTerminalsForCwd(folderEditorCwd)}
          onCreateTerminal={handleCreateTerminal}
          onKillTerminal={handleKillTerminal}
          onRenameTerminal={handleRenameTerminal}
          onTerminalTitle={handleTerminalTitle}
          focusTerminal={focusTerminalRequest}
          terminalsReady={terminalsReady}
          onFocusConsumed={handleFolderFocusConsumed}
        />
      );
    }
    return null;
  }, [folderEditorCwd, focusTerminalRequest, terminalsReady, handleFolderFocusConsumed, getTerminalsForCwd, handleCreateTerminal, handleKillTerminal, handleRenameTerminal, handleTerminalTitle, handleEditorClose]);

  const allSessionsList = useMemo(() => Array.from(sessions.values()), [sessions]);

  // The setup flow (start page, Settings "Get started") reads pinned / workspace folders and the Add
  // folder write path from here. See change: redesign-settings-ux-and-onboarding (task 17.2).
  useEffect(() => {
    const workspaceFolders = workspaces.flatMap((w) => w.folders);
    publishSetupEnv({
      pinned: pinnedDirectories,
      workspaceFolderCount: workspaceFolders.length,
      firstFolder: pinnedDirectories[0] ?? workspaceFolders[0],
      pinFolder: (dirPath, piTrust) => {
        setPinnedDirectories((prev) => (prev.includes(dirPath) ? prev : [...prev, dirPath]));
        send({ type: "pin_directory", path: dirPath, piTrust });
      },
      startSession: (cwd) => handleSpawnSession(cwd),
    });
  }, [pinnedDirectories, workspaces, send, handleSpawnSession]);

  // Bare `/folder/:encodedCwd` directory home page (design D2).
  // Rendered in BOTH the desktop and mobile chains. No eligibility guard: any
  // groupable cwd renders. See change: add-directory-home-page,
  // redesign-folder-workspace-add-flow.
  // Dashboard-scope `+ Add Folder` — multi-select, no workspace destination
  // preselected. Commit pins every path (pin IS visibility) and, when a
  // destination is chosen, adds each to it.
  // See change: redesign-folder-workspace-add-flow.
  const addFoldersDialog = pinDialogOpen ? (
    <DialogPortal>
      <AddFoldersDialog
        workspaces={workspaces}
        sessionCwds={allSessionsList.map((s) => s.cwd)}
        pinnedPaths={pinnedDirectories}
        onPin={(dirPath, piTrust) => {
          setPinnedDirectories((prev) => (prev.includes(dirPath) ? prev : [...prev, dirPath]));
          send({ type: "pin_directory", path: dirPath, piTrust });
          showToast(`Added ${dirPath.replace(/\/+$/, "").split("/").pop() || dirPath}. ${piTrust ? "pi is trusted there." : "pi is not trusted there."}`, "success");
        }}
        onAddFolderToWorkspace={(id, path, piTrust) => send({ type: "add_folder_to_workspace", id, path, piTrust })}
        onCreateWorkspace={(name) => send({ type: "create_workspace", name })}
        onCancel={() => setPinDialogOpen(false)}
        onOpenServers={() => { setPinDialogOpen(false); navigate("/settings/remote"); }}
      />
    </DialogPortal>
  ) : null;

  // Parameterised by cwd so a FROZEN underlay can render the folder the user
  // launched from. Previously this closed over the LIVE `folderHomeCwd`, so
  // opening Settings from /folder/<cwd> put the onboarding LandingPage behind
  // the scrim instead of the folder — the opposite of what option C promises.
  // See change: add-route-backed-overlay-dialogs (audit finding, task 8.7).
  const renderDirectoryHome = (cwd: string) => {
    const home = (
      <Suspense fallback={<div className="flex-1" />}>
      <FolderHomeContainer
        cwd={cwd}
        defaultModel={spawnDefaults.defaultModel}
        defaultThinkingLevel={spawnDefaults.defaultThinkingLevel}
        favorites={favoriteModels}
        onToggleFavorite={(label, makeFavorite) =>
          send({ type: makeFavorite ? "favorite_model" : "unfavorite_model", label })
        }
        onOpenProviderSettings={openProviderSettings}
        folderGitMap={folderGitMap}
        sessionCount={allSessionsList.filter((s) => s.cwd === cwd).length}
        onSpawnSession={handleSpawnSession}
        failedSpawn={failedSpawn}
        onWorktreeSpawnStart={addSpawningCwd}
        onWorktreeSpawnAbort={clearSpawningCwd}
        onWorktreeSpawned={(path) => void maybeAutoInitWorktreeOnSpawn(path)}
        onOpenSettings={(c) => navigate(buildFolderSettingsUrl(c))}
        onOpenPinDialog={() => setPinDialogOpen(true)}
        onOpenRemoteAccessDialog={() => openRemoteAccess(navigate, { scroll: "pair-a-device" })}
        pinnedCount={pinnedDirectories.length}
        totalSessionCount={allSessionsList.length}
      />
      </Suspense>
    );
    // Desktop hosts the Chat | Split | Editor workspace; mobile keeps the pane
    // alone (a mobile split is a non-goal). See change: redesign-directory-home-split.
    if (isMobile) return home;
    return (
      <FolderSplitProvider
        cwd={cwd}
        terminals={getTerminalsForCwd(cwd)}
        onCreateTerminal={handleCreateTerminal}
        onKillTerminal={handleKillTerminal}
        onRenameTerminal={handleRenameTerminal}
        onTerminalTitle={handleTerminalTitle}
        terminalsReady={terminalsReady}
      >
        {home}
      </FolderSplitProvider>
    );
  };

  // Renderers for the route-derived content region. `ShellContent` owns the
  // branch SELECTION (so it can re-derive under a frozen router); App keeps the
  // state and handlers and supplies the surfaces, parameterised by the resolved
  // route params.
  //
  // STAGED LIMITATION: three renderers below (`renderOpenSpecBoard`,
  // `renderFolderHome`, `renderSession`) delegate to variables still computed
  // from the LIVE route, so they answer only for the live params and return
  // null otherwise. That is exactly today's behaviour for the live tree, which
  // is what keeps this step a pure refactor. It also means these three cannot
  // yet back a FROZEN underlay — parameterising them (chiefly the ~360-line
  // `sessionDetail`) is the next step, and is required before an overlay
  // launched from `/session/:id` can show that session behind the scrim.
  // See change: add-route-backed-overlay-dialogs.
  const sessionRouteView: SessionRouteView = {
    status: sessionRoute.status,
    canonicalId: sessionRoute.canonicalId,
    candidates: sessionRoute.candidates,
    lookupFailed: sessionRoute.lookupFailed,
    onRetry: sessionRoute.retry,
  };
  const shellRenderers: Omit<ShellContentRenderers, "renderSession"> = {
    renderOpenSpecBoard: (cwd) => renderOpenSpecBoardView(cwd),
    renderArchive: (cwd, deepLink) => <ArchiveBrowserView cwd={cwd} onBack={goBack} sessions={archiveSessionList} deepLink={deepLink} />,
    renderSpecs: (cwd) => <SpecsBrowserView cwd={cwd} onBack={goBack} />,
    renderDiff: (sessionId) => (
      <Suspense fallback={<div className="flex h-full items-center justify-center text-sm text-[var(--text-tertiary)]">{i18nT("status.loadingDiff", undefined, "Loading diff…")}</div>}>
        <FileDiffView sessionId={sessionId} onBack={goBack} />
      </Suspense>
    ),
    renderPiResourceFile: (filePath, title) => (
      <PiResourceFileRoute filePath={filePath} title={title} onBack={goBack} />
    ),
    renderPiResourcesRedirect: (cwd) => <Redirect to={buildFolderSettingsUrl(cwd, "add-ons")} replace />,
    renderFolderSettings: (cwd, page, sub) => (
      <DirectorySettings
        cwd={cwd}
        page={page}
        sub={sub}
        groupByPrefs={groupByPrefs}
        onSetFolderGroupBy={(path, mode) => send({ type: "set_folder_group_by", path, mode })}
        folderActions={folderActionsFor(cwd)}
        onBack={goBack}
      />
    ),
    renderOpenSpecPreview: (cwd, changeName, artifactId) => (
      <OpenSpecPreview
        cwd={cwd}
        changeName={changeName}
        initialArtifact={artifactId}
        openspecMap={openspecMap}
        onBack={goBack}
      />
    ),
    renderFilePreview: (cwd, path) => (
      <PreviewOverlayView target={{ kind: "file", cwd, path }} onBack={goBack} />
    ),
    renderUrlPreview: (url) => <PreviewOverlayView target={{ kind: "url", url }} onBack={goBack} />,
    renderFolderEditor: (cwd) => (
      <FolderEditorView
        cwd={cwd}
        onClose={handleEditorClose}
        terminals={getTerminalsForCwd(cwd)}
        onCreateTerminal={handleCreateTerminal}
        onKillTerminal={handleKillTerminal}
        onRenameTerminal={handleRenameTerminal}
        onTerminalTitle={handleTerminalTitle}
        focusTerminal={focusTerminalRequest}
        terminalsReady={terminalsReady}
        onFocusConsumed={handleFolderFocusConsumed}
      />
    ),
    renderFolderHome: (cwd) => renderDirectoryHome(cwd),
    renderSessionNotFound: ({ id, candidates, lookupFailed, onRetry }) => (
      <SessionNotFound id={id} candidates={candidates} lookupFailed={lookupFailed} onRetry={onRetry} />
    ),
    // Embed: desktop shows the embed home in the content area; the mobile list
    // panel already shows it, so the (off-screen) detail panel renders nothing
    // rather than a second copy.
    renderLanding: (frozen) => embed ? (isMobile ? null : <EmbedHome navigate={navigate} control={frozen ? null : renderNotificationControl("embed")} />) : (
      <LandingPage navigate={navigate} frozen={frozen} />
    ),
  };

  // Outer chrome ErrorBoundary — defense-in-depth for first-party shell
  // components (sidebar, session list, content header, MobileShell). The
  // inner ChatView ErrorBoundary still wins for chat-tree errors via React's
  // nearest-boundary semantics; this only fires when chrome itself throws
  // (e.g. a missing import / undefined symbol in SessionCard / SessionList).
  // Without it, a render-time ReferenceError in any chrome component blanks
  // the entire window. See change:
  // fix-session-card-icon-import-and-shell-boundary.
  // Memoize the session-override lookup so consumer `useDisplayPrefs`
  // re-runs only when the relevant session's override actually changes.
  // `showToast` is re-created every render; route it through a ref so the
  // card-sections context value (and every memoized SessionCard reading it)
  // only changes when the snapshot or the socket does.
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  const stableShowToast = useCallback<NonNullable<CardSectionsContextValue["showToast"]>>(
    (text, variant, opts) => showToastRef.current(text, variant, opts),
    [],
  );
  const runtimePluginNames = useRuntimePluginNames();
  const pluginNames = useMemo(
    () => ({ ...runtimePluginNames, ...Object.fromEntries(PLUGIN_REGISTRY.map((e) => [e.manifest.id, e.manifest.displayName])) }),
    [runtimePluginNames],
  );
  const cardSectionsContextValue = useMemo<CardSectionsContextValue>(
    () => ({ prefs: cardSections, send, connected: ws !== null, showToast: stableShowToast, folderListMode: configFolderListMode, pluginNames }),
    [cardSections, send, ws, stableShowToast, configFolderListMode, pluginNames],
  );
  useCardFxAttributes(cardSections);

  const displayPrefsContextValue = useMemo(() => ({
    global: displayPrefs,
    getSessionOverride: (sessionId: string | undefined) => resolveSessionOverride(sessions, sessionId),
  }), [displayPrefs, sessions]);

  // First-launch chat-display preset picker. Rendered once (single `onClose`
  // wiring) in BOTH the mobile and desktop returns — not gated on `isMobile`.
  // Gate is `displayPrefsSeedless && displayPrefs === undefined`: the seedless
  // term stops spurious opens on a failed GET; the `displayPrefs === undefined`
  // term is what lets `onClose`, a cross-tab broadcast, AND the connect
  // snapshot each close the modal by defining `displayPrefs`.
  // See change: fix-first-launch-display-modal-stuck-on-mobile.
  const firstLaunchModal = shouldShowFirstLaunch({
    seedless: displayPrefsSeedless,
    prefsDefined: displayPrefs !== undefined,
    authRequired: status === "auth_required",
  }) ? (
    <FirstLaunchDisplayModal
      apiBase={apiBase}
      onClose={(prefs) => setDisplayPrefs(prefs)}
    />
  ) : null;

  // Access-grant dialog (S1/S2): one instance, mounted in BOTH returns like
  // `firstLaunchModal`. Also owns the prompt capability's lifecycle.
  // See change: add-access-grant-dialog.
  // The session's own folder for the prompt body: the one session whose cwd lies in the denied project.
  const sessionFolderFor = (p: { groupRoot?: string; subject: string }): string | undefined => {
    const root = p.groupRoot ?? p.subject;
    const cwds = [...new Set([...sessions.values()].map((x) => x.cwd).filter((c): c is string => typeof c === "string" && (c === root || c.startsWith(`${root}/`))))];
    if (cwds.length !== 1) return undefined;
    return cwds[0] === root ? "the project folder" : cwds[0].slice(root.length + 1);
  };
  const grantPromptHost = <GrantPromptHost onMessage={onMessage} send={send} ws={ws} sessionFolderFor={sessionFolderFor} />;
  // Provisioning dialog: beside the grant host (which owns the capability).
  // See change: add-access-provisioning.
  const provisionPromptHost = (
    <Suspense fallback={null}>
      <ProvisionPromptHost onMessage={onMessage} send={send} ws={ws} />
    </Suspense>
  );
  // Pipeline-trust approval dialog, beside the provisioning host. See change: dashboard-grant-pipeline-trust.
  const pipelineTrustHost = (
    <Suspense fallback={null}>
      <PipelineTrustHost />
    </Suspense>
  );
  // Setup-script prompt of any folder row. See change: worktree-init-confirm-over-ws.
  const worktreeInitPromptHost = (
    <Suspense fallback={null}>
      <WorktreeInitPromptHost />
    </Suspense>
  );
  // Pairing approval dialog: mounted beside the grant host in BOTH returns.
  // See change: add-pairing-approval-dialog.
  const pairingApprovalHost = (
    <Suspense fallback={null}>
      <PairingApprovalHost onMessage={onMessage} ws={ws} />
    </Suspense>
  );

  const apiProvider = (children: React.ReactNode) => (
    <ApiContext.Provider value={apiBase}>
      <OpenSpecMapContext.Provider value={openspecMap}>
      <DisplayPrefsProvider value={displayPrefsContextValue}>
      <CardSectionsProvider value={cardSectionsContextValue}>
      <CommitDialogProvider onCommitted={(shortHash, cwd) => { showToast(`Committed ${shortHash}`, "success"); void refreshGitStatus(cwd); }}>
      <ModelConfigProvider value={modelConfig}>
      <PluginContextProvider
        registry={_pluginRegistry}
        sessions={archiveSessionList}
        selectedSessionId={selectedId}
        // The live shell socket, so plugin `usePluginMessage` consumers actually
        // receive server→browser frames (the browser relay's status + screencast
        // frames). Omitting it silently no-ops EVERY plugin's message hook.
        // See change: add-browser-relay.
        ws={ws}
        // Plugin settings-section writes persist via the canonical REST route
        // (validated, broadcast) instead of the dead WS frame; all other
        // messages pass through to the WebSocket. See change:
        // fix-plugin-config-write-persistence.
        send={pluginSend}
        useSessionInteractiveRequests={useMirroredInteractiveRequests}
        useSessionPluginState={useMirroredPluginState}
        connectionStatus={
          status === "connected" || status === "connecting" ? status : "disconnected"
        }
        t={t}
        language={language}
        showToast={showPluginToast}
        requestSurface={requestPluginDockSurface}
        // Plugins read the shell's environment detection (stable module hook).
        // See change: add-electron-local-agent-browser (task 4.00).
        useClientEnvironment={useClientEnvironment}
      >
      <EmbeddedAppShellProvider shell={embeddedAppShell}>
      <FolderMenuProvider>
      <ShellSessionsProvider value={sessions}>
      <LiveSessionStatesProvider value={liveSessionStates}>
      <LiveSessionCwdsProvider cwdKey={sessionCwdKey}>
        <ErrorBoundary fallback={
          <div className="min-h-screen flex items-center justify-center p-8 bg-[var(--bg-primary)] text-[var(--text-primary)]" data-testid="shell-error-fallback">
            <div className="text-center space-y-2">
              <div className="text-red-400 text-sm">{t("shell.error", undefined, "Shell encountered an error")}</div>
              <button onClick={() => window.location.reload()} className="text-xs text-blue-400 hover:underline">{t("shell.reloadPage", undefined, "Reload page")}</button>
            </div>
          </div>
        }>
          <SplitWorkspaceProvider
            sessionId={selectedId ?? ""}
            cwd={paneSession?.cwd ?? ""}
            cwdUnavailable={!!selectedId && archivedSummaryFailed.has(selectedId)}
            orientation={isMobile ? "v" : "h"}
            fileResults={fileResults}
            onFilenameSearch={handleListFiles}
            changedFiles={selectedId ? changedOnDisk.get(selectedId) ?? null : null}
            onWatchFiles={(sid, cwd, paths) => send({ type: "watch_files", sessionId: sid, cwd, paths })}
            terminals={selectedSession?.cwd ? getTerminalsForCwd(selectedSession.cwd) : undefined}
            onCreateTerminal={handleCreateTerminal}
            onKillTerminal={handleKillTerminal}
            onRenameTerminal={handleRenameTerminal}
            onTerminalTitle={handleTerminalTitle}
            changeDetection
            connectionGeneration={connectionGeneration}
            onClearChanged={(path, gen) => {
              if (!selectedId) return;
              setChangedOnDisk((prev) => {
                const paths = prev.get(selectedId);
                // With `gen`, clear only if the candidate is still that
                // generation (a newer event must survive). No `gen` = unconditional.
                if (!paths || !paths.has(path) || (gen !== undefined && paths.get(path) !== gen)) return prev;
                const next = new Map(prev);
                const copy = new Map(paths);
                copy.delete(path);
                next.set(selectedId, copy);
                return next;
              });
            }}
          >
            <SplitRouteSync active={!!editorMatch} file={editorFile} line={editorLine} url={editorUrl} nonce={editorOpenNonce} tabs={editorTabs} />
            <CanvasDriver
              state={selectedId ? canvasMap.get(selectedId) ?? EMPTY_CANVAS_STATE : EMPTY_CANVAS_STATE}
              anchor={composerAnchor}
            />
            <SessionDiffProvider sessionId={selectedId ?? ""} changeSignal={diffChangeSignal}>
              {children}
              {/* Non-modal "waiting for file access" toast (own tray, both layouts).
                  See change: ask-agent-file-access-in-chat. */}
              <FileAccessToastHost sessions={sessions} selectedId={selectedId} onOpen={handleSelect} />
              {/* Plugin toast tray (`useShellToast()`), own tray, both layouts. See change: redesign-kb-folder-page-and-stale-resolver. */}
              <PluginToastHost />
              {/* The ONE banner column + the add-ons run banner feed, outside both shells.
                  See change: addons-queue-strip-and-result-banners. */}
              <NotificationStackHost />
              {/* Every other app-wide feed of that column. Here, a layout change or another session
                  neither repeats nor drops a banner. See change: centralize-notification-center (D10). */}
              <Toast messages={toastMessages} onDismiss={dismissToast} />
              <SpawnErrorToastHost />
              <Suspense fallback={null}>
                <RecoveryOfferHost onReopen={(ids) => { for (const id of ids) handleResumeSession(id, "continue"); }} onDismiss={(ids) => send({ type: "recovery_dismiss", sessionIds: ids })} />
                <ToastSlot sessions={sessions} />
                <PackageRunBannerHost />
              </Suspense>
              {/* Return pill for embedded plugin apps (both layouts). See change: add-plugin-app-host. */}
              <EmbeddedAppReturnPill />
              {/* Always-mounted zero-UI plugin hosts (e.g. the browser relay feed),
                  ONCE for every layout branch. See change: fix-empty-status-subcard. */}
              <ShellHeadlessSlot />
              {/* Page-level host of every plugin file-handler instance — OUTSIDE
                  EditorPane/SplitWorkspace so closing the pane or switching
                  tabs/sessions never unmounts an instance. See change:
                  add-editor-pane-file-handlers (D5). */}
              <Suspense fallback={null}>
                <FileHandlerLayer />
              </Suspense>
              {/* ONE page-level unsaved-edits dialog for every leave point (session switch,
                  pane close, tab close): outside every provider so folder panes are covered.
                  See change: fix-file-link-editor-routing (D3). */}
              <Suspense fallback={null}>
                <UnsavedChangesHost />
              </Suspense>
              {/* D22 sign-in dialog: ONE instance for every layout branch (it is
                  `fixed inset-0`, so it need not sit inside the banner slots,
                  which a session route renders twice). */}
            </SessionDiffProvider>
          </SplitWorkspaceProvider>
        </ErrorBoundary>
      </LiveSessionCwdsProvider>
      </LiveSessionStatesProvider>
      </ShellSessionsProvider>
      </FolderMenuProvider>
      </EmbeddedAppShellProvider>
      </PluginContextProvider>
      </ModelConfigProvider>
      </CommitDialogProvider>
      </CardSectionsProvider>
      </DisplayPrefsProvider>
      </OpenSpecMapContext.Provider>
    </ApiContext.Provider>
  );

  // Strict default: a browser without local proof gets one full-page instruction, not the app shell.
  // See change: redesign-settings-ux-and-onboarding (task 13.4).
  if (networkDenied?.reason === "local_proof_required") {
    return apiProvider(<LockoutScreen expired={networkDenied.expired === true} unlocked={networkDenied.unlocked === true} />);
  }

  // Mobile: two-step full-screen navigation
  if (isMobile) {
    // A `presentation: "page"` claim renders full-viewport OUTSIDE the two-panel
    // shell — no list panel behind it, no depth slide, no swipe-back — which is
    // the whole point of the opt-out (D3a). Returning before `MobileShell` is
    // what keeps it out of the detail panel.
    if (pluginOverlayMatched && pluginOverlayPresentation === "page") {
      return apiProvider(
        <div className="fixed inset-0 flex flex-col bg-[var(--bg-primary)] text-[var(--text-primary)]">
          <ShellOverlayRouteSlot onBack={goBack} registry={_pluginRegistry} />
        </div>,
      );
    }
    const mobileDepth = getMobileDepth({
      hasSessionRoute: !!routeSessionId,
      hasFolderRoute: !!folderEditorCwd || !!folderHomeCwd,
      hasSettingsRoute: !!settingsMatch,
      hasFolderSettingsRoute: !!folderSettingsMatch,
      hasTunnelRoute: !!tunnelSetupMatch,
      hasSetupRoute: !!setupRouteMatch,
      hasOverlayRoute: hasShellOverlayRoute,
      hasPiResourceRoute: hasPiResourceRouteFlag,
      ...(pluginOverlayMatched && pluginOverlayPresentation === "content" && pluginOverlayDepth
        ? { overlayDepth: pluginOverlayDepth }
        : {}),
    });
    return apiProvider(
      /* Viewport-bounded root: the in-flow banners below stack ABOVE the shell,
         so this root owns the `100dvh` + `overflow-hidden` bound and the shell
         flexes into the remainder. Claiming `100dvh` on the shell too made the
         document itself scrollable by the banner height, dragging the whole
         shell (header included) off-screen. See change:
         fix-long-session-ux-degradation (D4). */
      <div className="flex flex-col h-[100dvh] overflow-hidden bg-[var(--bg-primary)] text-[var(--text-primary)]">
        <PluginStalenessBanner />
        <RuntimePluginReloadNotice />
        <ConnectionStatusBanner
          status={status}
          currentServerHost={currentServerHost}
          inFlightSwitch={inFlightSwitchKey !== null}
          networkDenied={networkDenied}
          onOpenServers={() => navigate("/settings/remote")}
        />
        <Suspense fallback={null}>
          <SudoCredentialHost send={send} connected={status === "connected"} sessionLabel={(id) => sessions.get(id)?.name} />
        </Suspense>
        {firstLaunchModal}
        {grantPromptHost}
        {provisionPromptHost}
        {pipelineTrustHost}
        {worktreeInitPromptHost}
        {pairingApprovalHost}
        <MobileShell
          depth={mobileDepth}
          onBack={() => {
            goBack();
          }}
          listPanel={
            <div className="flex flex-col h-full">
              {embed ? (
                <>
                  {connectionBanner}
                  {/* Both panels stay mounted: only the one on screen has the control. */}
                  <EmbedHome navigate={navigate} control={mobileDepth === 0 ? renderNotificationControl("embed") : null} />
                </>
              ) : (
                <>
                  <InstallBanner canInstall={installPrompt.canInstall} isIOS={installPrompt.isIOS} isInstalled={installPrompt.isInstalled} prompt={installPrompt.prompt} />
                  <MissingRequiredBanner />
                  {connectionBanner}
                  {sessionList}
                </>
              )}
            </div>
          }
          detailPanel={
            settingsMatch ? (
              <SettingsPanel onMessage={onMessage} ws={ws} onBack={goBack} selectedCwd={selectedCwd} groupByPrefs={groupByPrefs} onSetDefaultGroupBy={(mode) => send({ type: "set_default_group_by", mode })} />
            ) : tunnelSetupMatch ? (
              <ZrokInstallGuide onBack={goBack} />
            ) : pluginOverlayMatched ? (
              // Plugin-owned overlay routes (subagent popout, flow-agent popout,
              // any future plugin route). The slot consumer matches the active
              // URL against every registered claim's `config.path`.
              // We pass `_pluginRegistry` explicitly for the same reason the
              // hook does — see change: fix-flows-plugin-polish.
              <ShellOverlayRouteSlot onBack={goBack} registry={_pluginRegistry} />
            ) : (
              // Legacy /terminal/:id branch removed — see change:
              // fix-terminal-half-height-dual-mount.
              <ShellContent
                variant="mobile"
                sessionRoute={sessionRouteView}
                {...shellRenderers}
                renderSession={(id, isFrozen) => renderSessionDetail(id, isFrozen)}
              />
            )
          }
        />
        {addFoldersDialog}
      </div>
    );
  }

  // Desktop: side-by-side layout
  return apiProvider(
    <div className="flex h-screen bg-[var(--bg-primary)] text-[var(--text-primary)]">
      {firstLaunchModal}
      {grantPromptHost}
      {provisionPromptHost}
      {pipelineTrustHost}
      {worktreeInitPromptHost}
      {pairingApprovalHost}
      {!embed && (
        <>
          <div className="hidden md:flex">
            <ResizableSidebar sidebar={sidebar} railControl={renderNotificationControl("rail")}>
              {sessionList}
            </ResizableSidebar>
          </div>

          <HamburgerButton onClick={() => setMobileOpen(true)} />
          <MobileOverlay open={mobileOpen} onClose={() => setMobileOpen(false)}>
            {sessionList}
          </MobileOverlay>
        </>
      )}

      {/* `relative` is load-bearing: a route-backed overlay's frozen underlay is
          `absolute inset-0`, and without a positioned containing block here it
          escapes to the viewport — painting the frozen session detail from x=0,
          straight over the live sidebar. Two surfaces then share the same
          pixels, which rendered as garbled, doubled session-header text in the
          strip above the dialog card (issue #591). As the containing block, the
          underlay covers exactly the content region the launching surface
          occupied. See change: fix-settings-overlay-header-peek. */}
      <div className="relative flex-1 flex flex-col min-w-0 min-h-0">
        {/* Desktop too: a revoked/changed runtime plugin stays live until a reload, so the notice must be visible
            here as well (it was mounted only in the mobile branch). See change: decouple-plugins-from-core (task 6.17). */}
        <RuntimePluginReloadNotice />
        {/* Desktop shows only the guard-denial surface here (the mobile branch mounts the full
            banner): a plain outage keeps `connectionBanner`'s offline bar. See change: add-lan-knock-pairing. */}
        {networkDenied && (
          <ConnectionStatusBanner
            status={status}
            currentServerHost={currentServerHost}
            inFlightSwitch={inFlightSwitchKey !== null}
            networkDenied={networkDenied}
            onOpenServers={() => navigate("/settings/remote")}
          />
        )}
        {connectionBanner}
        <Suspense fallback={null}>
          <SudoCredentialHost send={send} connected={status === "connected"} sessionLabel={(id) => sessions.get(id)?.name} />
        </Suspense>
        {/* Folder-scoped editor pane (hosts terminal tabs via the keep-alive
            TerminalPaneLayer — single <TerminalView> mount per id). See change:
            terminals-in-tabbed-panes, fix-terminal-half-height-dual-mount. */}
        {folderViewContent && (
          <div className="flex-1 flex flex-col min-w-0 min-h-0">{folderViewContent}</div>
        )}
        {/* Show session detail or landing page when no folder view is selected */}
        {!folderEditorCwd && !settingsMatch && !tunnelSetupMatch && !folderSettingsMatch && !previewOverlayOpen && !openspecPreviewMatch && !pluginOverlayAsDialog && (
          pluginOverlayMatched ? (
            // Plugin-owned overlay routes — see change: add-flow-agent-popout.
            // Pass `_pluginRegistry` explicitly (see comment on
            // `pluginOverlayMatched` declaration above).
            <ShellOverlayRouteSlot onBack={goBack} registry={_pluginRegistry} />
          ) : (
            <ShellContent
              variant="desktop"
              sessionRoute={sessionRouteView}
              {...shellRenderers}
              renderSession={(id) => {
                /* Plugin slot: content-view — only render when at least one
                   registered claim's predicate returns true for the current
                   session. Each claim's predicate closes over the plugin's
                   own UI-state store; a `false` predicate means "this claim
                   doesn't want to render right now" and the slot returns
                   null. Without this gate, plugins that registered
                   content-view claims with all-false predicates would cause
                   `<ContentViewSlot>` to return null while still satisfying
                   the `??` operator, masking sessionDetail / LandingPage.
                   See change: pluginize-flows-via-registry (design.md
                   Decision 3 RECONSIDERED).
                   The gate subscribes to slot-claims invalidation, so a
                   predicate flip re-renders it on an idle session. See change:
                   fix-browser-live-view-subscribe-and-reopen (D6). */
                return (
                  <SessionContentGate
                    registry={_pluginRegistry}
                    session={selectedId ? selectedSession : undefined}
                    renderContentView={(session) => <ContentViewSlot session={session} routeParams={{}} onClose={() => { /* Plugin claim clears its own UI state on dismiss, revealing the chat at the current /session/:id; the shell must NOT navigate away. See change: fix-settings-back-to-launching-route. */ }} />}
                    renderDetail={() => renderSessionDetail(id)}
                  />
                );
              }}
            />
          )
        )}
        {/* The first-launch display gate is a BLOCKING onboarding step, and the
            shared `Dialog` paints at a raw z-index of 60 while that modal sits at the
            `z-dialog` token (50) — so a route-backed overlay would cover it and
            swallow its clicks. Not rendering the overlay until the gate is
            answered is narrower than re-tiering the layer scale, and says the
            right thing: onboarding blocks the app. (Any other raw-60 dialog
            covers that gate too; that is pre-existing and left alone.)
            See change: add-route-backed-overlay-dialogs. */}
        {/* The deep-linked OpenSpec artifact (D6, as corrected). The ROUTE gets a
            dialog container on desktop; it keeps `OpenSpecPreview` as its content
            because a route-backed surface must drive its tabs through the URL.
            The ephemeral `OpenSpecArtifactDialog` below is deliberately NOT
            deleted — it is URL-less by design (badge opens it without
            navigating, tabs are local state, a reload does not restore it), so
            the two are different behaviours rather than a duplicate.
            Mobile keeps the full page: E9 pins that the badge navigates there
            and that no dialog appears.
            See change: add-route-backed-overlay-dialogs. */}
        {openspecPreviewMatch && openspecPreviewCwd && openspecPreviewParams && !firstLaunchModal && (
          <RouteBackedOverlay
            background={overlayBackground}
            backgroundContent={
              <ShellContent
                variant="desktop"
                frozen
                {...shellRenderers}
                renderSession={(id, isFrozen) => renderSessionDetail(id, isFrozen)}
              />
            }
            onDismiss={dismissOverlay}
            ariaLabel="OpenSpec artifact"
            testId="openspec-artifact-route-overlay"
          >
            <OpenSpecPreview
              cwd={openspecPreviewCwd}
              changeName={decodeURIComponent(openspecPreviewParams.changeName)}
              initialArtifact={decodeURIComponent(openspecPreviewParams.artifactId)}
              openspecMap={openspecMap}
              onBack={dismissOverlay}
            />
          </RouteBackedOverlay>
        )}
        {/* The three preview routes. One container for all three because they are
            one surface with three sources; the inner renderers are untouched, as
            the file-and-url-preview spec requires. They take `dismissOverlay`
            rather than `goBack` so the container's Esc/backdrop/close and the
            renderer's own back affordance agree — the content-region copies below
            keep `goBack` because they serve mobile, where back is a depth pop.
            See change: add-route-backed-overlay-dialogs. */}
        {previewOverlayOpen && !firstLaunchModal && (
          <RouteBackedOverlay
            background={overlayBackground}
            backgroundContent={
              <ShellContent
                variant="desktop"
                frozen
                {...shellRenderers}
                renderSession={(id, isFrozen) => renderSessionDetail(id, isFrozen)}
              />
            }
            onDismiss={dismissOverlay}
            ariaLabel="Preview"
            testId="preview-route-overlay"
          >
            {piResourceFileMatch && piResourceFilePath ? (
              <PiResourceFileRoute
                filePath={piResourceFilePath}
                title={piResourceFileTitle}
                onBack={dismissOverlay}
              />
            ) : fileViewMatch && fileViewCwd && fileViewPath ? (
              <PreviewOverlayView
                target={{ kind: "file", cwd: fileViewCwd, path: fileViewPath }}
                onBack={dismissOverlay}
              />
            ) : urlViewMatch && urlViewUrl ? (
              <PreviewOverlayView target={{ kind: "url", url: urlViewUrl }} onBack={dismissOverlay} />
            ) : null}
          </RouteBackedOverlay>
        )}
        {/* Folder-scoped settings, same container contract AND window frame as global
            settings (`frame="window"`, dashboard visible behind the scrim).
            Suppressed from the live content region below (`!folderSettingsMatch`)
            so it is not rendered twice — the underlay supplies the launching
            folder from the frozen path. See change:
            add-route-backed-overlay-dialogs. */}
        {folderSettingsMatch && folderSettingsCwd && !firstLaunchModal && (
          <RouteBackedOverlay
            background={overlayBackground}
            backgroundContent={
              <ShellContent
                variant="desktop"
                frozen
                {...shellRenderers}
                renderSession={(id, isFrozen) => renderSessionDetail(id, isFrozen)}
              />
            }
            onDismiss={dismissOverlay}
            ariaLabel="Folder settings"
            testId="folder-settings-overlay"
            frame="window"
          >
            <DirectorySettings
              cwd={folderSettingsCwd}
              page={folderSettingsPage}
              sub={folderSettingsSub}
              groupByPrefs={groupByPrefs}
              onSetFolderGroupBy={(path, mode) => send({ type: "set_folder_group_by", path, mode })}
              folderActions={folderActionsFor(folderSettingsCwd)}
              onBack={dismissOverlay}
            />
          </RouteBackedOverlay>
        )}
        {pluginOverlayAsDialog && !firstLaunchModal && (
          <RouteBackedOverlay
            background={overlayBackground}
            backgroundContent={
              <ShellContent
                variant="desktop"
                frozen
                {...shellRenderers}
                renderSession={(id, isFrozen) => renderSessionDetail(id, isFrozen)}
              />
            }
            onDismiss={dismissOverlay}
            ariaLabel="Plugin overlay"
            testId="plugin-overlay"
          >
            {/* A DEFINITE height, not `h-full`. The Dialog panel sets only
                `max-h-[92vh]` for size="full", so a percentage height here
                resolves against nothing and the whole chain collapses: the
                slot's `flex-1 min-h-0` gets 0, and a claim body positioned
                `absolute inset-0` (the KB page) disappears entirely. 92vh
                matches the panel's own cap, so nothing overflows.
                Caught by kb-folder-slot.spec.ts.
                STAYS even though the flush Dialog panel is now a capped flex
                column: that panel is deliberately height-INDEFINITE, and an
                `absolute inset-0` claim body contributes zero intrinsic height,
                so the flex item would still resolve to 0. This is a definite-
                height PIN like `h-[70vh]`, not a workaround the primitive
                subsumes. See change:
                fix-flush-dialog-scroll-and-close-collision. */}
            <div className="flex flex-col h-[92vh] min-h-0">
              <ShellOverlayRouteSlot onBack={dismissOverlay} registry={_pluginRegistry} />
            </div>
          </RouteBackedOverlay>
        )}
        {settingsMatch && !firstLaunchModal && (
          <RouteBackedOverlay
            background={overlayBackground}
            backgroundContent={
              <ShellContent
                variant="desktop"
                frozen
                {...shellRenderers}
                renderSession={(id, isFrozen) => renderSessionDetail(id, isFrozen)}
              />
            }
            onDismiss={dismissOverlay}
            ariaLabel="Settings"
            testId="settings-overlay"
            frame="window"
          >
            <SettingsPanel availableModels={(() => {
          const seen = new Set<string>();
          // Whole rows, not a 3-field projection: Settings merges these with the
          // `GET /api/models` catalogue and the session row must win on collision
          // BECAUSE it carries `name` + `metadataSource`.
          // See change: settings-default-model-without-session.
          const models: ModelInfo[] = [];
          for (const list of modelsMap.values()) {
            for (const m of list) {
              const key = `${m.provider}/${m.id}`;
              if (!seen.has(key)) { seen.add(key); models.push(m); }
            }
          }
          return models;
        })()} onMessage={onMessage} ws={ws} onBack={dismissOverlay} selectedCwd={selectedCwd} groupByPrefs={groupByPrefs} onSetDefaultGroupBy={(mode) => send({ type: "set_default_group_by", mode })} />
          </RouteBackedOverlay>
        )}
        {/* Tunnel setup REPLACES settings rather than stacking on it (D5): at
            `/tunnel-setup` the settings block above does not match, so it is not
            mounted and there is no layer to stack on. Dismissal returns to
            `/settings/gateway` because `recordLauncher` saw the cross-surface
            move — the background stays a base route for the underlay (D1d).
            See change: add-route-backed-overlay-dialogs. */}
        {tunnelSetupMatch && !firstLaunchModal && (
          <RouteBackedOverlay
            background={overlayBackground}
            backgroundContent={
              <ShellContent
                variant="desktop"
                frozen
                {...shellRenderers}
                renderSession={(id, isFrozen) => renderSessionDetail(id, isFrozen)}
              />
            }
            onDismiss={dismissOverlay}
            ariaLabel="Tunnel setup"
            testId="tunnel-setup-overlay"
          >
            <ZrokInstallGuide onBack={dismissOverlay} />
          </RouteBackedOverlay>
        )}
      </div>
      {artifactDialog && (
        <OpenSpecArtifactDialog
          cwd={artifactDialog.cwd}
          changeName={artifactDialog.changeName}
          initialArtifact={artifactDialog.artifactId}
          openspecMap={openspecMap}
          onClose={() => setArtifactDialog(null)}
        />
      )}
      {boardWorktreeForChange && (
        <Suspense fallback={null}>
        <LazyWorktreeSpawnDialog
          cwd={boardWorktreeForChange.cwd}
          initialBranch={`os/${boardWorktreeForChange.changeName}`}
          attachProposal={boardWorktreeForChange.changeName}
          onCancel={() => setBoardWorktreeForChange(null)}
          onSpawnStart={(c) => addSpawningCwd(c)}
          onSpawnAbort={(c) => clearSpawningCwd(c)}
          onSpawn={(path, opts) => {
            const placeholderCwd = boardWorktreeForChange.cwd;
            setBoardWorktreeForChange(null);
            // Board spawns never take focus (`focus: false` last so `opts` can't
            // override it). See change: openspec-board-spawn-no-focus.
            handleSpawnSession(path, opts?.attachProposal, { ...opts, placeholderCwd, focus: false });
            // Opt-in trusted-only worktree auto-init. See change: auto-init-worktree-on-spawn.
            void maybeAutoInitWorktreeOnSpawn(path);
          }}
        />
        </Suspense>
      )}
      {addFoldersDialog}
    </div>
  );
}
