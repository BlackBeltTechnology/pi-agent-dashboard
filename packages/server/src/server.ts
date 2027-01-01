/**
 * Dashboard HTTP + WebSocket server.
 */

import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { createAliasProviderRegistry, createGatedProviderAuth, createIsPiExtensionInstalled, createPluginServiceRegistry, createPluginSessionManager, createProvidersFileService, createServerPluginContext, discoverPlugins, fixtureEntryAllowed, gateProvidersFile, getFileValidatorPool, getFileValidatorRegistry, getLoadedPluginEventGroups, getPluginStatusStore, getWsRouteRegistry, isUnsupportedPlatform, loadServerEntries, pluginServerAllowed, redactPluginConfigForClient, refreshRequirementProbesFor, registerPluginAssetsRoute, resolvePluginEnabled, type ServerLoadDeps, setDeclaredBundledPluginIds } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import {
  createMcpClientConfigService,
  createRealConfigIO,
} from "@blackbelt-technology/pi-dashboard-mcp-core";
import type { ExitIntent } from "@blackbelt-technology/pi-dashboard-shared/boot-state.js";
import { isRecoveryAllowed } from "@blackbelt-technology/pi-dashboard-shared/boot-state.js";
import { findBundledExtension, registerBridgeExtension } from "@blackbelt-technology/pi-dashboard-shared/bridge-register.js";
import type {
  PackageOperationCompleteMessage,
  PackageQueueDrainedMessage,
  PackageQueueStateMessage,
  PackageReloadSettledMessage,
  ServerToBrowserMessage,
} from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import type { AuthConfig, DashboardConfig } from "@blackbelt-technology/pi-dashboard-shared/config.js";
import { CONFIG_DIR, CONFIG_FILE, getPluginConfig as getPluginConfigFromFile, loadConfig, resolvePublicBaseUrls, writeConfigFileSecure } from "@blackbelt-technology/pi-dashboard-shared/config.js";
import { CustomEventGroupsStore } from "@blackbelt-technology/pi-dashboard-shared/custom-event-groups-store.js";
import { parseFileHandlerClaimKey } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/file-handler.js";
import { computeReplayEntryTypes } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/replay-entry-types.js";
import { parseLaunchSource } from "@blackbelt-technology/pi-dashboard-shared/dashboard-starter.js";
import type { HostAction, HostResource, Principal } from "@blackbelt-technology/pi-dashboard-shared/identity.js";
import { advertiseDashboard, createBrowser, type DashboardBrowser, type DiscoveredServer, resolveAdvertisedAddresses, stopAdvertising } from "@blackbelt-technology/pi-dashboard-shared/mdns-discovery.js";
import { DEFAULT_MEMORY_LIMITS } from "@blackbelt-technology/pi-dashboard-shared/memory-limits.js";
import { MODEL_ALIASES_SERVICE } from "@blackbelt-technology/pi-dashboard-shared/model-alias.js";
import {
  deregisterPluginBridge,
  reconcilePluginBridgePackages,
  syncPluginBridges,
} from "@blackbelt-technology/pi-dashboard-shared/plugin-bridge-register.js";
import type { PluginRequestMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import { RECOVERY_REATTACH_GRACE_MS, RECOVERY_SHUTDOWN_WINDOW_MS } from "@blackbelt-technology/pi-dashboard-shared/recovery-timing.js";
import {
  deriveEffectiveSource,
  deriveLocalIdentity,
  getRuntimeOverlayDir,
  readRuntimeRequest,
  readRuntimeState,
} from "@blackbelt-technology/pi-dashboard-shared/runtime-overlay/state.js";
import { proveServerIdentity } from "@blackbelt-technology/pi-dashboard-shared/server-pinning.js";
import { discoverServiceOffers } from "@blackbelt-technology/pi-dashboard-shared/services/offers.js";
import { isRecoveryCandidate, isShutdownWindowCandidate, mergeSessionMeta, type SessionMeta } from "@blackbelt-technology/pi-dashboard-shared/session-meta.js";
import { rank } from "@blackbelt-technology/pi-dashboard-shared/tiers.js";
import { getDefaultRegistry, resolveInstallRoot } from "@blackbelt-technology/pi-dashboard-shared/tool-registry/index.js";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { LIVE_PREVIEW_TIER, TERMINAL_TIER } from "@blackbelt-technology/pi-dashboard-shared/ws-message-tiers.js";
import compress from "@fastify/compress";
import fastifyCookie from "@fastify/cookie";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { listGrants as listAccessGrants, setGrantsChangedListener, setSessionGrantsChangedListener } from "./access/access-grants.js";
import { snapshotAccessGrantHealth } from "./access/access-health.js";
import { AccessPlaneRegistry, isGrantPromptKilled } from "./access/access-plane.js";
import { shouldIssuePromptCapability } from "./access/capability-issuance.js";
import { createCorsDenialObserver } from "./access/cors-denial.js";
import { createIndeterminateLogger } from "./access/cwd-admission-log.js";
import { createCwdHold } from "./access/cwd-verdict.js";
import { installGrantCoordinator } from "./access/denial-hold.js";
import { GrantCoordinator } from "./access/grant-coordinator.js";
import { ensureGrantStoreId } from "./access/grant-store-id.js";
import { createPiTrustLiveProvider } from "./access/pi-trust-live.js";
import { createPiTrustMirrorService, setPiTrustMirror } from "./access/pi-trust-mirror-service.js";
import { installPipelineTrust } from "./access/pipeline-trust-wiring.js";
import { createCorsPlane, createCwdPlane, createFilesystemPlane, createNetworkPlane, createPreviewEgressPlane } from "./access/planes.js";
import { projectEgressGrants } from "./access/preview-egress-store.js";
import { promptChannelCount } from "./access/prompt-channel.js";
import { createDefaultProvisioningGrantStore } from "./access/provisioning.js";
import { installProvisioning } from "./access/provisioning-wiring.js";
import { clearRefusal, isRefused, listRefusals, recordRefusal } from "./access/refusal-ledger.js";
import { sourceChannel } from "./access/source-channel.js";
import { YOLO_ENV } from "./access/yolo-env.js";
import { YoloController } from "./access/yolo-session.js";
import { scanAcpSessions } from "./acp-bridge/acp-restore.js";
import { stopAllLocalAcpSessions } from "./acp-bridge/local-host.js";
import { createAgentEventHub } from "./agent-events/agent-event-hub.js";
import { createFitWorkerPool } from "./attachments/fit-worker-pool.js";
import { auditPrefix } from "./auth/audit-log.js";
import { resolveRedirectBase } from "./auth/auth.js";
import { authorizeWsUpgrade, buildLoginAvailable, effectiveSessionTier, registerAuthPlugin } from "./auth/auth-plugin.js";
import { registerBearerAuth, registerDeviceSessionRoutes } from "./auth/bearer-auth.js";
import { beginFlow, pluginFlowProvider } from "./auth/begin-flow.js";
import {
  computeBindReachability,
  formatBindReachabilityWarning,
  initBindReachability,
} from "./auth/bind-reachability-service.js";
import { createTicketRefusalLog, decideBridgeTicketMint } from "./auth/bridge-ticket-eligibility.js";
import { createCapabilityRegistry, createCapabilityStamper, createHostCapabilityRoute } from "./auth/capability-routes.js";
import { capabilityStampOf } from "./auth/capability-stamp.js";
import {
  CORS_ALLOWED_METHODS,
  type CorsOriginOptions,
  isCorsOriginAllowed,
  isPluginWsOriginAdmitted,
  isWsOriginTrusted,
  sanitizeHeaderForLog,
} from "./auth/cors-origin.js";
import { getCredentialCodec, type InitCredentialKeyOptions, initCredentialKey } from "./auth/credential-key.js";
import { migrateCredentialFiles } from "./auth/credential-migration.js";
import { cspNonceFor, markViteProxied, registerCsp, resolveCspMode, resolveTrustedTypesMode } from "./auth/csp.js";
import { registerCspReportSink } from "./auth/csp-report-sink.js";
import { CspReportStore } from "./auth/csp-report-store.js";
import { stateCallerFor } from "./auth/dashboard-state-caller.js";
import { createDuplicateCookieGate, refuseDuplicateCookieUpgrade } from "./auth/duplicate-cookie-gate.js";
import { classifyAdmittedHostname, isHostAdmitted } from "./auth/host-admission.js";
import {
  createHostGate,
  evaluateHostGate,
  type HostGateContext,
  HostGateState,
  hostGateBootLine,
  hostGateEnvWarning,
  resolveHostGateMode,
} from "./auth/host-gate.js";
import { ensureServerIdentity } from "./auth/identity.js";
import { createLocalCredentialVerifier, hasLocalCredential, listenWithProofFloor } from "./auth/local-credential.js";
import { createLocalTrustContext, LocalProofCodeStore } from "./auth/local-proof.js";
import { createLocalProofRefusalLogger } from "./auth/local-proof-refusal-log.js";
import { ensureLocalToken } from "./auth/local-token.js";
import {
  createLanInterfaceProvider,
  createNetworkGuard,
  createNetworkGuardHook,
  evaluateNetworkPass,
  isLocallyTrusted,
  isPluginScopePeerLocal,
  isTrustedSource,
  needsLocalProof,
  noteTrustedList,
  parseGuardTarget,
  registerPublicPluginCallbackPaths,
  setLocalProofRefusalObserver,
  setNetworkDenialObserver,
} from "./auth/localhost-guard.js";
import { createMutationOriginGate } from "./auth/mutation-origin-gate.js";
import { NavIntents } from "./auth/nav-intent.js";
import { PasskeyService } from "./auth/passkey/passkey-service.js";
import { resolveRpContext } from "./auth/passkey/rp-context.js";
import { UserDirectory } from "./auth/passkey/user-directory.js";
import type { OAuthLoginFlow } from "./auth/pi-oauth-types.js";
import { createPluginCredentialStore } from "./auth/plugin-credential-store.js";
import { createRepinEligibility, createRepinHook } from "./auth/plugin-repin.js";
import { isServerTrusted } from "./auth/plugin-server-trust.js";
import { bearerChannelOf, } from "./auth/proven-tls.js";
import { setOAuthRegistryRuntimeSource, setPackageProviderIdsSource } from "./auth/provider-auth-registry.js";
import { hasAnthropicCredential, readAuthJson } from "./auth/provider-auth-storage.js";
import { countReloads, type RadiusMcpService } from "./auth/radius-mcp.js";
import { createRouteTierGate } from "./auth/route-tier-gate.js";
import { RotationError, rotateSecretsOnce } from "./auth/secret-rotation.js";
import { createHostServeApp, createPluginTrustCheck } from "./auth/serve-app-host.js";
import { mintSpawnToken } from "./auth/spawn-token.js";
import { admissionTrustedNetworks, effectiveTrustMode } from "./auth/trust-mode.js";
import { decideBootTrustMode } from "./auth/trust-mode-boot.js";
import {
  type CoreWsRouteScope,
  extractTicket,
  isCoreWsRouteScope,
  mintBridgeTicket,
  routeScopeForUrl,
  setPluginScopeResolver,
  type WsRouteScope,
  WsTicketStore,
} from "./auth/ws-ticket.js";
import { createWsUpgradeRejectLogger } from "./auth/ws-upgrade-reject-log.js";
import {
  buildDispatchReloadContext,
  forceKillSession,
  type ReloadHostContext,
  routeReloadPrompt,
} from "./browser-handlers/session-action-handler.js";
import { runLifecycleAction } from "./browser-handlers/session-lifecycle.js";
import { sendPromptExplainingBtwRefusal } from "./btw-gate.js";
import { buildPluginSendPrompt } from "./build-plugin-send-prompt.js";
import { createCommitDraftRelay } from "./commit-draft-relay.js";
import { readRawConfig, seedWindowsSourceSettings, writeConfigPartial } from "./config-api.js";
import {
  getResolvedPreviewOrigins,
  liveAcceptLanRequests,
  liveAllowedHosts,
  liveCorsAllowedOrigins,
  liveCorsAllowZrokWildcard,
  liveHostGateMode,
  livePreviewExposureOverride,
  livePublicBaseUrls,
  liveRequireLocalProof,
  liveTrustedNetworks,
  rawConfigHasHostGateMode,
  setPreviewOriginsRuntime,
} from "./config-snapshot.js";
// pending-load-manager removed — server loads sessions directly via DirectoryService
import { createDirectoryService, type DirectoryService } from "./directory-service.js";
import { createEmbedLifecycleController } from "./embed-lifecycle/embed-lifecycle-controller.js";
import { createPluginSessionCloseApi, createSessionCloserRegistry } from "./embed-lifecycle/plugin-session-close.js";
import { wireEvents } from "./event-wiring.js";
import { createFileWatchManager } from "./file-watch-manager.js";
import { ensureWorktree } from "./git-worktree/ensure-worktree.js";
import { resolveMainPath } from "./git-worktree/git-operations.js";
import { awaitInitRun, startWorktreeInit } from "./git-worktree/start-worktree-init.js";
import { createWorktreeInitConfirm } from "./git-worktree/worktree-init-confirm.js";
import { createWorktreeInitRegistry } from "./git-worktree/worktree-init-registry.js";
import {
  listPersistedTrust as listPersistedWorktreeTrust,
  listSessionTrust as listSessionWorktreeTrust,
  setSessionTrustChangedListener,
  setTrustChangedListener,
} from "./git-worktree/worktree-init-trust.js";
import { identityDisarmedWarning, isIdentityEnforced } from "./identity/activation.js";
import { buildAuthContext } from "./identity/auth-context.js";
import { type BootstrapGrants, DENY_ALL_GRANTS, decideBootstrapGrants } from "./identity/bootstrap-grants.js";
import { BreakGlass } from "./identity/break-glass.js";
import { browserLoginAuthStatus } from "./identity/browser-login-auth-status.js";
import { BrowserLoginConfigRegistry, publicLoginConfig, sanitizeBrowserLoginConfig } from "./identity/browser-login-config-registry.js";
import { dispatchResolvers } from "./identity/dispatch.js";
import { HostActions, hostResource } from "./identity/host-resources.js";
import { identityFloorAllows } from "./identity/identity-floor.js";
import { identityMe } from "./identity/identity-me.js";
import { IdentityRegistrationTracker, releaseFailedIdentityRegistrations } from "./identity/identity-registration-tracker.js";
import { createIdentityRoadGate } from "./identity/identity-road-gate.js";
import { createPluginIdentity } from "./identity/plugin-identity.js";
import { createPluginRequestPrincipal } from "./identity/plugin-request-principal.js";
import { PolicyRegistry } from "./identity/policy-registry.js";
import { registerResolverHook } from "./identity/resolver-hook.js";
import { ResolverRegistry } from "./identity/resolver-registry.js";
import { getRouteOwnerRegistry } from "./identity/route-owner-registry.js";
import { canAccessSession, isLocalOperator, markLocalOperator, sessionPrincipalOf } from "./identity/session-access.js";
import { scheduleAtExpiry } from "./identity/socket-lifetime.js";
import { authorizeRoadUpgrade } from "./identity/upgrade-gate.js";
import { registerPluginWsMessageScope } from "./identity/ws-message-scope.js";
import { createKnownServerMoves } from "./known-server-moves.js";
import { buildBrowseRootSources, resolveBrowseRoots } from "./lib/browse-roots.js";
import {
  clientBuildDiagnostic,
  clientBuildSnapshotFor,
  readServedBundledPluginIds,
  resolveStaticClientDir,
} from "./lib/client-dist.js";
import { readFileGuarded as guardedReadFile, runWithStateCaller } from "./lib/dashboard-state-guard.js";
import { createFolderHomeRegistry } from "./lib/folder-home.js";
import { collectRuleSources } from "./lib/folder-project.js";
import { resolveFramePolicyTestSeam } from "./lib/frame-policy-test-seam.js";
import { createIndexHtmlSender } from "./lib/index-html.js";
import { listKnownFolderCwds, type RouteAdmissionDeps } from "./lib/route-admission.js";
import { bootParentPid, isBootParentProvablyDead } from "./lifecycle/boot-parent-liveness.js";
import { runBoundedStartup } from "./lifecycle/bounded-startup.js";
import { exitBarrier } from "./lifecycle/credential-exit-barrier.js";
import { startEphemeralParentWatch } from "./lifecycle/ephemeral-parent-watch.js";
import { ensureInstanceId } from "./lifecycle/instance-id.js";
import {
  createLiveCapabilityHook,
  LiveCapabilityStore,
  parseCapabilityPath,
  redactCapability,
  sessionKeyOf,
} from "./live-server/live-capability.js";
import { createReservedHandler } from "./live-server/live-csp-report.js";
import { createEgressGrantRequester, createPreviewEgress, requestOriginsOf } from "./live-server/live-egress.js";
import { createPreviewExposure, wirePreviewExposure } from "./live-server/live-exposure.js";
import { liveLog } from "./live-server/live-log.js";
import { createLiveServerManager } from "./live-server/live-server-manager.js";
import { handleLiveServerUpgrade, type LiveProxyDeps, registerLiveServerProxy } from "./live-server/live-server-proxy.js";
import { createPreviewDispatch, type PreviewDispatch, previewServerFactory, routePreviewUpgrade } from "./live-server/preview-dispatch.js";
import { createPreviewObserver, type PreviewObserver } from "./live-server/preview-observe.js";
import { isPreviewShapedOriginUrl, previewLogHash } from "./live-server/preview-origin.js";
import { parsePreviewPath } from "./live-server/preview-path.js";
import { PreviewPathStore } from "./live-server/preview-path-store.js";
import { createPreviewPool, type PreviewPool } from "./live-server/preview-pool.js";
import { createPreviewPreflight } from "./live-server/preview-preflight.js";
import { hasTier5Viewer, stampPreviewViewer } from "./live-server/preview-viewers.js";
import { createPreviewWsRegistry } from "./live-server/preview-ws-registry.js";
import { startEventLoopSampler } from "./metrics/eventloop-sampler.js";
import { createEventLoopSpikeMetrics } from "./metrics/eventloop-spike-metrics.js";
import { createHydrationMetrics } from "./metrics/hydration-metrics.js";
import { setModelAliases } from "./model-aliases.js";
import { createModelProxyAuthGate } from "./model-proxy/auth-gate.js";
import { configurePackageModelRefresh } from "./model-proxy/package-model-refresh.js";
import { packageProviderIds, watchSessionPackageProviders } from "./model-proxy/package-provider-ids.js";
import {
  getPackageProviderLoader,
  startPackageProviderLoad,
} from "./model-proxy/package-provider-loader.js";
import { getModelRegistry, getStreamSimpleFn, refreshModelRegistry } from "./model-proxy/registry-singleton.js";
import { getServerModelRuntime, setSharedModelsIds } from "./model-proxy/server-model-runtime.js";
import { callPiAiStreamSimple } from "./model-proxy/streamer.js";
import { currentGlobalWorkflowSignature } from "./openspec/global-signature.js";
import { createOpenSpecGroupStore, joinGroupIdsToOpenSpecData } from "./openspec/openspec-group-store.js";
import { fetchPackageMeta } from "./package/npm-search-proxy.js";
import { logPackageHealthAtBoot } from "./package/package-health-scanner.js";
import { type OperationResult, PackageManagerWrapper } from "./package/package-manager-wrapper.js";
import { buildPluginBridgeDoctorCheck } from "./package/plugin-bridge-doctor.js";
import { setProbeSelfPort } from "./package/provider-probe.js";
import { type BrowserGateway, createBrowserGateway } from "./pairing/browser-gateway.js";
import { createDeviceTokenServices } from "./pairing/device-token-services.js";
import { createRequestAccessAvailable, type KnockPeerDeps } from "./pairing/knock-admission.js";
import { PairedDeviceRegistry } from "./pairing/paired-devices.js";
import { PairingManager, wirePendingHint } from "./pairing/pairing.js";
import { stampSocketLocality } from "./pairing/socket-locality.js";
import { closeDeviceSockets, sweepRevokedSockets, type TieredSocket } from "./pairing/ws-tier-gate.js";
import { buildSelfServer, wirePeerServers } from "./peer-servers.js";
import { createPendingArchiveIntentRegistry } from "./pending/pending-archive-intent-registry.js";
import { createPendingAttachRegistry } from "./pending/pending-attach-registry.js";
import { createPendingClientCorrelations } from "./pending/pending-client-correlations.js";
import { createPendingForkRegistry } from "./pending/pending-fork-registry.js";
import { createPendingInitialPromptRegistry, type PendingInitialPromptRegistry } from "./pending/pending-initial-prompt-registry.js";
import { createPendingPluginRefRegistry } from "./pending/pending-plugin-ref-registry.js";
import { createPendingPrincipalOwnerRegistry } from "./pending/pending-principal-owner-registry.js";
import { createPendingPromptAcks } from "./pending/pending-prompt-acks.js";
import { createPendingResumeIntentRegistry } from "./pending/pending-resume-intent-registry.js";
import { createPendingWorktreeBaseRegistry } from "./pending/pending-worktree-base-registry.js";
import { recordExitIntent, resolveExitIntent, resolveExitRecord, stampBootStart } from "./persistence/boot-state.js";
import { createMemoryEventStore, DEFAULT_MAX_EVENT_DATA_SIZE, DEFAULT_MAX_STRING_SIZE, type EventStore } from "./persistence/memory-event-store.js";
import { createMetaPersistence } from "./persistence/meta-persistence.js";
import { migrateCustomEntryFallbackOverrides } from "./persistence/migrate-custom-entry-fallback.js";
import { needsMigration, runMigration } from "./persistence/migrate-persistence.js";
import { createPreferencesStore } from "./persistence/preferences-store.js";
import { startServerLogRotation } from "./persistence/server-log-rotation.js";
import { CONTENTION_RATE_LIMIT } from "./pi/bridge-contention.js";
import { loadHostProjectTrustService } from "./pi/host-project-trust.js";
import { PiCoreChecker } from "./pi/pi-core-checker.js";
import { PiCoreUpdater } from "./pi/pi-core-updater.js";
import { createPiGateway, type GatewayConn } from "./pi/pi-gateway.js";
import { readPiPackageVersion } from "./pi/pi-package-dir.js";
import { listGlobalSkills } from "./pi/pi-resource-scanner.js";
import { createPiDefaultRemirror, seedOnFirstAtProvider, setActivePiDefaultRemirror } from "./pi-default-remirror.js";
import { createPluginEventAppender } from "./plugin-append-event.js";
import { createPackageCompletionHandler, createPluginDiscoveryWiring, type PluginDiscoveryWiring } from "./plugin-discovery-wiring.js";
import { getReplayEntryTypes, recordRejectedPluginAction, setReplayEntryTypesProvider } from "./plugin-entry-stats.js";
import * as pluginEventSeam from "./plugin-event-seam.js";
import { pluginIntentCache } from "./plugin-intent-cache.js";
import { createHostLocalRequest, HOST_LOCAL_REQUEST_KEY } from "./plugin-local-request.js";
import { buildPluginOwnership, createPluginOwnership } from "./plugin-ownership.js";
import { getPluginPolicyRegistry } from "./plugin-policy-registry.js";
import { createPluginRequestLane } from "./plugin-request-lane.js";
import { getRuntimeClientRegistry, installRuntimeClientRegistry, logRuntimeAdmissions } from "./plugin-runtime-clients.js";
import { configureProjectSeed, resolveAutoSeedEnabled, sweepKnownProjects } from "./project-seed.js";
import { createPushService, type PushService } from "./push/push-service.js";
import { completeBrief, resolveBriefModel } from "./questions/brief-runtime.js";
import type { SessionPresence } from "./questions/question-files.js";
import { registerQuestionRoutes } from "./questions/question-routes.js";
import { createQuestionStack, persistedPresence } from "./questions/question-stack.js";
import { registerAccessPromptRoutes } from "./routes/access-prompt-routes.js";
import { registerAccessRoutes } from "./routes/access-routes.js";
import { registerAcmeRoutes } from "./routes/acme-routes.js";
import { registerAcpRoutes } from "./routes/acp-routes.js";
import { registerAddonsRoutes } from "./routes/addons-routes.js";
import { registerAgentEventStreamRoutes } from "./routes/agent-event-stream-routes.js";
import { registerAttachmentRoutes } from "./routes/attachment-routes.js";
import { registerCanvasTypesRoutes } from "./routes/canvas-types-routes.js";
import { registerCspViolationRoutes } from "./routes/csp-violations-routes.js";
import { registerCustomEventGroupsRoutes } from "./routes/custom-event-groups-routes.js";
import { registerDoctorRoutes } from "./routes/doctor-routes.js";
import { denialBody, gateFilePath, registerFileRoutes } from "./routes/file-routes.js";
import { registerFolderHomeRoutes } from "./routes/folder-home-routes.js";
import { registerFolderProjectRoutes } from "./routes/folder-project-routes.js";
import { registerFramePolicyRoutes } from "./routes/frame-policy-routes.js";
import { registerGitRoutes } from "./routes/git-routes.js";
import { registerGrepRoutes } from "./routes/grep-routes.js";
import { registerHostGateRoutes } from "./routes/host-gate-routes.js";
import { registerKnownServersRoutes } from "./routes/known-servers-routes.js";
import { registerLiveServerRoutes } from "./routes/live-server-routes.js";
import { registerLocalProofRoutes } from "./routes/local-proof-routes.js";
import { registerManifestRoute } from "./routes/manifest-route.js";
import { registerMermaidRepairRoutes } from "./routes/mermaid-repair-routes.js";
import { registerModelProxyApiKeyRoutes } from "./routes/model-proxy-api-key-routes.js";
import { registerModelProxyDiagnosticsRoutes } from "./routes/model-proxy-diagnostics-routes.js";
import { registerModelProxyRefreshRoutes } from "./routes/model-proxy-refresh-routes.js";
import { registerModelProxyRoutes } from "./routes/model-proxy-routes.js";
import { registerModelsIntrospectionRoute } from "./routes/models-introspection-routes.js";
import { registerNavIntentRoutes } from "./routes/nav-intent-routes.js";
import { registerNodeRuntimeRoutes } from "./routes/node-runtime-routes.js";
import { registerOpenSpecGroupRoutes } from "./routes/openspec-group-routes.js";
import { registerOpenSpecRoutes } from "./routes/openspec-routes.js";
import { registerPackageHealthRoutes } from "./routes/package-health-routes.js";
import { registerPackageProvidersRoutes } from "./routes/package-providers-routes.js";
import { registerPackageRoutes } from "./routes/package-routes.js";
import { PUBLIC_PAIRING_PREFIXES, registerPairingRoutes } from "./routes/pairing-routes.js";
import { registerPiChangelogRoutes } from "./routes/pi-changelog-routes.js";
import { registerPiCoreRoutes } from "./routes/pi-core-routes.js";
import { registerPiRetryRoutes } from "./routes/pi-retry-routes.js";
import { registerPiRuntimeRoutes } from "./routes/pi-runtime-routes.js";
import { registerPiSettingsRoutes } from "./routes/pi-settings-routes.js";
import { registerPiTrustQueryRoutes } from "./routes/pi-trust-query-routes.js";
import { registerPipelineTrustRoutes } from "./routes/pipeline-trust-routes.js";
import { onPluginsDisabled, registerPluginActivationRoutes, setPluginsEnabled } from "./routes/plugin-activation-routes.js";
import { registerPluginConfigRoutes } from "./routes/plugin-config-routes.js";
import { registerPluginRuntimeClientRoutes } from "./routes/plugin-runtime-client-routes.js";
import { registerPreferencesAutoNameRoutes } from "./routes/preferences-auto-name-routes.js";
import { registerPreferencesClaudeCompatRoutes } from "./routes/preferences-claude-compat-routes.js";
import { registerPreferencesDisplayRoutes } from "./routes/preferences-display-routes.js";
import { registerPreferencesWorktreeInitRoutes } from "./routes/preferences-worktree-init-routes.js";
import { registerProviderAuthRoutes } from "./routes/provider-auth-routes.js";
import { registerProviderOverrideRoutes } from "./routes/provider-override-routes.js";
import { registerProviderRoutes } from "./routes/provider-routes.js";
import { registerPushRoutes } from "./routes/push-routes.js";
import { invalidateRecommendedCache, registerRecommendedRoutes } from "./routes/recommended-routes.js";
import { registerResourceActivationRoutes } from "./routes/resource-activation-routes.js";
import { registerRuntimeRoutes } from "./routes/runtime-routes.js";
import { registerSessionRoutes, type ToolResultStats } from "./routes/session-routes.js";
import { registerSystemRoutes } from "./routes/system-routes.js";
import { registerTlsRoutes } from "./routes/tls-routes.js";
import { registerToolRoutes } from "./routes/tool-routes.js";
import { registerUserRoutes } from "./routes/user-routes.js";
import {
  classifyReload,
  type DispatchReloadOptions,
  dispatchReload as dispatchReloadRaw,
  reloadTargetSessionIds,
} from "./rpc-keeper/dispatch-reload.js";
import type { KeeperLogSweepResult } from "./rpc-keeper/keeper-manager.js";
import { activeExtensionFromEnv, createExtensionReloadGuard } from "./runtime-overlay/extension-reload.js";
import { createPackageDrainReload } from "./runtime-overlay/package-drain-reload.js";
import { buildRuntimeDoctorCheck, bundledFallbackIntact } from "./runtime-overlay/runtime-doctor.js";
import { buildRuntimeHealth, type RuntimeHealth } from "./runtime-overlay/runtime-health.js";
import { createStagerDeps, runtimeReleaseFeeds } from "./runtime-overlay/runtime-io.js";
import { stageRuntime } from "./runtime-overlay/runtime-stager.js";
import { RuntimeUpdateChecker } from "./runtime-overlay/runtime-update-checker.js";
import { startServerHeapTelemetry } from "./server-heap-telemetry.js";
import { defaultCommandRunner } from "./services/command-runner.js";
import { servicesPaths } from "./services/paths.js";
import { registerServiceRoutes } from "./services/routes.js";
import { ServiceManager } from "./services/service-manager.js";
import { createArchiveSweeper } from "./session/archive-sweeper.js";
import { startContextWindowSettlePass } from "./session/context-window-settle.js";
import { CustomEventGroupMatcher } from "./session/custom-event-group-matcher.js";
import { CustomEventGroupResolver } from "./session/custom-event-group-resolver.js";
import { deriveEndedAt } from "./session/derive-ended-at.js";
import { createReplayState } from "./session/hydration-state.js";
import { createInFlightToolCalls } from "./session/in-flight-tool-calls.js";
import { createMemorySessionManager, type SessionManager } from "./session/memory-session-manager.js";
import { systemRenameUpdates } from "./session/name-provenance.js";
import { applyPluginRef } from "./session/plugin-refs.js";
import { applyReattachPolicy } from "./session/reattach-placement.js";
import { reconcileSessionOrder } from "./session/reconcile-session-order.js";
import { createRemoteTranscriptStore } from "./session/remote-transcript-store.js";
import { resolveOrderKey } from "./session/resolve-order-key.js";
import { registerSessionApi } from "./session/session-api.js";
import { createSessionArchive } from "./session/session-archive.js";
import { discoverAndBroadcastSessions } from "./session/session-bootstrap.js";
import { createSessionOrderManager, type SessionOrderManager } from "./session/session-order-manager.js";
import { originOf } from "./session/session-origin.js";
import { bootScanAllSessions } from "./session/session-scanner.js";
import { sessionToMeta } from "./session/session-to-meta.js";
import { createAbortSpawnedRun } from "./spawn-process/abort-spawned-run.js";
import { setLocalAcpHost, spawnAcpSession, validatePluginAcpSpawn } from "./spawn-process/acp-spawn.js";
import { CwdPolicyRegistry } from "./spawn-process/cwd-policy.js";
import { keeperOptsFromSpawnResult } from "./spawn-process/headless-pid-registry.js";
import { createIdleTimer } from "./spawn-process/idle-timer.js";
import { createPluginSpawnHook } from "./spawn-process/plugin-spawn-worktree.js";
import { getKeeperManager, setCwdPolicyRegistry, spawnPiSession } from "./spawn-process/process-manager.js";
import { removePid, writePid } from "./spawn-process/server-pid.js";
import { createSessionTerminator } from "./spawn-process/session-terminator.js";
import { registerSpawnEnvContributorForPlugin, setSpawnEnvPluginEnabledCheck } from "./spawn-process/spawn-env-contributors.js";
import { armSpawnWatchdog } from "./spawn-process/spawn-register-watchdog.js";
import { createSudoCredentialRelay } from "./sudo-credential/relay.js";
import { createCliSignInRelay } from "./cli-sign-in/relay.js";
import { createTerminalGateway } from "./terminal/terminal-gateway.js";
import { createTerminalManager, deriveTranscriptCapBytes } from "./terminal/terminal-manager.js";
import { createAcmeCredentials } from "./tls/sources/acme/credentials.js";
import { acmeGc } from "./tls/sources/acme/gc.js";
import { configureAcmeRuntime } from "./tls/sources/acme/runtime.js";
import { onTlsBridgeSwitchChanged, routeBridgeUpgrade } from "./tls/tls-bridge-route.js";
import {
  MAIN_CONNECTION_TIMEOUT_MS,
  MAIN_KEEP_ALIVE_TIMEOUT_MS,
  TlsListener,
} from "./tls/tls-listener.js";
import { cleanupStaleZrok, createTunnel, deleteTunnel, detectZrokBinary, ensureReservedName, getTunnelUrl, liveTunnelOrigins, scavengeOrphanZrokProcesses } from "./tunnel/tunnel.js";
import { collectEndpoints } from "./tunnel/tunnel-endpoints.js";
import { startTunnelWatchdog, stopTunnelWatchdog } from "./tunnel/tunnel-watchdog.js";
import { startDeviceExpirySweep } from "./vault/device-expiry-sweep.js";
import { createVaultDeliveryHub } from "./vault/vault-delivery-hub.js";
import { createVaultImport, defaultKnownLocations } from "./vault/vault-import.js";
import { createPluginVaultReader } from "./vault/vault-plugin-read.js";
import { createVaultProjects } from "./vault/vault-projects.js";
import { createVaultManageGuard, registerVaultRoutes } from "./vault/vault-routes.js";
import { createVaultStore } from "./vault/vault-store.js";
import { createWatchFilesHandler, type WatchFilesMessage } from "./watch-files-handler.js";
import { getWelcomeDir, isFirstPartyWelcome, isWelcomeDir, syncShippedWelcome } from "./welcome/welcome-seed.js";

export interface ServerConfig {
  /**
   * Test seam for the credential data key (key file env, stub keychain, log sink, home dir).
   * Production leaves it unset: `initCredentialKey()` then reads `process.env` and the real home.
   * See change: encrypt-credentials-at-rest (D4, D9).
   */
  credentialKey?: InitCredentialKeyOptions;
  port: number;
  piPort: number;
  /**
   * Host/interface the HTTP server and pi gateway bind to. Resolved by
   * `buildConfig()` through `--host` → `PI_DASHBOARD_HOST` → `config.bindHost`
   * → `"127.0.0.1"`. Governs both primary listeners; the model-proxy second
   * port stays loopback. See change: configurable-bind-host.
   */
  host: string;
  /**
   * The raw `--host` flag, or `null`. Retained so `pendingBindHost` can
   * re-resolve the full chain against the current config — a flag wins on the
   * next start too. See change: warn-unreachable-trusted-networks.
   */
  hostFlag?: string | null;
  /**
   * Bind the gateway's TCP listener. Defaults to the `PI_GATEWAY_TCP` opt-in;
   * the POSIX default is socket-only (D10, task 8.1). Explicit here so a test
   * server can exercise the TCP path without mutating process env.
   */
  gatewayTcp?: boolean;
  dev: boolean;
  autoShutdown: boolean;
  shutdownIdleSeconds: number;
  /**
   * Ephemeral mode — explicit `--ephemeral` opt-in ONLY (never an env var,
   * never inferred from a temp HOME / loopback bind / port; D5, task 5.1).
   * When on, the server exits through the graceful-stop path once its boot
   * parent is PROVEN absent (ESRCH / Windows Tier-2; D6), so an isolated
   * verification server reclaims its ports instead of leaking. Standalone
   * and Electron-hosted servers are excluded by construction: nothing passes
   * the flag for them. See change: fix-autostart-discovery-precedence (D5).
   */
  ephemeral?: boolean;
  tunnel: boolean;
  /** v2 reserved NAME sourced from `tunnel.zrok.reservedName`. */
  tunnelReservedName?: string;
  /** v2 persistence opt-in sourced from `tunnel.zrok.persistent`. */
  tunnelPersistent?: boolean;
  tunnelWatchdog?: {
    enabled: boolean;
    intervalMs: number;
    failureThreshold: number;
    probeTimeoutMs: number;
  };
  /**
   * The whole normalized `tunnel` block. Carried so the readiness board and the
   * concurrency resolver can read per-provider `enabled`/`mode` and zerotier's
   * `networkId` without re-loading config on every poll tick.
   * See change: add-zrok-custom-reserved-name.
   */
  tunnelConfig?: DashboardConfig["tunnel"];
  authConfig?: AuthConfig;
  /** Override WS ping interval for pi-gateway (ms). Default 60000. Set 0 to disable. */
  pingInterval?: number;
  /** Memory limit overrides from config */
  maxEventsPerSession?: number;
  maxStringFieldSize?: number;
  /**
   * The whole `memoryLimits` block. Carried (like `maxReplayEvents`) so the
   * byte budgets and the resident-session count thread from config without
   * re-loading. Absent → each `createMemoryEventStore` default applies.
   * See change: bound-event-store-by-bytes (D6/D8, task 5.1).
   */
  memoryLimits?: import("@blackbelt-technology/pi-dashboard-shared/memory-limits.js").MemoryLimitsConfig;
  /** Override the event-store per-event data byte ceiling. Default DEFAULT_MAX_EVENT_DATA_SIZE. */
  maxEventDataSize?: number;
  maxWsBufferBytes?: number;
  /** Max events replayed on a FULL-stream browser subscribe (0 = unlimited).
   *  See change: lazy-load-session-history. */
  maxReplayEvents?: number;
  /** Shape of the replay window when one applies (`head-tail` | `tail-only`).
   *  Absent → `head-tail`. See change: add-tail-only-replay-window (D1). */
  replayWindowMode?: import("@blackbelt-technology/pi-dashboard-shared/memory-limits.js").ReplayWindowMode;
  /**
   * Test seam: shorten the bridge replay fallback exits and the keepalive sent
   * to subscribers waiting on a replay (defaults 5 s idle / 60 s cap / 10 s).
   * See change: fix-large-session-resume-replay (D2).
   */
  replayTimings?: { idleMs?: number; capMs?: number; keepaliveMs?: number };
  /** OpenSpec polling config (interval, concurrency, change detection, jitter) */
  openspec?: import("@blackbelt-technology/pi-dashboard-shared/config.js").OpenSpecPollConfig;
  /** Push notifications. Absent or `enabled !== true` means disabled (no dispatcher,
   *  no VAPID keys). See change: add-server-push-notifications. */
  push?: import("@blackbelt-technology/pi-dashboard-shared/config.js").PushConfig;
  /** Session behavior — hydration worker offload toggle.
   *  See change: offload-session-events-load-to-worker. */
  sessions?: import("@blackbelt-technology/pi-dashboard-shared/config.js").SessionsConfig;
  /** Reattach-placement policy applied when a bridge re-registers after
   *  a dashboard restart. Defaults to `"always"`.
   *  See change: reattach-move-to-front. */
  reattachPlacement?: import("@blackbelt-technology/pi-dashboard-shared/config.js").ReattachPlacement;
  /** Gate: move completed/ended sessions to front of their tier. Default false.
   *  See change: simplify-session-card-ordering. */
  completedFirst?: boolean;
  /** Gate: move ask_user sessions to front of active tier. Default false.
   *  See change: simplify-session-card-ordering. */
  questionFirst?: boolean;
  /** Merged trusted networks from config */
  resolvedTrustedNetworks?: string[];
  /** CORS allowed origins from config */
  corsAllowedOrigins?: string[];
  /**
   * @internal Test/observability only: invoked for every route as Fastify
   * registers it (before `listen`), so the MCP manifest completeness test can
   * enumerate the route set R exactly as it boots. Additive; no runtime effect.
   * See change: expand-mcp-tiered-surface (D6).
   */
  onRoute?: (route: { method: string | string[]; url: string }) => void;
}

export interface DashboardServer {
  /**
   * Boot the server. Always tears down already-opened listeners when a startup
   * step fails. Pass `deadlineMs` to ALSO bound a startup that never settles —
   * `cli.ts` does, for the standalone process. In-process callers own the
   * lifetime themselves and default to no deadline.
   */
  start(opts?: { deadlineMs?: number | null }): Promise<void>;
  /**
   * @internal The raw startup body. `start()` wraps it in `runBoundedStartup`
   * so a step that throws or hangs after `piGateway.start()` cannot leave the
   * process resident holding the gateway port.
   * See change: fix-worktree-server-autostart-leak.
   */
  _startCore(): Promise<void>;
  stop(opts?: { exitIntent?: ExitIntent }): Promise<void>;
  /**
   * Flush pending session-metadata + preference writes WITHOUT tearing the
   * server down. Used by the signal handler, where the process is about to
   * die anyway and a full `stop()` (which SIGTERMs every spawned pi) would be
   * the wrong teardown. See change: fix-recovery-exit-intent (D4).
   */
  flush(): void;
  sessionManager: SessionManager;
  eventStore: EventStore;
  browserGateway: BrowserGateway;
  /** Resolved HTTP port after start() (useful for port:0 in tests). Returns null if not listening. */
  httpPort(): number | null;
  /** @internal Tests only: `fastify.inject` on the wired app, so a test can present a non-loopback peer (`remoteAddress`). See change: surface-network-denial-on-health. */
  inject: FastifyInstance["inject"];
  /** The optional TLS listener (off by default). See change: add-tailscale-cert-tls. */
  readonly tls: TlsListener;
  /** Resolved pi gateway port after start(). Returns null if not listening. */
  piPort(): number | null;
  /**
   * Legacy cwd-FIFO counter map for in-process tests that need to
   * exercise the source-stamp fallback path without spinning a real
   * spawn. Not part of the public API — do not depend on this from
   * production code.
   * See change: fix-dashboard-spawn-correlation-by-token.
   */
  pendingDashboardSpawns: Map<string, number>;
  /**
   * Pending initial-prompt intents per cwd. Exposed for in-process tests that
   * pin register-time ordering (preferences snapshot before `send_prompt`).
   * Not part of the public API — do not depend on this from production code.
   * See change: retire-anthropic-messages-bridge.
   */
  pendingInitialPromptRegistry: PendingInitialPromptRegistry;
  /**
   * In-process OpenSpec poll cache + discovery service. Exposed for tests
   * that need to stub `getOpenSpecData` (e.g. the deleted-proposal bypass).
   * Not part of the public API.
   * See change: replace-proposal-dialog-with-race-handling.
   */
  directoryService: DirectoryService;
  /**
   * Per-cwd session order manager. Exposed for in-process tests that assert
   * order-key placement/re-keying. Not part of the public API.
   * See change: fix-worktree-spawn-placeholder-and-ordering.
   */
  sessionOrderManager: SessionOrderManager;
}


/**
 * pi-coding-agent version as resolved by the tool registry (the install the
 * server loads). Cached. See changes: electron-runtime-overlay-updates,
 * package-registered-provider-loading.
 */
let piVersionCache: string | null | undefined;
function resolvedPiVersion(): string | undefined {
  if (piVersionCache === undefined) piVersionCache = readPiPackageVersion() ?? null;
  return piVersionCache ?? undefined;
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: legacy server wiring, grandfathered; decompose in a dedicated refactor, not piecemeal
/** Plugin frames that are NOT domain events: replay-cached UI intents and settings echoes. */
const NON_DOMAIN_PLUGIN_FRAMES: ReadonlySet<string> = new Set(["plugin_intents", "plugin_config_update"]);

/**
 * "Also trust this folder in pi": stored with the entry an allow-always just wrote
 * (filesystem → persisted grant; cwd → pin). Best-effort — the grant itself already
 * stands. See change: mirror-dashboard-trust-to-pi.
 */
function storePiTrustChoiceOfVerdict(
  mirror: ReturnType<typeof createPiTrustMirrorService>,
  msg: { verdict: string; plane: string; subject: string; piTrust?: boolean },
): void {
  if (msg.verdict !== "allow-always" || typeof msg.piTrust !== "boolean") return;
  const kind = msg.plane === "filesystem" ? "accessGrants" : msg.plane === "cwd" ? "pinned" : null;
  if (!kind) return;
  try {
    mirror.setChoice(kind, msg.subject, msg.piTrust);
    mirror.refresh();
  } catch (err) {
    console.warn(`[pi-trust-mirror] could not store the pi-trust choice: ${(err as Error)?.message}`);
  }
}

export async function createServer(config: ServerConfig): Promise<DashboardServer> {
  // Decide the network trust mode ONCE, before any hook is installed and before
  // the server listens (so no operator write can race it). Never re-derived
  // from the list afterwards. See change: retire-trusted-networks-bypass (D2).
  decideBootTrustMode();
  // The exit barrier is a module singleton: a new server must never inherit a
  // gate closed by a previous create/stop cycle in this process (tests, embeds).
  // Cycles are strictly sequential. See change: settle-server-credential-writes-on-exit.
  exitBarrier.reopen();
  // One-shot rotation of the local token + auth secret that a bare-loopback caller
  // may already have read through the `~/.pi` anchor. Must precede every read of
  // either value (the token below, `config.authConfig.secret`). Failure is closed:
  // exit 1 before listening. See change: close-container-loopback-impersonation (D11).
  try {
    const rotation = await rotateSecretsOnce();
    if (rotation.rotated) {
      console.log("[rotation] local token and auth secret rotated once; existing sessions and proof cookies are invalidated");
      if (rotation.newSecret && config.authConfig) config.authConfig.secret = rotation.newSecret;
    }
  } catch (err) {
    if (err instanceof RotationError) {
      console.error(err.describe());
      process.exit(1);
    }
    throw err;
  }
  // Resolve the credential data key BEFORE anything builds or reads a credential store
  // (vault, ACME runtime, plugin load) and before `listen`, then migrate plaintext
  // credential files to envelopes. One 10 s total deadline bounds init; a keychain failure
  // only leaves the stores locked, it never stops the server from booting. Neither call throws.
  // See change: encrypt-credentials-at-rest (D4, D7, D11).
  await initCredentialKey(config.credentialKey);
  await migrateCredentialFiles({ home: config.credentialKey?.homeDir, log: config.credentialKey?.log });
  // Ensure bridge extension is registered in pi's global settings
  // (needed for bundled installs where pi can't discover it from package.json)
  //
  // __serverDir = <repo>/packages/server/src
  // baseDir MUST be <repo>/ so findBundledExtension resolves
  // <repo>/packages/extension. Three levels up, not two.
  const __serverDir = path.dirname(fileURLToPath(import.meta.url));
  // Under Electron the active runtime's extension dir is authoritative (D8):
  // the same path Electron registered before spawning; for an overlay the
  // sibling search below cannot find `node_modules/@…/pi-dashboard-extension`.
  // See change: electron-runtime-overlay-updates.
  const activeExtension = activeExtensionFromEnv();
  if (process.env.PI_DASHBOARD_EXTENSION_DIR && !activeExtension) {
    console.warn(`[runtime-overlay] ignoring PI_DASHBOARD_EXTENSION_DIR=${process.env.PI_DASHBOARD_EXTENSION_DIR} (not an Electron-started dashboard extension)`);
  }
  const extPath = activeExtension?.dir ?? findBundledExtension(path.resolve(__serverDir, "..", "..", ".."));
  if (extPath) {
    registerBridgeExtension(extPath);
    console.log(`[dashboard] Bridge extension registered: ${extPath}`);
  } else {
    console.warn(`[dashboard] Bridge extension NOT found (searched from ${__serverDir}). ` +
      `Sessions will spawn but never connect to the gateway. ` +
      `Manually add the extension path to ~/.pi/agent/settings.json packages[] as a workaround.`);
  }

  // Seed Windows git/bash source from config so spawn-env augmentation
  // (ToolResolver.buildSpawnEnv + PTY) picks bundled vs host correctly.
  // No-op on macOS/Linux. See change: embed-git-bash-on-windows.
  seedWindowsSourceSettings();

  // Run migration from sessions.json + state.json if needed
  if (needsMigration()) {
    const migResult = runMigration();
    console.log(`[dashboard] Migration complete: ${migResult.sessionsWritten} sessions, ${migResult.hiddenApplied} hidden applied, ${migResult.hiddenOrphaned} orphaned, renamed: ${migResult.oldFilesRenamed.join(", ")}`);
  }
  // One-shot customEntryFallback → customEventGroups.other migration over
  // per-session overrides (design D7). Idempotent; the global-prefs half
  // runs at preferences-store load. See change: add-custom-event-group-filters.
  const customEventGroupsStore = new CustomEventGroupsStore();
  const customEventGroupMatcher = new CustomEventGroupMatcher();
  const customEventGroupResolver = new CustomEventGroupResolver(
    customEventGroupsStore.list(),
    customEventGroupMatcher,
    // Plugin-declared entry types are never grouped. See change: update-flows-plugin (D3).
    { isPluginEntryType: (t) => getReplayEntryTypes().hidden.includes(t) },
  );

  migrateCustomEntryFallbackOverrides(undefined, undefined, Object.fromEntries(
    customEventGroupsStore.definitions().map((g) => [g.id, g.default]),
  ));

  // Custom event groups (add-custom-event-group-filters): one store per
  // process (restart-to-apply, design D6); the resolver owns the memo +
  // quarantine over the matcher's worker thread (design D3).

  // Copy the shipped welcome tutorial into ~/.pi/dashboard/welcome (version-gated, atomic) BEFORE the
  // store loads, so the one-time welcome pin sees the directory. No-op without a built tutorial.
  // See change: add-welcome-tutorial.
  syncShippedWelcome();
  const preferencesStore = createPreferencesStore(undefined, {
    welcomeDir: getWelcomeDir(),
    // A getter: plugin groups merge after this store exists (before `listen`).
    // See change: externalize-flows-and-subagents (D4).
    customEventGroupDefaults: () =>
      Object.fromEntries(customEventGroupsStore.definitions().map((g) => [g.id, g.default])),
    // One-time compat-switch seed for upgraders with an anthropic sign-in.
    // See change: seed-claude-compat-on-upgrade (design D2).
    hasAnthropicCredential,
  });
  // Single cwd-policy registry (Part B — host-cwd-policy). Recognized workspace
  // roots = pinned directories + every folder in a folder-workspace, evaluated
  // lazily so a freshly pinned dir is honored without a rebuild. Wired into BOTH
  // the spawn funnel (below) and every plugin context (createServerPluginContext
  // deps) so no path observes a divergent registry. See change: add-plugin-spawn-scope.
  const cwdPolicyRegistry = new CwdPolicyRegistry({
    recognizedRoots: () => [
      ...preferencesStore.getPinnedDirectories(),
      ...preferencesStore.getWorkspaces().flatMap((w) => w.folders),
    ],
  });
  setCwdPolicyRegistry(cwdPolicyRegistry);
  // Auto-seed pi project defaults (change: auto-seed-project-defaults). The
  // boot sweep covers folders the dashboard ALREADY knows about — pinned dirs +
  // workspace folders, the same set `recognizedRoots` spans; folders learned
  // later are covered by the pin handler and bridge registration. Each dir is
  // deferred onto its own tick, so a large pin list never stalls startup.
  configureProjectSeed(resolveAutoSeedEnabled(loadConfig(), CONFIG_FILE));
  sweepKnownProjects([
    ...preferencesStore.getPinnedDirectories(),
    ...preferencesStore.getWorkspaces().flatMap((w) => w.folders),
  ]);
  // Server identity + device pairing (D2/D5/D6). Additive; independent of OAuth.
  const serverIdentity = ensureServerIdentity();
  const pairedDeviceRegistry = new PairedDeviceRegistry();
  const wsTicketStore = new WsTicketStore();
  // Principal-resolver registry (identity plane, D4). Trust list is
  // operator-controlled; the bundled `keycloak-resolver` is always trusted.
  // Empty + unconfigured ⇒ inert ⇒ behavior identical to pre-change.
  const resolverRegistry = new ResolverRegistry(loadConfig().identity.trustedResolverPlugins);
  // Browser login descriptor seam (D16): a trusted resolver plugin publishes
  // `{ issuer, clientId }` here; `GET /api/identity/login-config` relays it so
  // core advertises login without importing anything provider-specific (I1).
  const browserLoginConfigRegistry = new BrowserLoginConfigRegistry();
  // Self-lockout guard (D21): the plane enforces only when FULLY configured
  // (resolver + login provider, no D8/D9 conflict); anything less ⇒ inert.
  // Decided ONCE, pre-listen, after plugins load and failed registrations are
  // released (see the readiness block), then latched: runtime plugin changes
  // take effect on restart, so no road ever sees a mixed state.
  let identityArmed = false;
  const identityEnforced = () => identityArmed;
  // A plugin whose activation fails must not leave identity registrations live;
  // after arming, registrations are frozen (runtime changes apply on restart).
  const identityRegistrations = new IdentityRegistrationTracker((id) =>
    console.warn(`[identity] plugin '${id}' tried to unregister an identity registration after startup; ignored until restart`),
  );
  const refuseLateIdentityRegistration = (id: string, what: string): boolean => {
    if (!identityRegistrations.frozen) return false;
    console.warn(`[identity] plugin '${id}' registered a ${what} after startup; ignored until restart`);
    return true;
  };
  // D8 keys on whether the legacy cookie plugin actually MOUNTED (≥1 provider
  // resolved), not on config keys — set where the auth plugin is registered.
  let legacyConnectorsActive = false;
  // Host access policy registry (D9): one optional policy from the configured
  // `trustedPolicyPlugin`, bounded + fail-closed. Governs only non-session
  // roads. A deny emits a structured audit line (no token/secret material).
  const policyRegistry = new PolicyRegistry({
    trustedPolicyPlugin: loadConfig().identity.trustedPolicyPlugin,
    timeoutMs: loadConfig().identity.policyTimeoutMs,
    audit: (e) =>
      console.warn(
        `[identity] host access policy denied action=${e.action} resource=${e.resource.kind} reason=${e.reason} principal=${e.principal.iss}#${e.principal.sub}`,
      ),
  });
  // Local-IPC allowlist token (D10, narrowed): affirmative genuine-local trust
  // for same-host process callers, independent of the forgeable loopback IP.
  const localToken = ensureLocalToken();
  // Endpoint-bound proof of possession, verified ONCE per request at the listener
  // edge; every exemption site reads the stamped verdict via `hasLocalCredential`.
  // `acceptLegacyToken` keeps the deprecated raw `X-Pi-Local-Token` admitted
  // until the 1.0.0 horizon shared with the D10b grace. See change:
  // loopback-credential-proof (D4, D9).
  const localCredential = createLocalCredentialVerifier({ token: localToken, acceptLegacyToken: true });
  // Taken immediately BEFORE each successful bind: a proof minted earlier cannot
  // be for this listener (D3). 0 until `fastify.listen` runs (inject() in tests).
  let httpBoundAt = 0;
  // Same contract for the optional TLS listener (its own bind, its own floor). See change: add-tailscale-cert-tls.
  let tlsBoundAt = 0;
  // Strict local-proof context (`requireLocalProof`, live config read). Threaded to
  // every genuinely-local admission site. See change: harden-trust-and-credential-boundaries (D2).
  // The proof cookie is bound to the listener's port; `0` until `listen` runs (inject() in tests).
  let httpListenPort = 0;
  /** Rate-limited (per device) below-operate bridge-ticket refusal line (D2). */
  const logTicketRefusal = createTicketRefusalLog({ windowMs: CONTENTION_RATE_LIMIT, prefix: (id) => auditPrefix(id) });
  const localTrust = createLocalTrustContext(localToken, liveRequireLocalProof, () => httpListenPort);
  const localProofCodes = new LocalProofCodeStore();
  const pairingManager = new PairingManager({
    registry: pairedDeviceRegistry,
    getFingerprint: () => serverIdentity.fingerprint,
    getReachableUrls: () => {
      const urls: string[] = [];
      const tunnelUrl = getTunnelUrl();
      if (tunnelUrl) urls.push(tunnelUrl);
      urls.push(...resolvePublicBaseUrls(loadConfig()));
      // Certificate-backed names of the TLS listener (https only; the https/wss
      // gate in `reachableUrls()` still applies). See change: add-tailscale-cert-tls (D5).
      urls.push(...tlsListener.tlsListenerUrls().map((e) => e.url));
      // Test-only (PI_E2E_SEED): expose the loopback http origin so the
      // Playwright/Docker harness can pair over http://localhost (a genuine
      // secure context) without TLS. `reachableUrls()` re-gates it behind the
      // same flag; prod never reaches this branch.
      // See change: make-pairing-qr-camera-scannable.
      if (process.env.PI_E2E_SEED === "1") urls.push(`http://localhost:${config.port}`);
      return urls;
    },
  });
  // Order manager FIRST: the session registry's snapshot window reads the
  // persisted orders through it (buildSnapshot/endedSequence), so the
  // registry takes it as a collaborator. Same underlying PreferencesStore
  // the handlers mutate through, so both views stay live.
  // See change: fix-connect-snapshot-frame-loss (D4).
  const sessionOrderManager = createSessionOrderManager(preferencesStore);
  const sessionManager = createMemorySessionManager(undefined, sessionOrderManager);
  const metaPersistence = createMetaPersistence();
  // Archive index + one-shot idle-alive archive intents. The index is seeded
  // from the boot scan below; its broadcast emitter is wired after the browser
  // gateway exists. See change: archive-sessions-lazy-load.
  // ONE retention store, shared by the write half (`transcript_chunk` frames
  // land here), the read route, and remote-origin hydration. Two instances
  // would be two views of the same directory and would drift the moment either
  // grew per-instance state. Constructed here — ahead of the browser gateway —
  // because hydration needs it. See change: serve-retained-remote-transcripts.
  const remoteTranscriptStore = createRemoteTranscriptStore();

  const sessionArchive = createSessionArchive({
    sessionManager,
    metaPersistence,
    getPinnedDirs: () => preferencesStore.getPinnedDirectories(),
    // Fileless eviction (manual archive / supersede) has no file to reload the
    // events from. `eventStore` is built later; the closure runs after boot.
    // See change: fix-orphaned-ended-session-archive.
    deleteEvents: (id) => { eventStore.deleteEventsForSession(id); },
  });
  const pendingArchiveIntents = createPendingArchiveIntentRegistry();
  // Stable per-boot id stamped into the liveness marker so cold start can
  // attribute a `live:true` sidecar to a specific server run. A new value
  // each createServer() call is sufficient — the classifier needs
  // `live===true && status!=="ended"`; the epoch is diagnostic and
  // guards the once-per-activation rewrite. Sidecars lacking `liveEpoch`
  // (pre-feature or fallback) still classify on `live` alone (task 4.1).
  // See change: reopen-sessions-after-shutdown.
  const liveEpoch = Date.now();
  // Open this boot's record BEFORE classification: the previous boot rolls
  // into the ring, so each restored session's `liveEpoch` resolves to the
  // intent that ended the boot which owned it.
  // See change: fix-recovery-exit-intent.
  stampBootStart(liveEpoch);
  const pendingForkRegistry = createPendingForkRegistry();
  // Maps spawnToken → originating browser requestId. Surfaced as
  // session_added.spawnRequestId so the client can auto-select / dismiss
  // its placeholder by exact correlation. See change: spawn-correlation-token.
  const pendingClientCorrelations = createPendingClientCorrelations();
  // Prompts written to a bridge socket and awaiting its acknowledgement, so a
  // REST caller can tell "pi accepted it" from "a byte left the server".
  // See change: fix-spawn-correlation-ttl-coupling (D7).
  const pendingPromptAcks = createPendingPromptAcks();

  // Worktree-init progress registry: maps requestId -> originating ws
  // so `worktree_init_*` events stream only to the dialog that
  // initiated the run. See change: generalize-worktree-init-hook.
  const worktreeInitRegistry = createWorktreeInitRegistry();
  // Latched at the top of `stop()`: the plugin spawn hook refuses a launch that resumes after it
  // (its child would escape the shutdown sweeps). See change: add-plugin-spawn-worktree.
  let serverStopping = false;
  // Cancels the deferred registry build + the settle-pass subscription (set in `_startCore`).
  // See change: authoritative-context-window.
  let stopContextWindowSettlePass: (() => void) | undefined;

  // Restore sessions from per-session .meta.json files (scans ~/.pi/agent/sessions/)
  const scanStartedAt = Date.now();
  // Boot scan + the service-session backfill (declared leg every boot,
  // one-shot legacy leg stamped in boot-state.json).
  // See change: archive-service-sessions-on-end.
  const scanResult = bootScanAllSessions();
  // Ended ACP sessions live outside the pi sessions dir; restore them as ended.
  // See change: add-acp-session-driver (D12).
  scanResult.sessions.push(...scanAcpSessions());
  const scanMs = Date.now() - scanStartedAt;
  // Seed the archive index from the boot scan: migrated + already-archived
  // rows are indexed, never restored. The one-shot ended+hidden migration and
  // the scan-time age archive already ran inside the scan (no eviction frames).
  // See change: archive-sessions-lazy-load.
  sessionArchive.seed(scanResult.archived);
  if (scanResult.archived.length > 0 || scanResult.migrated > 0 || scanResult.agedOut > 0) {
    console.info(
      `[dashboard] archive: ${scanResult.archived.length} indexed, ` +
        `${scanResult.migrated} migrated, ${scanResult.agedOut} aged-out (${scanMs} ms)`,
    );
  }
  if (scanResult.serviceArchived > 0) {
    console.info(`[archive] service-end-backfill archived ${scanResult.serviceArchived} session(s)`);
  }
  // Interrupted-session recovery candidates discovered on cold start. A
  // candidate (`live===true && status!=="ended"`, see isRecoveryCandidate)
  // was running when the host died. Candidates are NORMALIZED to `ended` on
  // cold start in ALL modes (`ask`, `auto`, `off`) exactly like any other
  // non-`ended` restored session — nothing looks pre-reopened before the user
  // clicks Reopen. In `ask`/`auto` the candidate is ALSO collected into
  // `recoveryCandidates` (carrying `sessionFile`, `cwd`, `name`, `model`,
  // `liveEpoch`) so the offer / auto-resume can re-hydrate it via the resume
  // flow, which does not depend on the pre-reopen status.
  // See change: fix-recovery-offer-dismiss-and-phantom-reopen.
  const recoveryMode = loadConfig().reopenSessionsAfterShutdown;
  const recoveryCandidates: DashboardSession[] = [];
  // Pre-normalization liveness for the question-file boot sweep (cold start forces
  // `ended` below). See change: add-pending-question-stack (D6).
  const persistedSessionPresence = new Map<string, SessionPresence>();
  for (const session of scanResult.sessions) {
    persistedSessionPresence.set(session.id, persistedPresence(session));
    const restored = { ...session, dataUnavailable: true };
    // Positive `exitIntent` gate: a boot that ended by `/api/restart` or
    // `/api/shutdown` left its sessions RUNNING and told every bridge to stay
    // away for longer than the reattach grace window, so those sessions will
    // reattach — after any window that could retract them. Suppress outright,
    // with no timing dependency. See change: fix-recovery-exit-intent.
    const ownerIntent = resolveExitIntent(session.liveEpoch);
    // ACP sessions are never recovery candidates: nothing can resume one (D15).
    const isAcp = session.driver === "acp";
    const diskCandidate = !isAcp && recoveryMode !== "off" && isRecoveryCandidate({
      live: session.live,
      status: session.status,
      closedReason: session.closedReason,
      recover: session.recover,
    });
    // Shutdown-window path: on a host shutdown pi exits gracefully and its
    // bridge unregisters BEFORE this server is signalled, so the session is
    // `live:false` on disk and the path above cannot see it. Evaluated on the
    // scanned (pre-normalization) session; its evidence is consumed right
    // here in EVERY mode, so it qualifies on at most one cold start.
    // See change: fix-recovery-pi-signal-unregister (D3, D5, D6).
    const ownerBoot = session.live === true || isAcp ? undefined : resolveExitRecord(session.liveEpoch);
    const windowMatch = !isAcp && isShutdownWindowCandidate(session, ownerBoot, RECOVERY_SHUTDOWN_WINDOW_MS);
    if (windowMatch && session.sessionFile) {
      metaPersistence.setLiveness(session.sessionFile, { live: false, closedReason: session.closedReason });
    }
    const windowCandidate = windowMatch && recoveryMode !== "off";
    if (windowCandidate && ownerBoot && session.endedAt !== undefined) {
      console.info(
        `[recovery] ${session.id}: shutdown-window (ended ${((ownerBoot.at - session.endedAt) / 1000).toFixed(1)}s ` +
          `before boot ${ownerBoot.bootId} exit via ${ownerBoot.exitIntent})`,
      );
    }
    const candidate = (diskCandidate && isRecoveryAllowed(ownerIntent)) || windowCandidate;
    if (diskCandidate && !candidate) {
      console.info(
        `[recovery] ${session.id}: suppressed-by-intent (boot ${session.liveEpoch} exited via ${ownerIntent})`,
      );
    }
    if (candidate) {
      // Collect for the offer / auto-resume BEFORE normalization, so the
      // candidate carries its resume metadata (sessionFile, cwd, name, model,
      // liveEpoch). Push the same `restored` reference we normalize below.
      restored.recoveryCandidate = true;
      recoveryCandidates.push(restored);
    }
    if (restored.status !== "ended") {
      // Force any non-`ended` restored status to `ended` — candidates and
      // non-candidates alike. Reopen re-hydrates independently of this status.
      restored.status = "ended";
      // One rule for every reconstructed session: `Date.now()` here asserted a
      // session ended at boot when it ended weeks earlier, and fed the ended-tier
      // order seed. See change: fix-ended-session-missing-endedat.
      restored.endedAt = restored.endedAt ?? deriveEndedAt(restored);
    }
    sessionManager.restore(restored);
  }
  if (scanResult.cacheUpdates > 0) {
    console.log(`[dashboard] Session scan: ${scanResult.sessions.length} sessions, ${scanResult.cacheUpdates} cache updates`);
  }

  // Liveness-gated recovery (change: fix-recovery-offer-bridge-liveness-gate).
  // Candidates still eligible to be OFFERED (`ask`) or RESUMED (`auto`), keyed
  // by sessionId. Disk-only classification (`recoveryCandidates`) cannot tell a
  // plain restart (process survived) from a crash (process gone). A candidate is
  // removed from this map — and its on-disk marker consumed — the moment a
  // process-carrier proves it alive: synchronously by the keeper reclaim
  // (Class 1, in `start()`) or asynchronously when its bridge comes alive within
  // `RECOVERY_REATTACH_GRACE_MS` (Class 2, via the `onChange` retract check
  // below). After the grace window the map is finalized (cleared).
  const liveRecoveryCandidates = new Map<string, DashboardSession>(
    recoveryCandidates.map((c) => [c.id, c]),
  );
  if (liveRecoveryCandidates.size > 0) {
    console.info(`[recovery] ${liveRecoveryCandidates.size} candidate(s) after the exit-intent gate; awaiting liveness`);
  }
  let recoveryOfferBroadcast = false;
  let recoveryGraceTimer: ReturnType<typeof setTimeout> | undefined;
  // Log upkeep timers, stopped with the server. See change: harden-log-retention-and-meta-writes.
  let stopServerLogRotation: (() => void) | undefined;
  let stopKeeperLogSweeps: (() => void) | undefined;

  // Save per-session .meta.json on any change. The meta payload is an EXPLICIT
  // field enumeration (`sessionToMeta`) written as a FULL overwrite — omitting a
  // field there wipes it on the next unrelated save. See change: add-session-tags.
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: legacy server wiring, grandfathered; decompose in a dedicated refactor, not piecemeal
  sessionManager.onChange = (sessionId: string, ctx) => {
    const session = sessionManager.get(sessionId);
    if (!session?.sessionFile) return;
    // Class 2 liveness gate (change: fix-recovery-offer-bridge-liveness-gate).
    // A pending recovery candidate that comes alive (its bridge reattached /
    // process re-registered) is a plain-restart survivor, not a loss. Retract
    // it: drop from the eligible set, consume its marker, and rebuild an
    // already-broadcast offer. Keyed on the ended→alive fact, not
    // `registerReason` — tmux/TUI/mDNS bridges re-register without one.
    if (session.status !== "ended" && liveRecoveryCandidates.has(sessionId)) {
      retractRecoveryCandidate(sessionId, "bridge-reattach");
    }
    metaPersistence.save(session.sessionFile, sessionToMeta(session));
    // Order-map key for this session: the RESOLVED group path (parent repo
    // for worktree sessions), the same key the client reads.
    // See change: simplify-session-card-ordering.
    const orderKey = resolveOrderKey(session, preferencesStore.getPinnedDirectories());
    // Status-transition tracking: the gated move runs ONCE per transition
    // to ended. Subsequent `update()` calls on an already-ended session
    // (heartbeat tail, click-induced state sync, late bridge events) do
    // NOT re-fire it.
    // See changes: pin-and-search-sessions, simplify-session-card-ordering.
    // `priorStatus === "ended"` covers an ended record `restore()`d after the
    // boot snapshot (on-demand discovery seed, unarchive, late boot seed),
    // which the set never saw. See change: fix-discovery-resurrects-archived.
    const wasEnded = endedSessionIds.has(sessionId) || ctx?.priorStatus === "ended";
    const isEnded = session.status === "ended";
    if (isEnded && !wasEnded) {
      // Just transitioned alive→ended. The id STAYS in the order map
      // (all-status list); the client status-partition re-tiers it into
      // the ended tier. When `completedFirst` is on, surface it at the top
      // of the ended tier via move-to-front; otherwise no-op (keep slot).
      // See change: simplify-session-card-ordering.
      endedSessionIds.add(sessionId);
      if (config.completedFirst) {
        sessionOrderManager.moveToFront(orderKey, sessionId);
        browserGateway.broadcastToAll({
          type: "sessions_reordered",
          cwd: orderKey,
          sessionIds: sessionOrderManager.getOrder(orderKey) ?? [],
        });
      }
    } else if (!isEnded && wasEnded) {
      // Resume: ended→alive. Three real outcomes land here, distinguished
      // by the value `pendingResumeIntents.consume(...)` returns:
      //   "front"  — Resume button, REST resume, prompt-auto-resume.
      //              User wants the card surfaced at the top of alive.
      //   "keep"   — Drag-to-resume. The dropped slot was already
      //              persisted via `reorder_sessions`; do NOT clobber it.
      //   null     — Bridge auto-reattach (dashboard restarted, pi
      //              process still alive, no user intent tagged).
      //              Preserve the user's existing layout.
      // We always clear the transition tracker so a future alive→ended
      // for this session fires correctly.
      // See changes: preserve-session-order-on-reboot,
      //              top-of-tier-on-status-change,
      //              differentiate-resume-intent-by-trigger.
      endedSessionIds.delete(sessionId);
      const intent = pendingResumeIntents.consume(sessionId);
      if (intent === null) {
        // No user-driven resume intent. If this register carried
        // `registerReason: "reattach"`, apply the configured
        // `reattachPlacement` policy. Otherwise (legacy bridge or
        // genuine null reattach with `"preserve"` semantics) leave
        // order alone.
        // See change: reattach-move-to-front.
        if (ctx?.registerReason === "reattach") {
          applyReattachPolicy(
            sessionId,
            orderKey,
            config.reattachPlacement ?? "always",
            { sessionManager, sessionOrderManager, browserGateway },
            ctx.priorStatus,
          );
        }
        return;
      }
      if (intent === "keep") {
        // Drag-to-resume — dropped slot wins; the earlier reorder_sessions
        // already broadcast. Do NOT mutate sessionOrder, do NOT broadcast.
        // Registry intent overrides any `registerReason: "reattach"`.
        return;
      }
      // intent === "front": move-to-front so the just-resumed card
      // surfaces at the top of the alive tier, even on repeated end →
      // resume cycles where the id might still be in the order.
      // Registry intent overrides any `registerReason: "reattach"`.
      sessionOrderManager.moveToFront(orderKey, sessionId);
      const next = sessionOrderManager.getOrder(orderKey) ?? [];
      browserGateway.broadcastToAll({
        type: "sessions_reordered",
        cwd: orderKey,
        sessionIds: next,
      });
    } else if (!isEnded && !wasEnded && ctx?.registerReason === "reattach") {
      // Reattach of a session that was persisted as alive (the common
      // case after `pi-dashboard restart` while pi processes stay
      // alive). Neither alive→ended nor ended→alive transition fires;
      // we apply the reattach policy directly here.
      //
      // Defensive: a registry intent for an alive session should not
      // happen in practice (handleResumeSession only tags intents for
      // ended sessions), but per spec scenario "Registry intent wins
      // over reattach" we honor it if present and skip the policy.
      // See change: reattach-move-to-front.
      const intent = pendingResumeIntents.consume(sessionId);
      if (intent === "front") {
        sessionOrderManager.moveToFront(orderKey, sessionId);
        const next = sessionOrderManager.getOrder(orderKey) ?? [];
        browserGateway.broadcastToAll({
          type: "sessions_reordered",
          cwd: orderKey,
          sessionIds: next,
        });
      } else if (intent === "keep") {
        // Honor dropped slot; do nothing.
      } else {
        applyReattachPolicy(
          sessionId,
          orderKey,
          config.reattachPlacement ?? "always",
          { sessionManager, sessionOrderManager, browserGateway },
          ctx.priorStatus,
        );
      }
    }
  };
  // Ids seen as ended: the boot snapshot plus every alive→ended `onChange`,
  // so the hook can tell a real alive→ended transition from a re-emit of the
  // ended state. Ended records `restore()`d after this snapshot are NOT in
  // it; their ended→alive register is detected via `ctx.priorStatus`.
  // See change: fix-discovery-resurrects-archived.
  const endedSessionIds = new Set<string>(
    sessionManager.listAll().filter((s) => s.status === "ended").map((s) => s.id),
  );

  // Startup reconciliation (inverted from the old alive-only prune).
  // The order map now holds ALL-status ids. On boot:
  //   1. Prune stale ids (no longer in the session manager at all).
  //   2. Backfill ended ids that exist under the resolved key but are
  //      absent from the stored list, ordered by `(endedAt ?? startedAt)`
  //      desc — the old implicit ended-tier ordering — so pre-migration
  //      maps (which stripped ended ids) render identically on first load.
  // Idempotent: ended ids already present keep their slot.
  // See changes: pin-and-search-sessions, simplify-session-card-ordering.
  {
    const pinnedDirs = preferencesStore.getPinnedDirectories();
    const changes = reconcileSessionOrder(
      sessionOrderManager.getAllOrders(),
      sessionManager.listAll(),
      (s) => resolveOrderKey(s, pinnedDirs),
    );
    for (const [key, ids] of Object.entries(changes)) {
      sessionOrderManager.reorder(key, ids);
    }
  }

  // Track cwds with pending dashboard-spawned sessions (for writing .meta.json).
  // Uses a counter per cwd to handle multiple spawns and avoid reconnects consuming entries.
  const pendingDashboardSpawns = new Map<string, number>();

  // Pending spawn-with-attach intents (cwd → FIFO queue of changeNames).
  // Consumed in event-wiring.ts on session_register. See change:
  // add-folder-task-checker-and-spawn-attach.
  const pendingAttachRegistry = createPendingAttachRegistry();
  // Pending initial-prompt intents (cwd → prompt). Populated by the no-hook
  // Initialize button spawn, consumed by event-wiring's session_register hook
  // to dispatch `/skill:project-init` as the session's first prompt.
  // See change: project-init-skill-and-profiles.
  const pendingInitialPromptRegistry = createPendingInitialPromptRegistry();
  // Pending worktree-base intents (cwd → base). Populated by the
  // worktree spawn dialog flow, consumed by event-wiring's session_register
  // hook to write .meta.json#gitWorktreeBase.
  // See change: add-worktree-spawn-dialog.
  const pendingWorktreeBaseRegistry = createPendingWorktreeBaseRegistry();
  // Unified token-keyed session-ownership store (spawnToken → pluginRef).
  // Replaces the two per-feature clones (automation-run + goal-link). Filed
  // before the spawn await; resolved on register, promoted onto the linked
  // headlessPidRegistry entry, and its owner notified.
  // See change: detach-automation-goal-from-core.
  const pendingPluginRefRegistry = createPendingPluginRefRegistry();
  // Plugin key ownership survives a restart: rebuild it from the bags the boot
  // scan restored, before any plugin writes. See session/plugin-refs.ts.
  pendingPluginRefRegistry.claimPersisted(sessionManager.listAll());
  // §6.2 / D11: token-keyed correlation of a human owner to a spawn, filed by
  // a trusted spawn road before the await, consumed on session_register.
  const pendingPrincipalOwnerRegistry = createPendingPrincipalOwnerRegistry();
  // Pending user-initiated resume intents (sessionId → timestamp).
  // Consumed by `sessionManager.onChange` in the ended→alive branch to
  // gate the sessionOrder mutation behind explicit user intent so that
  // bridge auto-reattach on dashboard reboot does not mutate the user's
  // drag-order.
  // See change: preserve-session-order-on-reboot.
  const pendingResumeIntents = createPendingResumeIntentRegistry();
  // Track known session IDs so we can distinguish new sessions from reconnections.
  const knownSessionIds = new Set<string>();
  // Populate from persisted sessions
  for (const s of sessionManager.listAll()) {
    knownSessionIds.add(s.id);
  }

  // Create the OpenSpec change-grouping store BEFORE the directory-service so
  // the latter can join `groupId` into every `OpenSpecChange` it produces.
  // See change: add-openspec-change-grouping (task 4.2).
  const openspecGroupStore = createOpenSpecGroupStore();

  // Process-local instrumentation for session hydration. The same instance is
  // shared with the directory-service (records per `loadSessionEvents`) and the
  // `/api/health` route (reads `snapshot()`). See change:
  // instrument-session-hydration-timing.
  const hydrationMetrics = createHydrationMetrics(20);

  // Event-loop delay histogram, started once at boot. `/api/health` reads
  // {meanMs,p99Ms,maxMs} then resets the window so each read reflects recent
  // activity. Negligible libuv-timer overhead. See change above.
  const eventLoopDelayHistogram = monitorEventLoopDelay({ resolution: 20 });
  eventLoopDelayHistogram.enable();

  // Major-GC counter for THIS process, started once at boot alongside the
  // event-loop histogram. Unlike that histogram it is cumulative and never
  // reset: `/api/health` is polled, and "is the major count climbing?" is the
  // question the 1536 ceiling's accepted occupancy depends on being answerable.
  // See change: bound-session-heap-and-gc-telemetry (D13).
  startServerHeapTelemetry();
  const readEventLoopDelay = () => {
    const ms = (ns: number) => (Number.isFinite(ns) ? ns / 1e6 : 0);
    const snapshot = {
      meanMs: ms(eventLoopDelayHistogram.mean),
      p99Ms: ms(eventLoopDelayHistogram.percentile(99)),
      maxMs: ms(eventLoopDelayHistogram.max),
    };
    eventLoopDelayHistogram.reset();
    return snapshot;
  };

  // Sub-threshold event-loop stall retention. A bounded, process-local ring
  // buffer fed by two independent feeds: the OpenSpec poll path self-records
  // per-turn synchronous stalls (`directory-service.ts`), and the dedicated
  // sampler below records `turn: null` for stalls no instrumented turn owns
  // (GC, hydration deserialize, WS on-connect). `/api/health` reads its
  // snapshot. See change: attribute-openspec-poll-eventloop-stalls.
  const EVENTLOOP_SPIKE_FLOOR_MS = 100;
  const EVENTLOOP_SAMPLE_INTERVAL_MS = 1000;
  const eventLoopSpikes = createEventLoopSpikeMetrics(50);
  // Dedicated `monitorEventLoopDelay` instance — NEVER the boot histogram
  // above (which `/api/health` reads-and-resets). Owning a separate histogram
  // avoids a reset race: `/api/health`'s mean/p99/max stay unaffected.
  const eventLoopSampler = startEventLoopSampler({
    floorMs: EVENTLOOP_SPIKE_FLOOR_MS,
    intervalMs: EVENTLOOP_SAMPLE_INTERVAL_MS,
    onSpike: (ms) => {
      try { eventLoopSpikes.record({ at: Date.now(), ms, turn: null }); }
      catch { /* measurement must never break the loop */ }
    },
  });

  const directoryService = createDirectoryService(
    preferencesStore,
    sessionManager,
    config.openspec,
    {
      customEventGroupResolver,
      enrichOpenSpecData: async (cwd, data) => {
        try {
          const file = await openspecGroupStore.read(cwd);
          return joinGroupIdsToOpenSpecData(data, file.assignments);
        } catch {
          // Bad file (e.g., unsupported schemaVersion) — fall back to unjoined.
          return data;
        }
      },
      // Worker-path enrichment: fetch only the assignments map so the worker
      // can apply the join in-thread and emit a fully-joined `serialized`
      // payload. See change: offload-openspec-poll-to-worker.
      getOpenSpecGroupAssignments: async (cwd) => {
        try {
          const file = await openspecGroupStore.read(cwd);
          return file.assignments ?? {};
        } catch {
          return {};
        }
      },
      // Current global workflow-set signature for the readiness fold —
      // injected here (composition root) so profile staleness is computed
      // once per poll tick, memoized, and never fabricated from a failed
      // CLI read. Without this injection the STALE·profile-stale branch is
      // dead code. See change: add-openspec-init-affordances.
      currentGlobalSignature: currentGlobalWorkflowSignature,
      hydrationMetrics,
      // Per-turn self-record feed into the shared spike buffer + the per-turn
      // slow-tick alarm. See change: attribute-openspec-poll-eventloop-stalls.
      eventLoopSpikes,
      eventLoopSpikeFloorMs: EVENTLOOP_SPIKE_FLOOR_MS,
      useLoadWorker: config.sessions?.useLoadWorker !== false,
    },
  );

  // mDNS peer discovery state
  let mdnsBrowser: DashboardBrowser | null = null;
  // Optional second-port Fastify instance for model proxy (/v1/*)
  let secondFastify: Awaited<ReturnType<typeof import("fastify").default>> | null = null;
  const peerServers = new Map<string, DiscoveredServer>();
  // Verified move suggestions for renamed known servers (in memory only).
  // See change: stabilize-mdns-server-identity.
  const knownServerMoves = createKnownServerMoves({
    loadKnown: () => loadConfig().knownServers,
    prove: (baseUrl) => proveServerIdentity(baseUrl, { timeoutMs: 2000 }),
  });

  /** This process's place in the per-HOME rendezvous (task 2.0a). */
  let homeRendezvous: import("./lifecycle/home-rendezvous.js").HomeRendezvous | null = null;

  /** Live `tls.enabled && tls.acceptBridges`: the one read behind bridge routing, vault trust and the switch hook. */
  const tlsBridgesLive = (): boolean => {
    const live = loadConfig().tls;
    return live.enabled && live.acceptBridges;
  };
  // The vault hub is created further down; the gateway reports routing changes through this late binding.
  let onVaultRoutingChanged: ((sessionId: string, declared?: { certValidation?: "enforced" }) => void) | undefined;
  const piGateway = createPiGateway(sessionManager, {
    onRoutingChanged: (sessionId, declared) => onVaultRoutingChanged?.(sessionId, declared),
    ...(config.pingInterval !== undefined ? { pingInterval: config.pingInterval } : {}),
    // The identity a move TARGET announces on `provisional_accepted`, so the
    // mover can prove it reached the instance it named (D14). Unset, every
    // destination reported "" and the coordinator's identity check compared
    // empty strings — verification that always passes verifies nothing.
    instanceId: ensureInstanceId(undefined, config.piPort),
    // Every TCP bridge upgrade passes the auth gate (D10b, task 6.3). Without
    // it the gateway accepts anything that can reach it and lets it register
    // an arbitrary sessionId — harmless on loopback, fatal as the container's
    // `0.0.0.0:9999` default. The unix socket is exempt by design: the kernel
    // already decided (D5).
    bridgeAuth: {
      consumeTicket: (ticket) => wsTicketStore.consumeDetailed(ticket, "bridge"),
      // The D10b deprecation window is open: a tokenless LOOPBACK bridge is
      // still accepted (and logged) through 0.9.x, refused from 1.0.0. Remote
      // peers never get that grace.
      requireTicketOnLoopback: false,
      // A loopback bridge that presents the local token is authorised on its
      // own credential rather than on the grace — the only local credential
      // Windows has, since it gets no unix socket (D6, task 5.3).
      verifyCredential: localCredential,
    },
    // Bridge-silence verdict. The browser cannot observe silence itself — it
    // receives `processMetrics` once, in the connect snapshot, and nothing
    // refreshes it — so the server derives the state and pushes it on a
    // TRANSITION only. A healthy session still costs zero frames.
    // See change: fix-false-unresponsive-badge.
    onHostPressure: (sessionId, hostPressure) => {
      const session = sessionManager.get(sessionId);
      if (!session || session.status === "ended") return;
      sessionManager.update(sessionId, { hostPressure });
      browserGateway.broadcastToAll({
        type: "session_updated",
        sessionId,
        updates: { hostPressure },
      });
    },
  });

  // Relay for AI-drafted commit messages (bridge fork-subagent ↔ HTTP).
  // See change: add-session-uncommitted-indicator-and-commit.
  const commitDraftRelay = createCommitDraftRelay();

  // ONE ceiling value feeds both the store and the transcript budget derived
  // from it — threading it into only one of the two is the silent drift D2a
  // exists to prevent. See change: preserve-inline-terminal-transcript.
  const eventDataCeiling = config.maxEventDataSize ?? DEFAULT_MAX_EVENT_DATA_SIZE;

  // Create event store with pinning callback and configurable limits
  const eventStore = createMemoryEventStore(
    (sessionId) =>
      piGateway.isSessionConnected(sessionId) ||
      browserGateway.getSubscriberCount(sessionId) > 0,
    // Operator-configurable resident count (was a hardcoded `undefined`,
    // silently defaulting to 100). The direct multiplier on every per-session
    // bound. See change: bound-event-store-by-bytes (D8, task 5.1).
    config.memoryLimits?.maxCachedSessions ?? DEFAULT_MEMORY_LIMITS.maxCachedSessions,
    config.maxEventsPerSession,
    config.maxStringFieldSize,
    eventDataCeiling,
    // Per-session and global serialized-byte budgets. Fall back to the SHARED
    // config defaults when `memoryLimits` is absent (a bare ServerConfig, e.g.
    // the docker test harness): the store factory default is `0`/unbounded so
    // that direct call sites opt in, but a server must be bounded by default.
    // See change: bound-event-store-by-bytes (D5/D7).
    config.memoryLimits?.maxBytesPerSession ?? DEFAULT_MEMORY_LIMITS.maxBytesPerSession,
    config.memoryLimits?.maxTotalEventBytes ?? DEFAULT_MEMORY_LIMITS.maxTotalEventBytes,
  );

  // Derive the inline-terminal transcript byte budget from the event-store
  // ceiling (75 %), so the capped transcript can never trip the store's size
  // clamp and destroy the `terminalId`. Assert both truncation knobs are safe
  // at boot rather than silently corrupting close events months later.
  // See change: preserve-inline-terminal-transcript (D2a/D2b).
  // Pass the config value THROUGH (undefined when unset) so the assert resolves
  // it to the store's real default. `?? 0` previously coerced an unset cap to
  // the sentinel that means "string pass disabled", which made the assert skip
  // the production configuration entirely.
  // See change: fit-attachments-for-display (task 5.5).
  const transcriptCapBytes = deriveTranscriptCapBytes(
    eventDataCeiling,
    config.maxStringFieldSize,
  );

  // Display-fit pool for inline image attachments. Sized small on purpose:
  // fitting is bursty (a paste at a time), and each worker holds a decoded
  // bitmap, so more slots buy latency we do not need at the cost of RSS we do.
  // See change: fit-attachments-for-display (task 5.1).
  const fitWorkerPool = createFitWorkerPool({ size: 2 });

  // Create terminal manager with exit callback
  // PTY caps + inline orphan TTL from `terminals.*` (restart to apply).
  // See change: harden-server-capability-bounds (D3).
  const terminalsConfig = loadConfig().terminals;
  const terminalManager = createTerminalManager({
    transcriptCapBytes,
    maxConcurrent: terminalsConfig.maxConcurrent,
    maxPerOwner: terminalsConfig.maxPerOwner,
    inlineOrphanTtlMs: terminalsConfig.inlineOrphanTtlMs,
    onExit: (terminalId) => {
      // Find and remove from session order
      const allOrders = sessionOrderManager.getAllOrders();
      for (const [cwd, ids] of Object.entries(allOrders)) {
        if (ids.includes(terminalId)) {
          sessionOrderManager.remove(cwd, terminalId);
          break;
        }
      }
      browserGateway.broadcastToAll({ type: "terminal_removed", terminalId });
    },
  });

  const terminalGateway = createTerminalGateway(terminalManager);

  // Live-server-preview manager (loopback dev-server allowlist + proxy).
  // Ports the dashboard itself listens on are never previewable (a loopback origin is trusted
  // by its CORS / mutation gates). See change: improve-canvas-html-and-url-ux (D1).
  // Tier 3 pool (D5) + the proxy deps it forwards through: both late-bound (the manager's `ownPorts` reads the pool at seed time).
  let previewPool: PreviewPool | undefined;
  // Late-bound like `previewPool`: the observer is built with the dispatcher, after the store whose `onDelete` feeds it.
  let previewObserver: PreviewObserver | undefined;
  let liveProxyDepsRef: LiveProxyDeps | undefined;
  const liveServerManager = createLiveServerManager(preferencesStore, {
    ownPorts: () => {
      const tls = loadConfig().tls;
      // Pool ports (tier 3) are the dashboard's own: no target may point at one (D5).
      return [config.port, config.piPort, ...(tls?.enabled ? [tls.port] : []), ...(previewPool?.poolPorts() ?? [])];
    },
  });

  // ACP host A (in-process): attach virtual connections to THIS gateway.
  // See change: add-acp-session-driver (D1).
  setLocalAcpHost({ attachLocalConnection: (socket) => piGateway.attachLocalConnection(socket), log: (line) => console.error(line) });

  // Pending-question stack: snapshot + brief per open question, durable across restart.
  // Boot: load persisted question files, then drop those of unknown/ended sessions
  // (no timer sweep). See change: add-pending-question-stack (D6).
  const { store: questionStore } = createQuestionStack({
    eventStore,
    sessionManager,
    getConfig: () => loadConfig().questions,
  });
  questionStore.loadPersisted();
  questionStore.sweepAtBoot((sessionId) => persistedSessionPresence.get(sessionId) ?? "unknown");

  // Shared roots for browse confinement + the remote folder gate (ONE definition).
  // Project-scope grants only: session-scope grants are transient.
  // See change: harden-server-capability-bounds (D2).
  const browseRootSources = buildBrowseRootSources({
    preferencesStore,
    sessionManager,
    worktreeRoots: () => listPersistedWorktreeTrust().map((t) => t.repoRoot),
    projectGrants: () => listAccessGrants().filter((g) => g.scope === "project").map((g) => g.subject),
  });
  // `browse.confineRemote: false` (operator opt-out, read at start) => `null` = unconfined.
  const confineRemoteBrowse = loadConfig().browse.confineRemote;
  const browseRoots = () => (confineRemoteBrowse ? resolveBrowseRoots(browseRootSources) : Promise.resolve(null));

  const replayState = createReplayState(config.replayTimings);
  const browserGateway = createBrowserGateway(sessionManager, eventStore, piGateway, undefined, pendingForkRegistry, sessionOrderManager, preferencesStore, directoryService, terminalManager, pendingDashboardSpawns, config.maxWsBufferBytes, pendingAttachRegistry, pendingInitialPromptRegistry, pendingResumeIntents, pendingClientCorrelations, pendingWorktreeBaseRegistry, metaPersistence, fitWorkerPool, config.maxReplayEvents, config.replayWindowMode, sessionArchive, pendingArchiveIntents, remoteTranscriptStore, pendingPrincipalOwnerRegistry, identityEnforced, undefined, questionStore, browseRoots, replayState);
  // A revoke closes every open socket of that device (4401 / `device revoked`): browser sockets (tagged at
  // upgrade from the ticket) and bridge sockets. See change: device-key-mutual-check (D7).
  pairedDeviceRegistry.onRevoked((deviceId) => {
    const closed = closeDeviceSockets(browserGateway.wss.clients, deviceId) + piGateway.closeDeviceSockets(deviceId);
    if (closed > 0) console.log(`[ws-gate] device revoke closed ${closed} socket(s)`);
  });
  // Transition-only feed behind `GET /api/events/stream` (registry frames + question changes).
  // See change: add-agent-event-stream.
  const agentEventHub = createAgentEventHub({
    listQuestionRows: () => questionStore.listRows(),
    ownerOf: (sessionId) => sessionManager.get(sessionId)?.principalOwner,
  });
  browserGateway.onRegistryFrame(agentEventHub.onRegistryFrame);
  questionStore.onChange(agentEventHub.onQuestionChange);
  // App-wide pairing approval dialog: a content-free hint on every pending
  // change; operator browsers refetch the guarded list (D1).
  // See change: add-pairing-approval-dialog.
  wirePendingHint(pairingManager, (msg) => browserGateway.broadcastToAll(msg));
  // Optional host access policy for non-session WS commands (D9/D14, 18.28).
  browserGateway.setHostPolicy(policyRegistry);
  // Wire the archive broadcaster now that the gateway exists. `session_archived`
  // carries the folder count for its own transition; restore/delete/re-key use
  // `archived_count_updated`. See change: archive-sessions-lazy-load.
  sessionArchive.setEmitter({
    sessionArchived: (sessionId, cwd, count) =>
      browserGateway.broadcastToAll({ type: "session_archived", sessionId, cwd, count }),
    archivedCountUpdated: (cwd, count) =>
      browserGateway.broadcastToAll({ type: "archived_count_updated", cwd, count }),
    sessionAdded: (session) => browserGateway.broadcastSessionAdded(session),
  });
  // Runtime auto-archive sweeper. Started after boot discovery resolves (see
  // the startup block below) so it never races the index seed. Reads config
  // live each tick. See change: archive-sessions-lazy-load.
  const archiveSweeper = createArchiveSweeper({
    sessionManager,
    sessionArchive,
    isViewed: (id) => browserGateway.viewedSessionTracker.isViewedByAnyone(id),
  });


  // Resolve package version once at startup
  const __require = createRequire(import.meta.url);
  let pkgVersion = "unknown";
  try { pkgVersion = __require("../package.json").version ?? "unknown"; } catch {}
  const selfHostname = os.hostname();

  // Pending cold-start recovery offer (ask mode). Held so it replays to every
  // client that connects after start() broadcast it once — broadcastToAll at
  // cold start reaches nobody (clients attach later). Cleared server-side on
  // any resolving action (reopen or dismiss) so onConnect replay stops after
  // the first resolution ("shown once per dirty boot").
  // See change: fix-recovery-offer-dismiss-and-phantom-reopen.
  let pendingRecoveryOffer: import("@blackbelt-technology/pi-dashboard-shared/browser-protocol.js").RecoveryOfferMessage | null = null;

  // Send this server + discovered peers to new browser connections
  browserGateway.onConnect = (ws) => {
    const selfServer = buildSelfServer({
      host: selfHostname,
      port: config.port,
      piPort: config.piPort,
      version: pkgVersion,
      fingerprint: serverIdentity.fingerprint,
      name: loadConfig().dashboardName || selfHostname.replace(/\.local$/i, ""),
    });
    const all = [selfServer, ...Array.from(peerServers.values())];
    browserGateway.sendToClient(ws, { type: "servers_discovered", servers: all });
    if (pendingRecoveryOffer) browserGateway.sendToClient(ws, pendingRecoveryOffer);
  };

  // Dismissing a recovery offer is a resolving action: null the held offer so
  // onConnect stops replaying it. The gateway already consumed the on-disk
  // liveness markers for the dismissed ids, so a full restart won't re-offer.
  // See change: fix-recovery-offer-dismiss-and-phantom-reopen.
  browserGateway.onRecoveryDismiss = () => {
    pendingRecoveryOffer = null;
  };

  // Reopen (resume_session) is likewise a resolving action: null the held
  // offer so onConnect stops replaying it after the first resolution.
  // See change: fix-recovery-offer-dismiss-and-phantom-reopen.
  browserGateway.onRecoveryResolve = () => {
    pendingRecoveryOffer = null;
  };
  // The resume handler refuses a `continue` reopen while a candidate's liveness
  // is still unresolved (grace window open), closing the Class-2 double-spawn
  // race even for non-UI clients. Membership in `liveRecoveryCandidates` IS the
  // pending signal: dead candidates leave when the window finalizes (map clear),
  // reattached ones leave on retract. See change: fix-recovery-offer-bridge-liveness-gate.
  browserGateway.isRecoveryLivenessPending = (sessionId: string) =>
    liveRecoveryCandidates.has(sessionId);

  // Epoch-ms deadline the ask-mode offer carries so the client can render a
  // non-actionable "verifying…" state until Class-2 liveness is finalized.
  // Set once at broadcast; reused when an offer is rebuilt on retract.
  let recoveryGraceUntil: number | undefined;

  // Build a recovery_offer wire message from the eligible candidate set.
  // See change: fix-recovery-offer-bridge-liveness-gate.
  function buildRecoveryOffer(
    candidates: DashboardSession[],
  ): import("@blackbelt-technology/pi-dashboard-shared/browser-protocol.js").RecoveryOfferMessage {
    return {
      type: "recovery_offer",
      candidates: candidates.map((s) => ({
        sessionId: s.id,
        name: s.name,
        cwd: s.cwd,
        model: s.model,
        liveEpoch: s.liveEpoch,
      })),
      graceUntil: recoveryGraceUntil,
    };
  }

  // Retract a still-pending recovery candidate proven alive (keeper reclaim or
  // bridge reattach). Idempotent: no-op once the candidate has left the eligible
  // set (already retracted, or the grace window finalized the map). Consumes the
  // on-disk liveness marker exactly like dismiss / clean stop, so a later cold
  // boot with no NEW unclean shutdown does not re-offer it. When an offer was
  // already broadcast, the held/replayed offer is rebuilt so a client connecting
  // afterward never sees the retracted candidate.
  // See change: fix-recovery-offer-bridge-liveness-gate.
  function retractRecoveryCandidate(sessionId: string, reason: string): void {
    const cand = liveRecoveryCandidates.get(sessionId);
    if (!cand) return;
    liveRecoveryCandidates.delete(sessionId);
    if (cand.sessionFile) metaPersistence.setLiveness(cand.sessionFile, { live: false });
    console.info(
      `[recovery] retracted candidate ${sessionId} (${reason}); ${liveRecoveryCandidates.size} still pending`,
    );
    if (!recoveryOfferBroadcast) return;
    if (liveRecoveryCandidates.size === 0) {
      pendingRecoveryOffer = null;
      browserGateway.broadcastToAll(buildRecoveryOffer([]));
    } else {
      pendingRecoveryOffer = buildRecoveryOffer([...liveRecoveryCandidates.values()]);
      browserGateway.broadcastToAll(pendingRecoveryOffer);
    }
  }

  // Plugin pi-message dispatch registry + raw-event subscribers.
  // Populated by ServerPluginContext.registerPiHandler / onEvent (see the
  // createContext block below); consumed by wireEvents — `plugin_pi_message`
  // envelopes route to handlers by messageType; every `event_forward` fans
  // out to raw-event subscribers. See change: add-goal-continuation-plugin.
  const pluginPiHandlers = new Map<string, Array<(msg: unknown, sessionId: string) => void>>();
  const pluginRawEventSubs = new Set<(sessionId: string, event: unknown) => void>();
  // Plugin session-end subscribers (ServerPluginContext.onSessionEnded). Fired
  // from sessionManager.onUnregister via wireEvents — the transport-independent
  // death signal, even when no terminal pi event was forwarded.
  // See change: finalize-automation-run-on-session-death.
  const pluginSessionEndSubs = new Set<(sessionId: string) => void>();
  // Plugin status-ended subscribers (ServerPluginContext.onSessionStatusEnded). Fired
  // from sessionManager.onEnded via wireEvents on EVERY end transition (unregister,
  // status set to ended, end-reason re-fire; not a relocation). Handlers are idempotent.
  // See change: move-subagents-to-plugin (D4).
  const pluginSessionStatusEndSubs = new Set<(sessionId: string) => void>();
  // Post-boot plugin discovery (refreshPluginDiscovery + local-scope detection); built right
  // after the boot `loadServerEntries` pass. See change: decouple-plugins-from-core (5.5, 5.9).
  let pluginDiscovery: PluginDiscoveryWiring | undefined;
  // Plugin shutdown subscribers (ServerPluginContext.onShutdown). Dispatched
  // in server stop() at the exact point the goal supervisor disposes today —
  // BEFORE piGateway.stop() tears bridges down — so plugin backoff timers /
  // supervisors are disposed before bridge-teardown deaths can reach them.
  // See change: relocate-goal-product-to-plugin (D1-#8).
  const pluginShutdownSubs = new Set<() => void>();
  // Plugin session-ownership-resolution subscribers, keyed by owning plugin id
  // so a plugin is notified ONLY for its own resolved sessions
  // (ServerPluginContext.onSessionResolved). Fired by wireEvents on register,
  // before first-event forwarding + pending-prompt dispatch.
  // See change: detach-automation-goal-from-core.
  const pluginSessionResolvedSubs = new Map<
    string,
    Set<(sessionId: string, pluginRef: Record<string, unknown>) => void>
  >();
  // Host-owned cross-plugin service registry backing ServerPluginContext
  // provide/consume. One instance shared across every plugin context; the
  // loader's topological order guarantees a provider's registerPlugin runs
  // before a dependent's consume. In-process only.
  // See change: register-plugin-automation-events.
  // Records the PROVIDER plugin per key and enforces service-key
  // ownership (provider id MUST equal <source>). Host-set entries
  // (`.set`) carry provider "host". See change: harden-git-terminal-plugin-boundaries (D16).
  const pluginServiceRegistry = createPluginServiceRegistry();
  // Manifest `emits` per plugin, recorded at context creation. A plugin's types
  // count only while it is LOADED (status store, live), so an unloaded or
  // disabled provider's types leave every allowlist at once.
  const pluginManifestEmits = new Map<string, readonly string[]>();
  const loadedManifestEmits = (pluginId: string): readonly string[] | undefined =>
    getPluginStatusStore().getStatus(pluginId)?.loaded === true ? pluginManifestEmits.get(pluginId) : undefined;
  // Manifest `consumesServicePrefix` per plugin (same lifecycle as `emits`):
  // the namespace whose providers widen that plugin's emit allowlist.
  // See change: decouple-automation-plugin-core-hooks.
  const pluginServicePrefixes = new Map<string, string>();
  const loadedServicePrefix = (pluginId: string): string | undefined =>
    getPluginStatusStore().getStatus(pluginId)?.loaded === true ? pluginServicePrefixes.get(pluginId) : undefined;
  // Read-only lookup for the consuming plugin's action registry subset check.
  pluginServiceRegistry.set("host.pluginManifestEmits", loadedManifestEmits);
  // Host-provided known-folder set for plugin cwd validation: session cwds ∪
  // pinned directories, as a LIVE getter (not a boot-time snapshot) so plugins
  // see folders added later. kb-plugin consumes this to guard its /api/kb/*
  // routes against arbitrary-path indexing — a session-less worktree appears
  // only via pinned dirs, unreachable from the plugin sessionManager surface.
  // See change: add-kb-folder-slot.
  // The ONE known-set function: core git/openspec/folder-project route admission uses it
  // too. See change: core-cwd-admission.
  const knownFolderCwds = (): string[] => listKnownFolderCwds({ sessionManager, preferencesStore });
  pluginServiceRegistry.set("host.knownFolderCwds", knownFolderCwds);
  // `indeterminate` plugin cwd admissions (a git probe that did not complete)
  // are worth a log line — today they are invisible — but throttled per cwd and
  // LRU-bounded. Plugins pass this as `admitCwd`'s `onIndeterminate`.
  // See change: harden-plugin-cwd-admission (D7).
  const cwdAdmissionLogger = createIndeterminateLogger({ warn: (m) => console.warn(m) });
  pluginServiceRegistry.set("host.cwdAdmissionOnIndeterminate", cwdAdmissionLogger);
  // Cwd admission of the file-family routes, live preview and `watch_files`: the same known set and
  // indeterminate logger as the plugin / git / openspec routes. See change: core-file-cwd-admission.
  const fileRouteAdmission: RouteAdmissionDeps = {
    knownCwds: knownFolderCwds,
    admitOptions: { onIndeterminate: cwdAdmissionLogger },
  };
  // Editor-pane changed-on-disk watch: the browser declares its open files via
  // `watch_files`; the server watches exactly those and pushes `file_changed`.
  // Torn down on disconnect so no fd leaks. See change: split-editor-workspace.
  // The cwd is admitted through the shared guard (change: core-file-cwd-admission).
  const watchFiles = createWatchFilesHandler({
    routeAdmission: fileRouteAdmission,
    manager: createFileWatchManager(),
    onChange: (sessionId, path) => browserGateway.broadcast({ type: "file_changed", sessionId, path }),
  });
  browserGateway.registerHandler("watch_files", (msg: WatchFilesMessage, ws) => {
    // The gateway does not await custom handlers: a rejection must not escape it.
    watchFiles.handle(msg, ws).catch((err: unknown) => {
      console.warn(`[watch_files] handler failed: ${(err as Error)?.message ?? err}`);
    });
  });
  browserGateway.registerDisconnectHandler((ws) => watchFiles.onDisconnect(ws));
  // pi's project-trust rule as a SESSION applies it (recorded decision, else
  // `defaultProjectTrust`), consumed by mcp-client to decide whether a
  // folder's `.pi/mcp.json` is active. Resolved once; an unresolvable pi reads
  // every project as untrusted. See change: migrate-mcp-to-pi-builtin (D3).
  // Durable dashboard trust is mirrored into pi's `project_trust` through a
  // server-written snapshot (rebuilt now from the persisted stores, so a crash
  // between a revoke's two writes heals at boot). See change: mirror-dashboard-trust-to-pi.
  // Server-lifetime ("live") trust: session worktree trust, session grants, YOLO
  // roots. Counted into the snapshot as `liveCount` only; the YOLO controller is
  // constructed further down, so it is read through a late-bound reference.
  // See change: mirror-dashboard-trust-live-remote.
  let yoloForLiveTrust: YoloController | undefined;
  const piTrustLive = createPiTrustLiveProvider({
    getConfig: () => loadConfig().piTrustMirror,
    listSessionTrust: listSessionWorktreeTrust,
    listSessionGrants: () => listAccessGrants().filter((g) => g.scope === "session"),
    getYolo: () => yoloForLiveTrust,
  });
  const piTrustMirror = createPiTrustMirrorService({
    getConfig: () => loadConfig().piTrustMirror,
    listPinned: () => preferencesStore.getPinnedDirectories(),
    listWorkspaceFolders: () => preferencesStore.getWorkspaces().flatMap((w) => w.folders),
    listWorktreeTrust: listPersistedWorktreeTrust,
    listPersistedGrants: () => listAccessGrants().filter((g) => g.scope === "project"),
    live: piTrustLive,
  });
  setPiTrustMirror(piTrustMirror);
  try {
    piTrustMirror.rebuildAtBoot();
  } catch (err) {
    console.warn(`[pi-trust-mirror] boot snapshot rebuild failed: ${(err as Error)?.message}`);
  }
  // Any source change refreshes the snapshot (coalesced); operator revokes additionally
  // go through the ordered `revoke` path in their handlers.
  let mirrorRefreshQueued = false;
  const queueMirrorRefresh = (): void => {
    if (mirrorRefreshQueued) return;
    mirrorRefreshQueued = true;
    setImmediate(() => {
      mirrorRefreshQueued = false;
      piTrustMirror.refresh();
    });
  };
  preferencesStore.onPinsChanged?.(queueMirrorRefresh);
  preferencesStore.onWorkspacesChanged(queueMirrorRefresh);
  setGrantsChangedListener(queueMirrorRefresh);
  setTrustChangedListener(queueMirrorRefresh);
  // Session entries never reach disk, so their listeners recompute the live count
  // synchronously (the snapshot is rewritten before the action reports success).
  setSessionGrantsChangedListener(() => piTrustMirror.noteLiveChanged());
  setSessionTrustChangedListener(() => piTrustMirror.noteLiveChanged());
  const hostProjectTrust = await loadHostProjectTrustService();
  pluginServiceRegistry.set("host.isProjectTrusted", hostProjectTrust.isProjectTrusted);
  pluginServiceRegistry.set("host.projectTrustSource", hostProjectTrust.projectTrustSource);
  pluginServiceRegistry.set("host.piTrustCoverInteractive", () => loadConfig().piTrustMirror.coverInteractive);
  // cwd-policy as the spawn funnel composes it, so the team plugin can refuse a
  // start whose skill set the policy would narrow. See change: add-team-skill-access (D7).
  pluginServiceRegistry.set("host.resolveCwdPolicy", (cwd: string) => cwdPolicyRegistry.resolve(cwd));
  // Authenticated loopback REST for plugins (fixed allowlist; per-request local proof, token never exposed).
  // See change: add-agent-teams-openspec (D4/D8).
  pluginServiceRegistry.set(HOST_LOCAL_REQUEST_KEY, createHostLocalRequest({ getToken: () => localToken, host: config.host, getPort: () => httpListenPort }));
  // `@role` default model: re-mirror into pi when its resolution moves (roles
  // watcher calls this), and expose the ref for the Roles "used by" list.
  // See change: default-model-follows-role (D4, D5).
  // The alias default resolves through `model.aliases`, so the baseline is
  // seeded on the FIRST `@` provider registration below (not here, before
  // plugins load) — an ordinary restart never rewrites pi's settings.json.
  const piDefaultRemirror = createPiDefaultRemirror({ readDashboardConfig: loadConfig });
  setActivePiDefaultRemirror(piDefaultRemirror);
  pluginServiceRegistry.set("host.remirrorPiDefaults", () => piDefaultRemirror.remirror());
  pluginServiceRegistry.set("host.defaultModelRef", () => piDefaultRemirror.defaultModelRef());
  // Generic alias seam: ONE host-owned provider slot per prefix (plugins register
  // through `ctx.registerAliasProvider`), published as the host facade under
  // `model.aliases` (a plugin `provide` cannot overwrite a host key). The FIRST
  // registration of the `@` prefix seeds the pi-default mirror so the seed sees
  // the provider (a same-plugin re-register never re-seeds).
  // See change: extract-roles-from-core (D2, D4).
  const aliasProviders = createAliasProviderRegistry({ onFirstRegister: seedOnFirstAtProvider(piDefaultRemirror) });
  pluginServiceRegistry.set(MODEL_ALIASES_SERVICE, aliasProviders.facade);
  // Core consumers (spawn choice, brief, completion test) read the same facade per call.
  setModelAliases(aliasProviders.facade);
  // providers.json write seam for trusted plugins, on the write chain shared
  // with provider CRUD. See change: extract-roles-from-core (D6).
  const providersFileService = createProvidersFileService();
  // Operator-visible (global + global-package) skills for the team plugin's
  // admin skill picker. Never project-local. See change: add-team-skill-access (D11).
  pluginServiceRegistry.set("host.listOperatorSkills", async () =>
    listGlobalSkills(path.join(os.homedir(), ".pi", "agent")).map((s) => ({
      name: s.name,
      description: s.description ?? "",
      path: path.dirname(s.filePath),
      source: "global" as const,
    })),
  );
  // Host services consumed by mcp-server-plugin. Registered HERE because the
  // plugin must verify a device bearer WITHOUT going through the global
  // `onRequest` hook — `/mcp` deliberately does not trust
  // `request.isAuthenticated`, so it needs the registry directly.
  // See change: add-dashboard-mcp-server.
  const deviceTokenServices = createDeviceTokenServices(pairedDeviceRegistry);
  pluginServiceRegistry.set(
    "host.verifyDeviceToken",
    // The request is optional (the plugin host services receive none today): absent → non-proven, fail closed.
    deviceTokenServices.verifyDeviceToken,
  );
  // Tier-aware service board entry (change: expand-mcp-tiered-surface, D1).
  // A NEW key, not a signature change to the old one: `mcp-server-plugin` is
  // published separately and may run against an older/newer host. The plugin
  // consumes this when present and otherwise falls back to
  // `host.verifyDeviceToken` with `tier: "operate"`.
  pluginServiceRegistry.set(
    "host.verifyDeviceTokenTier",
    deviceTokenServices.verifyDeviceTokenTier,
  );
  // Prefers the BOUND port, falls back to the CONFIGURED one.
  //
  // Both halves are needed. Plugins consume this during `registerPlugin`, which
  // runs before `fastify.listen`, so the bound address is still null then and a
  // bound-only getter would silently yield nothing (mcp-server-plugin would
  // provision a URL hardcoded to 8000 regardless of `--port`). `config.port` is
  // known at load and is right for every case except `port: 0`, where the
  // caller must read the getter again after listen to learn the real port.
  pluginServiceRegistry.set("host.httpPort", (): number | null => {
    const addr = fastify.server.address();
    if (addr && typeof addr === "object") return addr.port;
    return config.port || null;
  });

  // `sessionId` comes from the gateway's socket key, never from `msg`. A
  // plugin that attributes a message to a session (e.g. minting a session-
  // scoped credential) depends on that being unspoofable.
  // See change: add-dashboard-mcp-server.
  function dispatchPluginPiMessage(messageType: string, msg: unknown, sessionId: string): void {
    const arr = pluginPiHandlers.get(messageType);
    if (!arr) return;
    for (const h of arr) {
      try { h(msg, sessionId); } catch (err) { console.error("[plugin-pi-handler]", messageType, err); }
    }
  }
  // Private plugin request/reply lane: one handler per (pluginId, type), reply
  // sent host-internally on the requesting socket (not the priority-gated
  // sendExtensionMessage). See change: expose-plugin-credential-and-oauth-seams (D7).
  const pluginRequestLane = createPluginRequestLane(
    (sessionId, msg) => piGateway.sendToSession(sessionId, msg),
    // A hub-local-only reply is delivered only to the socket that passed the gate (see the lane).
    { currentChannel: (sessionId) => piGateway.channelOf(sessionId) },
  );
  // Forward the SENDING socket's own origin + channel (never `originOf(sessionManager.get(id))` /
  // `channelOf(id)`, which follow the routing entry and the recorded session, not the sender).
  // See change: harden-bridge-session-claim (D3).
  function dispatchPluginRequest(sessionId: string, msg: PluginRequestMessage, conn?: GatewayConn): void {
    pluginRequestLane.handle(sessionId, msg, conn).catch((err) => {
      console.error("[plugin-request]", err);
    });
  }
  function dispatchPluginRawEvent(sessionId: string, event: unknown): void {
    for (const h of pluginRawEventSubs) {
      try { h(sessionId, event); } catch (err) { console.error("[plugin-onEvent]", err); }
    }
  }
  // Fan session deaths to plugin subscribers (ServerPluginContext.onSessionEnded)
  // — including the goal plugin's supervisor, now the goal product's own sub.
  function dispatchPluginSessionEnded(sessionId: string): void {
    for (const h of pluginSessionEndSubs) {
      try { h(sessionId); } catch (err) { console.error("[plugin-onSessionEnded]", err); }
    }
    pluginDiscovery?.onSessionEnded();
  }
  // Record what a loaded plugin owns (manifest `eventTypes`, tool-renderer claims) so the
  // store/delivery policies it registers apply to its own types and claimed tools only.
  // Reuses the bridge ownership table builder. See change: move-subagents-to-plugin (D1, D3).
  function recordPluginPolicyOwnership(plugin: Parameters<typeof buildPluginOwnership>[0][number]): void {
    const own = buildPluginOwnership([plugin]);
    getPluginPolicyRegistry().setOwnership(plugin.manifest.id, {
      eventTypes: Object.keys(own.eventTypes),
      tools: Object.keys(own.toolClaims),
    });
  }
  function dispatchPluginSessionStatusEnded(sessionId: string): void {
    for (const h of pluginSessionStatusEndSubs) {
      try { h(sessionId); } catch (err) { console.error("[plugin-onSessionStatusEnded]", err); }
    }
  }
  // ctx.appendEvent: store + broadcast an event of a type the calling plugin owns
  // (manifest `eventTypes`); store WITHOUT broadcast while the session replays,
  // like the core tool-call heal. Anything else is refused and counted, never thrown.
  // See change: move-subagents-to-plugin (D4).
  const appendPluginOwnedEvent = createPluginEventAppender({
    registry: getPluginPolicyRegistry,
    eventStore,
    isReplaying: (sessionId) => replayState.controller.replayingSessions.has(sessionId),
    broadcastEvent: (sessionId, seq, event) => browserGateway.broadcastEvent(sessionId, seq, event),
  });
  // A bridge registered: a cwd not yet scanned may carry local-scope plugins. Deferred one tick so the
  // session is in the manager's active list. See change: decouple-plugins-from-core (task 5.9).
  function dispatchSessionRegisteredCwd(cwd: string): void {
    setImmediate(() => pluginDiscovery?.onSessionRegistered(cwd));
  }
  // Notify a resolved session's OWNING plugin only. Routed by ownerId so no
  // plugin sees another's ref. See change: detach-automation-goal-from-core.
  function dispatchPluginSessionResolved(
    ownerId: string,
    sessionId: string,
    pluginRef: Record<string, unknown>,
  ): void {
    const set = pluginSessionResolvedSubs.get(ownerId);
    if (!set) return;
    for (const h of set) {
      try { h(sessionId, pluginRef); } catch (err) { console.error("[plugin-onSessionResolved]", err); }
    }
  }



  // Push fan-out: built ONLY when explicitly enabled (Decision 6), and always
  // passed together with `viewedSessionTracker` (Decision 7).
  // See change: add-server-push-notifications.
  // A push init failure (e.g. unwritable VAPID file) must never take the
  // dashboard down: log it, leave push disabled, report it in push.errors.
  let pushService: PushService | null = null;
  let pushInitError: string | null = null;
  if (config.push?.enabled === true) {
    try {
      pushService = createPushService({
        config: config.push,
        dataDir: CONFIG_DIR,
        getSession: (id) => sessionManager.get(id),
        selfPort: () => {
          const addr = fastify.server.address();
          return addr && typeof addr === "object" ? addr.port : null;
        },
      });
    } catch (err) {
      const code = (err as { code?: unknown })?.code;
      pushInitError = `push init failed (${typeof code === "string" ? code : "error"}); push disabled`;
      console.error(`[push] ${pushInitError}`);
    }
  }

  // Wire up event forwarding from pi gateway to browser gateway
  // D8: bridges whose extension differs from the active runtime's get one
  // `/reload` (through the same ladder as the reload button), once idle.
  // Electron only: validated PI_DASHBOARD_EXTENSION_DIR set at spawn.
  // The reload rides the shared busy rule + queue (dispatchReload); the guard
  // marks the runtime reloaded only on the terminal `completed`.
  // See change: fix-reload-during-run.
  const extensionReloadGuard = createExtensionReloadGuard({
    active: () => activeExtension,
    reload: (sid, onTerminal) => {
      console.log(`[runtime-overlay] extension identity differs → /reload session=${sid} runtime=${activeExtension?.runtimeId}`);
      return dispatchReload(sid, { trigger: "extension-identity", onTerminal: (_s, ok) => onTerminal(ok) });
    },
    onMismatch: (sid, detail) => console.warn(`[runtime-overlay] ${detail} session=${sid}`),
  });

  // Name the grant store this dashboard writes (exclusive-create, never overwritten);
  // announced to each bridge on registration. See change: ask-agent-file-access-in-chat.
  ensureGrantStoreId();
  // Live-only in-flight hint + route answer counters shared by the event wiring,
  // the tool-result route and `/api/health`. See change:
  // distinguish-tool-result-pending-vs-gone (D2, D6).
  const inFlightToolCalls = createInFlightToolCalls();
  const toolResultStats: ToolResultStats = { pending: 0, gone: 0 };
  // Credential vault: store + delivery hub. The hub answers bridge sync
  // requests and pushes on every vault write / config change; values travel only
  // on the session-private bridge lane. See change: add-credential-vault.
  const vaultStore = createVaultStore({ codec: getCredentialCodec("vault") });
  // ACME DNS-01 certificate source: solver secrets live in this vault (kind `tls-solver`).
  // GC of orphaned namespaces/account keys runs once at start. See change: add-acme-dns01-certs.
  configureAcmeRuntime({ credentials: createAcmeCredentials(vaultStore) });
  acmeGc().catch(() => undefined);
  // Remembered projects for the vault project picker; a sibling of vault.json, created on the first recorded project.
  const vaultProjects = createVaultProjects({ file: path.join(path.dirname(vaultStore.filePath), "vault-projects.json") });
  const vaultDelivery = createVaultDeliveryHub({
    store: vaultStore,
    projects: vaultProjects,
    getOrigin: (sessionId) => {
      const session = sessionManager.get(sessionId);
      return session ? originOf(session) : undefined;
    },
    send: (sessionId, msg) => piGateway.sendToSession(sessionId, msg),
    isSessionConnected: (sessionId) => piGateway.getConnectedSessionIds().includes(sessionId),
    isDeliveryEnabled: () => loadConfig().vault.deliveryEnabled,
    getGraceHours: () => loadConfig().vault.offlineGraceHours,
    // What the hub itself observed about each socket, and the registry's view of the device behind it
    // (prove-vault-bridge-tls D3-D5). A TLS-admitted channel also needs the switch live-on.
    getChannel: (sessionId) => piGateway.channelOf(sessionId),
    getDeviceTrust: (deviceId) => pairedDeviceRegistry.deviceTrust(deviceId),
    isTlsBridgesLive: tlsBridgesLive,
    exposurePending: () => pairedDeviceRegistry.exposurePending(),
  });
  // Sudo credential prompt: in-memory relay (never persists a password); the bridge must also pass the
  // vault trust predicate. See change: add-sudo-credential-prompt.
  const sudoCredential = createSudoCredentialRelay({
    browsers: browserGateway.sudoSeam,
    sendToBridge: (sessionId, msg) => piGateway.sendToSession(sessionId, msg),
    isBridgeTrusted: (sessionId) => vaultDelivery.isBridgeTrusted(sessionId),
    cacheMinutes: () => loadConfig().sudoCredentialPrompt.cacheMinutes,
  });
  browserGateway.setSudoCredentialRelay(sudoCredential);
  // Command-line sign-in from chat: same audience and bridge trust. See change: add-mid-turn-tool-oauth.
  const cliSignIn = createCliSignInRelay({
    browsers: browserGateway.sudoSeam,
    sendToBridge: (sessionId, msg) => piGateway.sendToSession(sessionId, msg),
    isBridgeTrusted: (sessionId) => vaultDelivery.isBridgeTrusted(sessionId),
  });
  browserGateway.setCliSignInRelay(cliSignIn);
  onVaultRoutingChanged = (sessionId, declared) => vaultDelivery.handleRegister(sessionId, declared);
  // Revoke, rotation, add and a first plaintext exposure withdraw within the push debounce (~150 ms).
  pairedDeviceRegistry.onChange(() => vaultDelivery.schedulePush());
  // Time-based expiry has no event: a 30 s sweep pushes only when a device LEFT the active set.
  const stopDeviceExpirySweep = startDeviceExpirySweep({
    activeIds: () => pairedDeviceRegistry.activeIds(),
    onLeft: () => vaultDelivery.schedulePush(),
  });
  // Manifest ownership sent to every bridge on register + checked on event_forward ingest.
  // Built eagerly once: the first discovery is a synchronous scan the register path must not pay.
  // See change: move-subagents-to-plugin (D1).
  const pluginOwnership = createPluginOwnership(() => discoverPlugins());
  pluginOwnership.table();
  wireEvents({
    pluginOwnership,
    replayState,
    inFlightToolCalls,
    vaultDelivery,
    sudoCredential,
    cliSignIn,
    // Lazy: `yolo` is constructed further down; a pre-init call throws and the
    // handler declines. See change: yolo-covers-agent-path-gate.
    decideAgentPath: (p) =>
      yolo.decideAgentPath({
        path: p,
        hostGateMode: resolveHostGateMode(process.env.PI_DASHBOARD_HOST_GATE, liveHostGateMode()).mode,
      }),
    onBridgeRegister: (sid, identity, sessionFile) => {
      const outcome = extensionReloadGuard.onRegister(sid, identity, sessionFile);
      if (outcome !== "skipped") {
        console.log(`[runtime-overlay] bridge register session=${sid} extension=${identity?.dir ?? "(none)"} outcome=${outcome}`);
      }
    },
    sessionManager,
    remoteTranscriptStore,
    eventStore,
    fitWorkerPool,
    piGateway,
    browserGateway,
    sessionOrderManager,
    preferencesStore,
    isCompletedFirst: () => config.completedFirst ?? false,
    isQuestionFirst: () => config.questionFirst ?? false,
    pendingForkRegistry,
    directoryService,
    knownSessionIds,
    pendingDashboardSpawns,
    pendingAttachRegistry,
    pendingWorktreeBaseRegistry,
    pendingPluginRefRegistry,
    pendingPrincipalOwnerRegistry,
    dispatchPluginSessionResolved,
    pendingInitialPromptRegistry,
    viewedSessionTracker: browserGateway.viewedSessionTracker,
    ...(pushService ? { pushDispatcher: pushService.dispatcher } : {}),
    pendingClientCorrelations,
    pendingPromptAcks,
    dispatchPluginPiMessage,
    dispatchPluginRequest,
    // D9: the bridge reserve-path pair; late-bound (the stores are built after `wireEvents`).
    previewPathBridge: () =>
      previewPaths
        ? {
            reserve: {
              store: previewPaths,
              hasTier5Viewer: () => hasTier5Viewer(browserGateway.wss.clients),
              portRefusal: (port) => liveServerManager.portRefusal(port),
            },
            deviceTier: (deviceId) => pairedDeviceRegistry.list().find((d) => d.id === deviceId)?.tier,
            isSessionLive: (id) => piGateway.getConnectedSessionIds().includes(id),
          }
        : undefined,
    dispatchPluginRawEvent,
    dispatchPluginSessionEnded,
    dispatchPluginSessionStatusEnded,
    dispatchSessionRegisteredCwd,
    metaPersistence,
    liveEpoch,
    commitDraftRelay,
    customEventGroupResolver,
    sessionArchive,
    pendingArchiveIntents,
    // On-end archive of declared-disposable sessions. See change: archive-service-sessions-on-end.
    archiveSweeper,
  });

  // Auto-shutdown idle timer
  // Active terminals keep the server alive even when no pi sessions are
  // attached. See change: fix-terminal-half-height-dual-mount.
  const idleTimer = createIdleTimer(config, piGateway, () => terminalManager.list().length > 0);

  // Ephemeral boot-parent watch (D5). Created here so `stop()` can cancel it;
  // armed with the rest of the timers at the end of startup. The watch is a
  // no-op unless `--ephemeral` was passed (excluded by construction for
  // standalone / Electron-hosted servers).
  const ephemeralParentWatch = startEphemeralParentWatch({
    // Doubt-review fix (D5): a degenerate bootParentPid (≤ 1 — orphaned at
    // module load reparents to launchd/init) must not arm a kill decision
    // against init. Signal-wise pid 1 reads EPERM (alive), so this is leak-
    // direction hardening, made explicit rather than accidental.
    isEphemeral: () => config.ephemeral === true && bootParentPid > 1,
    isParentProvablyDead: () => isBootParentProvablyDead(),
    onParentDead: () => server.stop({ exitIntent: "ephemeral" }),
  });

  // Preview-shaped Hosts are answered by the route-less `previewApp` and never enter the dashboard app (D3).
  // Late-bound: the capability store the dispatch needs is built further down, before `listen`.
  // See change: serve-live-previews-on-capability-origin.
  let previewDispatch: PreviewDispatch | undefined;
  // Tier-5 pid store; late-bound like `previewDispatch` (the preflight hook is registered before the store exists).
  let previewPaths: PreviewPathStore | undefined;
  const fastify = Fastify({
    logger: false,
    serverFactory: previewServerFactory(() => previewDispatch) as never,
    keepAliveTimeout: MAIN_KEEP_ALIVE_TIMEOUT_MS,
    connectionTimeout: MAIN_CONNECTION_TIMEOUT_MS,
    // Add-ons feature ids embed a local package's absolute path (`pkg:local:/…`), which exceeds
    // find-my-way's default 100-char param limit (414). See change: addons-hub-folder-view.
    maxParamLength: 1024,
  });

  // Optional native TLS listener (off by default): a second `https.Server` that
  // dispatches into THIS Fastify instance — one route table, one gate chain, one
  // upgrade switch, two transports. Reconciled after `listen`; failure-isolated.
  // See change: add-tailscale-cert-tls (D1).
  let tlsUpgrade: ((req: import("node:http").IncomingMessage, socket: import("node:stream").Duplex, head: Buffer) => void) | null = null;
  const tlsListener = new TlsListener({
    dataRoot: path.join(os.homedir(), ".pi", "dashboard", "tls"),
    getTlsConfig: () => loadConfig().tls,
    beforeBind: (at) => {
      tlsBoundAt = at;
    },
    dispatch: {
      request: (req, res) => {
        fastify.server.emit("request", req, res);
      },
      upgrade: (req, socket, head) => {
        if (tlsUpgrade) tlsUpgrade(req, socket, head);
        else socket.destroy();
      },
      clientError: (err, socket) => {
        fastify.server.emit("clientError", err, socket);
      },
    },
  });

  // Route inventory (test-only): fires as each route registers, before listen,
  // so a caller can enumerate the full route set. See change:
  // expand-mcp-tiered-surface (D6).
  if (config.onRoute) {
    const collect = config.onRoute;
    fastify.addHook("onRoute", (route) => collect({ method: route.method, url: route.url }));
  }

  // Local credential edge stamp: registered BEFORE every other hook (including
  // the rate limiter) so no later hook can read an unverified request.
  // See change: loopback-credential-proof (D4).
  fastify.addHook("onRequest", async (request) => {
    localCredential.stamp(request.raw, {
      kind: "http",
      boundAt: (request.raw.socket as import("node:tls").TLSSocket).encrypted ? tlsBoundAt : httpBoundAt,
    });
  });

  // Global rate limiter. Two jobs: a real remote-caller ceiling, and making the
  // app recognizable to static analysis (`js/missing-rate-limiting` otherwise
  // flags every authenticated route handler). Loopback is allow-listed so
  // same-host callers (tests, CLI, local browser, pi sessions) are never
  // throttled; `/mcp` keeps its own stricter per-(ip, credential) throttle.
  await fastify.register(rateLimit, {
    global: true,
    max: 100_000,
    timeWindow: "1 minute",
    allowList: ["127.0.0.1", "::1"],
  });

  // Compression: gzip/deflate for HTTP responses. Critical for large client
  // bundles (~3 MB JS) served over tunnels like zrok which abort big transfers.
  // Brotli is intentionally disabled — zrok's free public proxy has been
  // observed to truncate/stream-reset `content-encoding: br` responses under
  // parallel browser load (curl succeeds, Chrome reports ERR_ABORTED 500).
  // gzip is universally supported and round-trips cleanly through zrok.
  // threshold=1024 skips tiny responses; global=true compresses all routes.
  await fastify.register(compress, {
    global: true,
    threshold: 1024,
    encodings: ["gzip", "deflate"],
  });

  // CORS: allow localhost, the active zrok tunnel URL, any *.share.zrok.io
  // host (so tunnel URL rotation doesn't break loads), and configured origins.
  //
  // Two critical correctness notes:
  // (1) Vite emits `<script type="module" crossorigin>` tags, which browsers
  //     always request in CORS mode — even when same-origin. If the server
  //     doesn't emit `Access-Control-Allow-Origin` for the request's own
  //     origin, the browser aborts the script with ERR_ABORTED 500. So when
  //     accessed via a tunnel URL, that URL MUST be in the allow list or all
  //     asset loads fail in the browser (while curl — which sends no Origin
  //     header — works fine). This is the exact failure mode that looked
  //     like a zrok problem for hours of debugging.
  // (2) On origin mismatch, return `cb(null, false)` (no CORS headers) rather
  //     than `cb(new Error(…), false)`. The latter causes @fastify/cors to
  //     surface the error as HTTP 500 on every asset — far worse than
  //     silently omitting CORS headers and letting the browser enforce its
  //     own same-origin policy.
  // (3) Both inputs are read from the mtime-gated config snapshot on every
  //     decision, NOT captured here. A gateway origin added at runtime has to
  //     apply without a restart, else the browser hits exactly the
  //     ERR_ABORTED module-script failure described in (1). See change:
  //     config-override-oauth-redirect-base (D15).
  const corsAllowedOrigins = () => liveCorsAllowedOrigins(config.corsAllowedOrigins ?? []);
  const corsTrustedNetworks = () => liveTrustedNetworks(config.resolvedTrustedNetworks ?? []);
  // The ONE live, mode-dependent admission list (`[]` under `pair`) every
  // admission site reads per request — never a boot copy.
  // See change: retire-trusted-networks-bypass (D1).
  const admissionList = () => admissionTrustedNetworks(config.resolvedTrustedNetworks ?? []);
  // Host-admission gate (issue #637, design D1/D4/D6) — the DNS-rebinding
  // defence. Under rebinding the attacker page is SAME-ORIGIN with the
  // dashboard, so its GETs carry no Origin and its peer is loopback: every
  // Origin/peer gate passes. The `Host` header is the one signal left, so the
  // gate keys on it — independently of Origin presence, OAuth, or network
  // trust. One shared state (refusal ring + rate-limited log, D5) and one
  // per-request context (mode resolved env-over-config, D4; every admission
  // input read LIVE through the snapshot, D6).
  const hostGateState = new HostGateState();
  // Rate-limited, secret-free line for the upgrade rejections no other gate
  // logs (bridge 400, auth 401, no-auth 403). One instance per server.
  // See change: harden-ios-safari-memory-and-ws-diagnostics (design D4).
  const wsUpgradeRejectLog = createWsUpgradeRejectLogger();
  const hostGateBootWarning = hostGateEnvWarning(process.env.PI_DASHBOARD_HOST_GATE);
  if (hostGateBootWarning) console.error(hostGateBootWarning);
  console.log(
    hostGateBootLine(
      process.env.PI_DASHBOARD_HOST_GATE,
      rawConfigHasHostGateMode(),
      resolveHostGateMode(process.env.PI_DASHBOARD_HOST_GATE, liveHostGateMode()).mode,
    ),
  );
  const getHostGateCtx = (): HostGateContext => ({
    admission: {
      allowedHosts: liveAllowedHosts(),
      publicBaseUrls: livePublicBaseUrls(),
      configuredOrigins: corsAllowedOrigins(),
      getLiveTunnelOrigins: liveTunnelOrigins,
      // Boot-time bind address (a restart field, so captured once — D6). An
      // IP bind is already covered by the IP-literal rule; this matters when
      // the bind is a NAME.
      bindHost: config.host,
      // Exact certificate names of the TLS listener (empty unless enabled + bound).
      tlsListenerNames: () => tlsListener.tlsListenerNames(),
      // The `live preview capability hosts` pattern row (D3): present whenever previews are on.
      livePreviewEnabled: () => getResolvedPreviewOrigins().enabled,
    },
    ...resolveHostGateMode(process.env.PI_DASHBOARD_HOST_GATE, liveHostGateMode()),
  });
  // Inputs of the preview-origin overlap checks (D12): live tunnels, TLS names and the static
  // admission classifier, so a label-shaped host that is already admitted is never shaped as a preview.
  setPreviewOriginsRuntime({
    tunnelOrigins: liveTunnelOrigins,
    tlsNames: () => tlsListener.tlsListenerNames(),
    classifyAdmittedHostname: (hostname) => classifyAdmittedHostname(hostname, getHostGateCtx().admission),
  });
  /**
   * The ONE origin-policy input, shared by the CORS plugin, the WS upgrade gate
   * and the mutating-REST gate. Built per decision (never captured) so tunnel
   * rotation and runtime config edits are seen identically by all three — a
   * second, hand-mirrored options object is exactly how admission and
   * readability drift apart. The host-admission fields ride the same object
   * (D6 of add-host-allowlist-admission) so `isHostAdmitted` and the tightened
   * `isSameOriginByHost` cannot drift from CORS either.
   * See change: fix-ws-origin-cswsh (D1).
   */
  const corsOpts = (): CorsOriginOptions => ({
    configuredOrigins: corsAllowedOrigins(),
    trustedNetworks: corsTrustedNetworks(),
    // The PRIMARY's URL, which is also what mints OAuth redirect URIs.
    getTunnelUrl,
    // Every OTHER live tunnel. Deliberately a separate input from
    // `getTunnelUrl`: widening who may READ a response must never widen
    // which single origin we mint OAuth URIs and set cookies for.
    // See change: add-zrok-custom-reserved-name (D4).
    getLiveTunnelOrigins: liveTunnelOrigins,
    // Opt-in zrok wildcard for CORS READS only (B19); admission forces it off.
    allowZrokWildcard: liveCorsAllowZrokWildcard(),
    allowedHosts: liveAllowedHosts(),
    publicBaseUrls: livePublicBaseUrls(),
    bindHost: config.host,
    tlsListenerNames: () => tlsListener.tlsListenerNames(),
    // Env-over-config, resolved the SAME way as the hook (D4): a mixed state
    // (env=report + config=enforce) must keep the Origin gate's report-only
    // behaviour in step with the hook, else the escape hatch only half-engages.
    hostGateMode: resolveHostGateMode(process.env.PI_DASHBOARD_HOST_GATE, liveHostGateMode()).mode,
  });
  // Prompt-capability issuance (design D1a): only browser-shaped connections,
  // judged against the LIVE CORS options on every connect. Installed here, not
  // at gateway construction, because it needs `corsOpts`.
  // See change: add-access-grant-dialog (tasks 2b.1, 3.2).
  browserGateway.setPromptCapabilityPolicy((headers) => shouldIssuePromptCapability(headers, corsOpts()));

  // Access-grant coordinator (design D3/D6/D8; tasks 6.1-6.3). Registers exactly
  // the planes add-access-grants-and-review made grantable, each writing THAT
  // change's store through the same writers the Access routes use. Every input
  // is read LIVE per denial. Installed for the containment gate and the
  // unknown-cwd site; observed from the network guard's one shared denial path.
  // See change: add-access-grant-dialog.
  const grantPlanes = new AccessPlaneRegistry();
  grantPlanes.register(createFilesystemPlane());
  grantPlanes.register(createCwdPlane({ pinDirectory: (dir) => preferencesStore.pinDirectory(dir) }));
  grantPlanes.register(
    createNetworkPlane({
      readTrustedNetworks: () => loadConfig().trustedNetworks ?? [],
      writeConfigPartial,
      networkTrustActive: () => effectiveTrustMode().mode === "legacy",
    }),
  );
  grantPlanes.register(
    createCorsPlane({ readRawCors: () => (readRawConfig().cors ?? {}) as Record<string, unknown>, writeConfigPartial }),
  );
  // Preview egress: an external https origin a restricted live preview may load, granted per project.
  // The dashboard's own origins (tunnels, public base URLs, configured CORS origins) are never grantable.
  // See change: improve-canvas-html-and-url-ux (D7).
  const previewEgressOwnOrigins = (): string[] =>
    [getTunnelUrl(), ...liveTunnelOrigins(), ...livePublicBaseUrls(), ...corsAllowedOrigins()].flatMap((u) => {
      try {
        return typeof u === "string" && u ? [new URL(u).origin] : [];
      } catch {
        return [];
      }
    });
  grantPlanes.register(createPreviewEgressPlane({ ownOrigins: previewEgressOwnOrigins }));
  // YOLO (design D13): consulted at the prompt point; the refusal ledger stops it
  // reversing an explicit deny. Environment activation is attempted once, at
  // boot, and refused outright in report mode or on any unusable root.
  const yolo = new YoloController({
    hostGateMode: () => resolveHostGateMode(process.env.PI_DASHBOARD_HOST_GATE, liveHostGateMode()).mode,
    isRefused,
  });
  yoloForLiveTrust = yolo;
  yolo.setChangeListener(() => piTrustMirror.noteLiveChanged());
  const yoloBoot = yolo.activateFromEnv(process.env[YOLO_ENV]);
  if (yoloBoot.ok) {
    const s = yoloBoot.session;
    console.warn(
      `[access-grant] YOLO active from ${YOLO_ENV}: ${s.unscoped ? "UNSCOPED" : s.roots.map((r) => r.path).join(", ")} (until the process ends)`,
    );
  } else if (yoloBoot.reason !== "unset") {
    console.warn(`[access-grant] ${YOLO_ENV} ignored, YOLO stays inactive: ${yoloBoot.reason}`);
  }
  const grantCoordinator = new GrantCoordinator({
    planes: grantPlanes,
    yolo,
    recordRefusal: (plane, subject) => {
      const r = recordRefusal(plane, subject);
      if (!r.ok) console.error(`[access-grant] refusal not recorded plane=${plane}: ${r.error}`);
    },
    broadcast: (msg) => browserGateway.broadcastToAll(msg),
    hostGateMode: () => resolveHostGateMode(process.env.PI_DASHBOARD_HOST_GATE, liveHostGateMode()).mode,
    promptEnabled: () => loadConfig().accessGrants?.promptEnabled === true,
    killSwitch: () => isGrantPromptKilled(),
    operatorChannels: () => promptChannelCount(),
  });
  installGrantCoordinator(grantCoordinator);
  browserGateway.registerHandler("grant_response", (msg) => {
    grantCoordinator
      .onResponse(msg)
      .then(() => storePiTrustChoiceOfVerdict(piTrustMirror, msg))
      .catch((err: unknown) => {
        console.error(`[access-grant] grant_response failed: ${(err as Error)?.message ?? err}`);
      });
  });
  // Access provisioning (change: add-access-provisioning): the registry wired to the gateway's
  // operator sockets (live capability AND operate tier), with its per-request expiry timers.
  const provisioning = installProvisioning({
    gateway: browserGateway,
    deps: {
      now: Date.now,
      grants: createDefaultProvisioningGrantStore(),
      // Same two calls as `storePiTrustChoiceOfVerdict`: store the choice, then refresh the snapshot.
      mirror: () => ({
        setChoice: (kind, folder, choice) => {
          piTrustMirror.setChoice(kind, folder, choice);
          piTrustMirror.refresh();
        },
      }),
      ladder: {
        killSwitch: () => isGrantPromptKilled(),
        promptEnabled: () => loadConfig().accessGrants?.promptEnabled === true,
        hostGateMode: () => resolveHostGateMode(process.env.PI_DASHBOARD_HOST_GATE, liveHostGateMode()).mode,
      },
    },
  });
  browserGateway.registerHandler("provision_response", provisioning.onResponse);
  // openspec-pipeline trust requests (change: dashboard-grant-pipeline-trust): the registry wired to the
  // operator sockets, admitting cwds against the same known set as the git / openspec routes. The two
  // WS handlers are registered below (literal calls: the bus-client verb-completeness test scans them).
  const knownFolderAdmission: RouteAdmissionDeps = {
    knownCwds: knownFolderCwds,
    admitOptions: { onIndeterminate: cwdAdmissionLogger },
  };
  const pipelineTrust = installPipelineTrust({
    gateway: browserGateway,
    admission: knownFolderAdmission,
    deps: {
      ladder: {
        killSwitch: () => isGrantPromptKilled(),
        promptEnabled: () => loadConfig().accessGrants?.promptEnabled === true,
        hostGateMode: () => resolveHostGateMode(process.env.PI_DASHBOARD_HOST_GATE, liveHostGateMode()).mode,
      },
    },
  });
  browserGateway.registerHandler("pipeline_trust_open", pipelineTrust.onOpen);
  browserGateway.registerHandler("pipeline_trust_response", pipelineTrust.onResponse);
  // The only way to record worktree-init trust. See change: worktree-init-confirm-over-ws.
  browserGateway.registerHandler(
    "worktree_init_confirm",
    createWorktreeInitConfirm({ gateway: browserGateway, admission: knownFolderAdmission }),
  );
  // A socket issued a prompt capability (a reloaded tab) gets the pending requests back: that socket only.
  browserGateway.setCapabilitySnapshot(pipelineTrust.snapshot);
  // REST refusals whose only fault is missing local proof: one bounded line per (route, reason) per window.
  // See change: close-container-loopback-impersonation (D6).
  const localProofRefusalLog = createLocalProofRefusalLogger();
  setLocalProofRefusalObserver((request) =>
    localProofRefusalLog.log({
      peer: request.ip,
      host: request.headers.host,
      method: request.method,
      route: request.routeOptions?.url,
      reason: "local_proof_required",
    }),
  );
  setNetworkDenialObserver((request) => {
    // `pair`: a network match grants nothing, so a denial is not a trust request
    // — the block event is still recorded (by the guard), but no network prompt
    // is raised; the operator is asked when the device knocks.
    // See change: retire-trusted-networks-bypass (D6).
    if (effectiveTrustMode().mode === "pair") return;
    grantCoordinator.onDenial(
      {
        plane: "network",
        rawSubject: request.ip,
        origin: "network-guard",
        channel: sourceChannel(request.ip),
        requestHoldsCapability: false,
      },
      false,
    );
  });
  // Registered BEFORE @fastify/cors so an enforced refusal carries no ACAO
  // (and before every Origin gate — a rebinding page's plain GETs carry no
  // Origin at all). Report-only default; `PI_DASHBOARD_HOST_GATE=enforce`
  // or `hostGate.mode` flips it. See change: add-host-allowlist-admission (D1).
  fastify.addHook("onRequest", createHostGate(getHostGateCtx, hostGateState, () => config.port));
  // Plugin capability routes: ONE evaluation per request, right after the host gate and before every other
  // admission check. A trusted plugin's verifier runs once for a GET/HEAD under its own registered prefix and
  // the outcome is stamped on the request (`request.capability`); the identity floor, auth plugin, universal
  // and per-route network guards and the identity road gate read only that stamp.
  // See change: add-plugin-capability-routes (D1).
  const capabilityRegistry = createCapabilityRegistry();
  const capabilityStamper = createCapabilityStamper(capabilityRegistry);
  fastify.addHook("onRequest", capabilityStamper.hook);
  fastify.addHook("onClose", async () => capabilityStamper.flush());
  // A plugin disabled at runtime stops admitting at once (its registrations are swept, not left to a restart).
  const stopCapabilityDisableSweep = onPluginsDisabled((ids) => {
    for (const id of ids) capabilityRegistry.releasePlugin(id);
  });
  fastify.addHook("onClose", async () => stopCapabilityDisableSweep());
  // Duplicate `pi_dash_*` cookie names → self-healing 400, directly after the host gate and before the CORS
  // observer / `@fastify/cors`, so the refusal carries no ACAO and precedes every origin gate. previewApp is exempt
  // by construction (own Fastify instance). See change: serve-live-previews-on-capability-origin (D10).
  fastify.addHook("onRequest", createDuplicateCookieGate());
  // Tier-5 opaque-origin preflight: answered for a VALID `/preview/<pid>/` before `@fastify/cors` denies `null` (D8, P6).
  fastify.addHook("onRequest", createPreviewPreflight(() => previewPaths));
  // A denied cross-origin Origin may raise a DEFERRED cors-plane prompt; after
  // the host gate so a host-refused request never prompts. Never alters the
  // response. See change: add-access-grant-dialog.
  fastify.addHook(
    "onRequest",
    createCorsDenialObserver(corsOpts, (deniedOrigin, ip) => {
      grantCoordinator.onDenial(
        {
          plane: "cors",
          rawSubject: deniedOrigin,
          origin: "cors-origin",
          channel: sourceChannel(ip),
          requestHoldsCapability: false,
        },
        false,
      );
    }),
  );
  await fastify.register(cors, {
    // Decision extracted to a pure, unit-tested helper (cors-origin.ts) so the
    // security-critical allow/deny logic is tested against the REAL code, not a
    // hand-mirrored copy. Trusted-network origins are allowed for LAN-to-LAN
    // switching; the `null`-origin refusal and unknown-origin rejection stand.
    // On mismatch return `cb(null, false)` (no CORS headers) rather than an
    // Error — the latter makes @fastify/cors 500 same-origin module-script
    // requests. See change: fix-remote-connect-cors-gates.
    origin: (origin, cb) => {
      cb(null, isCorsOriginAllowed(origin ?? undefined, corsOpts()));
    },
    credentials: true,
    methods: CORS_ALLOWED_METHODS,
  });
  // Close the rate-limiter's log window on a timer so the `suppressed <n>`
  // summary lands even when no further refusal arrives (D5). Unref'd: a
  // quiet server must not be kept alive by its own log limiter; cleared in
  // stop() so a create/stop cycle leaves nothing ticking.
  const hostGateFlushTimer = setInterval(() => hostGateState.flush(), 60_000);
  hostGateFlushTimer.unref();

  // Cross-site MUTATION gate (issue #625). CORS stops an attacker page from
  // READING a response; it does nothing to stop the request from happening, so
  // a blind `fetch("/api/…", {method:"POST", mode:"no-cors"})` from any site
  // reached every dashboard route. Registered AFTER the CORS plugin so a
  // refused cross-site request still carries no ACAO.
  // See change: fix-ws-origin-cswsh (D4).
  fastify.addHook("onRequest", createMutationOriginGate(corsOpts));

  // Baseline CSP (defense in depth). Report-only by default (non-breaking);
  // `PI_DASHBOARD_CSP=enforce` flips to enforcing once report-only is clean.
  // Skips proxied prefixes (/editor, /live) so their own policies stand.
  // See change: improve-content-editor (§7).
  // Trusted Types rides the same hook under its own `PI_DASHBOARD_TRUSTED_TYPES`
  // mode (also stamped into index.html as a meta). See change: harden-client-sinks (D7).
  const cspMode = resolveCspMode(process.env.PI_DASHBOARD_CSP);
  // Resolved ONCE (env → config `security.trustedTypes` → default); the same value feeds the headers and the
  // index.html meta. Each bad source warns once here, never per request. See change: enforce-trusted-types-default.
  const ttResolution = resolveTrustedTypesMode({
    env: process.env.PI_DASHBOARD_TRUSTED_TYPES,
    config: loadConfig().security?.trustedTypes,
    cspMode,
  });
  for (const w of ttResolution.warnings) console.warn(`[csp] Trusted Types: ${w.message}`);
  const trustedTypesMode = ttResolution.mode;
  registerCsp(fastify, cspMode, trustedTypesMode);

  // Register auth plugin if configured (must be before routes)
  // Decorate isAuthenticated once, up front, so both the bearer branch and the
  // OAuth plugin can read/set it without racing on the decorator.
  fastify.decorateRequest("isAuthenticated", false);
  // Cookie parsing/setting for the whole server, with or without OAuth providers
  // (login state, local-proof and device-session cookies). Registered once here;
  // BEFORE registerBearerAuth so its hook can read cookies.
  // See change: harden-trust-and-credential-boundaries (D0).
  await fastify.register(fastifyCookie);
  // Bearer device-auth branch — registered BEFORE the OAuth plugin so its
  // onRequest hook runs first and OAuth can early-return when already
  // authenticated. Additive (D5/D7); independent of whether OAuth is on.
  // Live-preview capability paths (change: retire-trusted-networks-bypass, D5).
  // The hook runs BEFORE the bearer / OAuth / identity hooks: a preview request
  // carries no cookie (opaque-origin frame), so it would otherwise be refused
  // there. It admits ONLY a valid `/live/<id>/~c/<token>/…` raw path.
  // Liveness is re-checked at every use, so a revoked device, an ended session
  // or a removed target is refused on its next request.
  // Late-bound live accessor from the auth plugin handle (built below): an OAuth session of a
  // removed / refused-public-IdP provider is not live. See change: close-security-map-high-findings (D3).
  let sessionProviderRejectedAccessor: ((provider: unknown) => boolean) | null = null;
  const sessionProviderRejected = (provider: unknown): boolean => sessionProviderRejectedAccessor?.(provider) ?? false;
  const capabilityPrincipalLive = (p: import("./live-server/live-capability.js").CapabilityPrincipal): boolean => {
    if (p.identityExpiresAt !== undefined && p.identityExpiresAt <= Date.now()) return false;
    // Minted on network trust alone: only valid while network trust still authenticates.
    if (p.kind === "network") return effectiveTrustMode().mode === "legacy";
    if (p.kind === "device") return pairedDeviceRegistry.isActive(p.deviceId);
    if (p.kind === "session" && p.session) return effectiveSessionTier(p.session, passkeyService, sessionProviderRejected) !== null;
    return true;
  };
  // Tier 3 pool (D5): the store's `onDelete` closes the listener of a deleted entry on EVERY deletion path.
  // Late-bound (`previewPool` is built just below the store it reads).
  const liveCapabilities = new LiveCapabilityStore({
    isTargetLive: (id) => liveServerManager.has(id),
    isPrincipalLive: capabilityPrincipalLive,
    onDelete: (entry, reason) => {
      previewPool?.onDelete(entry, reason);
      // The entry is gone: drop its "first admit" bookkeeping so observer state tracks live entries (D13, no leak across churn).
      if (entry.label) previewObserver?.forget(previewLogHash(entry.label));
    },
    getPreviewConfig: () => getResolvedPreviewOrigins(),
  });
  // Tier-3 network arm: the dashboard's own peer predicate over the LIVE admission list (`[]` under `pair`), read per request.
  const poolNetworkTrust = (peer: string, headers: Record<string, unknown>): boolean => isTrustedSource(peer, headers, admissionList(), localTrust);
  previewPool = createPreviewPool({
    principalLive: capabilityPrincipalLive,
    networkTrust: poolNetworkTrust,
    range: () => {
      const r = getResolvedPreviewOrigins();
      return r.enabled ? r.pool : undefined;
    },
    bindHost: () => config.host,
    findByPoolPort: (port) => liveCapabilities.findByPoolPort(port),
    revokeByPoolPort: (port, reason) => liveCapabilities.revokeByPoolPort(port, reason),
    touch: (grant) => void liveCapabilities.touch(grant.tokenId, grant.minterKey),
    manager: liveServerManager,
    proxyDeps: () => liveProxyDepsRef,
  });
  // Tier 5 (`/preview/<pid>/`, D8): one current pid per port target; liveness is re-checked at every use, so a revoked
  // holder / removed target / disabled previews drops the pid on its next request or sweep.
  const previewWs = createPreviewWsRegistry();
  previewPaths = new PreviewPathStore({
    onDrop: (reason, pid) => {
      liveLog(undefined, "pid dropped", { reason, h: previewLogHash(pid) });
      previewWs.closePid(pid); // in-flight HMR sockets die with the pid
    },
    targetIdForPort: (port) => liveServerManager.getByPort(port)?.id,
    isPortAllowed: (port) => liveServerManager.portRefusal(port) === null,
    isTargetLive: (id) => liveServerManager.has(id),
    isPrincipalLive: capabilityPrincipalLive,
    isEnabled: () => getResolvedPreviewOrigins().enabled,
  });
  previewPaths.start();
  // A device revoke closes its pool listeners at once (with their open sockets). Registered HERE, after the store exists: the
  // registry swallows a listener fault, so a handler registered earlier would silently do nothing (TDZ) for a revoke.
  pairedDeviceRegistry.onRevoked((deviceId) => liveCapabilities.revokeByDevice(deviceId));
  // An evicted preset / static target takes its tokens with it.
  liveServerManager.setEvictionListener((id) => {
    liveCapabilities.revokeByTarget(id);
    previewPaths?.revokeByTarget(id);
  });
  // Per-token egress state (markup scan, CSP reports, allow-once, project grants). Project grants are read
  // from their store on every CSP build, so a grant or revoke applies on the next response with no restart.
  const previewEgress = createPreviewEgress({
    getStatic: (id) => liveServerManager.getStatic(id),
    presetCwdOf: (id) => {
      const sessionId = liveServerManager.presetSessionOf(id);
      return sessionId ? sessionManager.get(sessionId)?.cwd : undefined;
    },
    projectKeyOf: (cwd) => {
      let real = cwd;
      try {
        real = realpathSync(cwd);
      } catch {
        /* keep the stated cwd */
      }
      return resolveMainPath(real) ?? real;
    },
    projectGrants: projectEgressGrants,
    allowOnce: (viewerId) => liveCapabilities.getAllowOnce(viewerId),
    ownOrigins: previewEgressOwnOrigins,
  });
  // Preview exposure (is the dashboard reachable from anywhere but this machine?). Drives the
  // scripts rule on restricted mints; a flip to `exposed` kills restricted scripted local-only
  // tokens and tells open viewers to re-mint. See change: improve-canvas-html-and-url-ux (D5).
  const previewExposure = createPreviewExposure({
    getBindHost: () => config.host,
    getEndpoints: () =>
      collectEndpoints({
        providerEndpoints: [getTunnelUrl(), ...liveTunnelOrigins()]
          .filter((u): u is string => typeof u === "string" && u.length > 0)
          .map((url) => ({ kind: "public" as const, url, tls: url.startsWith("https://") })),
        publicBaseUrls: livePublicBaseUrls(),
        port: config.port,
        tlsEndpoints: tlsListener.tlsListenerUrls(),
        includeLocal: false,
      }).map((e) => e.url),
    getConfigOverride: livePreviewExposureOverride,
  });
  wirePreviewExposure({
    exposure: previewExposure,
    capabilities: liveCapabilities,
    broadcast: (epoch) => browserGateway.broadcastToAll({ type: "preview_exposure_changed", epoch }),
  });
  // Detect the flip even when no request arrives (a tunnel connecting), within the viewers' 2 s budget.
  const previewExposureTimer = setInterval(() => previewExposure.current(), 1000);
  previewExposureTimer.unref();
  fastify.addHook("onClose", async () => clearInterval(previewExposureTimer));
  // A request carrying a forwarding header pins the exposure to `exposed` until restart (fails closed).
  fastify.addHook("onRequest", async (request) => {
    previewExposure.noteRequest(request.headers as Record<string, unknown>);
  });
  fastify.addHook("onRequest", createLiveCapabilityHook(liveCapabilities, previewPaths));
  registerBearerAuth(fastify, { registry: pairedDeviceRegistry });
  registerDeviceSessionRoutes(fastify, {
    registry: pairedDeviceRegistry,
    // `Secure` iff the resolved public origin is https (request.protocol is always
    // "http" behind a proxy), mirroring `pi_dash_token`.
    isSecure: () => resolveRedirectBase(config.port, config.authConfig?.redirectBaseUrl).base.startsWith("https:"),
  });
  // Principal-resolver dispatch (identity plane, D2). Registered AFTER the
  // device-bearer branch and BEFORE the OAuth plugin so a valid Keycloak
  // bearer authenticates instead of being rejected by the cookie hook. Inert
  // (no registered resolver) ⇒ returns immediately ⇒ behavior unchanged.
  // `redirectBaseUrl` is static boot config; only getTunnelUrl() inside
  // resolveRedirectBase is dynamic (and cheap), so capture the override once
  // rather than re-reading the config file on every authenticated request.
  const identityRedirectBaseOverride = config.authConfig?.redirectBaseUrl;
  // D23 break-glass: one-time code → short-lived operator bearer (in-memory).
  const breakGlass = new BreakGlass();
  let lastBreakGlassUseWarnAt = 0;
  // Principal behind a (plugin) WS upgrade's `Authorization` credential: the host's
  // own operator bearer first, else the trusted resolvers. null ⇒ unauthenticated.
  const resolveUpgradePrincipal = async (req: import("node:http").IncomingMessage): Promise<Principal | null> => {
    const authz = req.headers.authorization;
    const op = breakGlass.resolveBearer(authz);
    if (op) return op.principal;
    if (typeof authz === "string" && /^Bearer pi_op_/.test(authz)) return null;
    const ctx = buildAuthContext(
      {
        method: "GET",
        url: req.url ?? "/",
        ip: req.socket.remoteAddress ?? "",
        headers: req.headers as Record<string, string | string[] | undefined>,
        isAuthenticated: false,
      },
      resolveRedirectBase(config.port, identityRedirectBaseOverride).base,
    );
    const out = await dispatchResolvers(ctx, {
      resolvers: resolverRegistry.ordered(),
      timeoutMs: loadConfig().identity.resolverTimeoutMs,
      log: (msg) => console.warn(msg),
    });
    return out.kind === "claim" ? out.resolution.principal : null;
  };
  registerResolverHook(fastify, {
    registry: resolverRegistry,
    breakGlass,
    onBreakGlassUse: () => {
      if (Date.now() - lastBreakGlassUseWarnAt > 60_000) {
        lastBreakGlassUseWarnAt = Date.now();
        console.warn("[identity] local-operator (break-glass) bearer in use — sees every session");
      }
    },
    isEnforced: identityEnforced,
    timeoutMs: loadConfig().identity.resolverTimeoutMs,
    getPublicBase: () => resolveRedirectBase(config.port, identityRedirectBaseOverride).base,
    log: (msg) => console.warn(msg),
  });
  // D24 signed-out floor: registered right AFTER the resolver hook so
  // `request.principal` is settled. Enforced + no principal + no host-only local
  // token ⇒ every browser road (`/api/`, `/editor/`, `/live/`) except the
  // pre-auth set is 401, loopback included (D23). Inert ⇒ no-op.
  let lastLocalOperatorWarnAt = 0;
  fastify.addHook("onRequest", async (request, reply) => {
    const enforced = identityEnforced();
    const hasPrincipal = (request as { principal?: unknown }).principal != null;
    const hasLocalToken = hasLocalCredential(request.headers);
    const allowed = identityFloorAllows({ enforced, path: request.url, method: request.method, hasPrincipal, hasLocalToken, capabilityAdmitted: capabilityStampOf(request) !== null });
    if (!allowed) return reply.code(401).send({ success: false, error: "sign_in_required" });
    // D23 break-glass (local-token part): the host-only token with no
    // signed-in principal acts as the local operator on session roads.
    if (enforced && !hasPrincipal && hasLocalToken) {
      markLocalOperator(request);
      if (Date.now() - lastLocalOperatorWarnAt > 10 * 60_000) {
        lastLocalOperatorWarnAt = Date.now();
        console.warn("[identity] local-operator (break-glass) access via the host-only local token — sees every session");
      }
    }
  });
  // Native passkey users (user directory + WebAuthn ceremonies). Always
  // constructed (cheap: one small file read) so `/api/users` can report
  // "disabled"; inert until `auth.passkeys.enabled`, which the auth plugin
  // applies at register and on every reload. The RP context is the SAME
  // redirect-base resolution OAuth uses. See change: add-passkey-user-auth.
  const passkeyService = new PasskeyService({
    directory: new UserDirectory(),
    getRpContext: (override) => resolveRpContext(config.port, override),
  });
  passkeyService.configure(config.authConfig);
  let oauthLoginAccessor: (() => boolean) | null = null;
  if (config.authConfig) {
    const authHandle = await registerAuthPlugin(fastify, {
      authConfig: config.authConfig,
      port: config.port,
      resolvedTrustedNetworks: config.resolvedTrustedNetworks,
      readAdmissionTrustedNetworks: admissionList,
      onSessionEnd: (cookie) => liveCapabilities.revokeBySessionKey(sessionKeyOf(cookie)),
      localToken,
      localTrust,
      passkeys: passkeyService,
      // Close open browser + terminal sockets whose session the reload revoked (D3, G7-G10).
      onAuthReloaded: () => {
        sweepRevokedSockets({ browser: browserGateway.wss, terminal: terminalGateway.wss });
      },
    });
    oauthLoginAccessor = authHandle.hasUsableOAuthProvider;
    sessionProviderRejectedAccessor = authHandle.isSessionProviderRejected;
  }
  // Live "is a usable login method configured" (drives the `sign-in` remedy of an
  // `operate_required` refusal). See change: surface-operate-required-remedy.
  const loginAvailable = buildLoginAvailable(oauthLoginAccessor, passkeyService, {
    enforced: identityEnforced,
    loginConfigs: () => browserLoginConfigRegistry.list(),
  });
  // `/auth/status` is what the client's WS-refusal handler polls to tell
  // `auth_required` (→ browser login gate, D16/H5) from a plain `offline`.
  // Registered whenever the legacy cookie plugin did not register one — no
  // `auth` block, OR an `auth` block whose providers resolved to none (the
  // plugin returns early). When legacy providers DO resolve, D8 keeps identity
  // inert, so the cookie route is the correct one. Enforced (D21) ⇒ only a
  // resolved bearer PRINCIPAL is authenticated (a device bearer or loopback is
  // not — §9.2 refuses their principal-less browser socket). Inert ⇒ unchanged.
  // The legacy plugin registers its routes only when ≥1 provider resolved.
  legacyConnectorsActive = fastify.hasRoute({ method: "GET", url: "/auth/status" });
  if (!legacyConnectorsActive) {
    fastify.get("/auth/status", async (request) =>
      browserLoginAuthStatus({
        enforced: identityEnforced(),
        principal: (request as { principal?: Principal | null }).principal ?? null,
      }),
    );
  }

  // Identity plane (D16): pre-auth browser login descriptor. Relays whatever the
  // active trusted resolver published via `registerBrowserLoginConfig` — core
  // reads NO resolver plugin config keys (I1). `{active:false}` (nothing else)
  // when no descriptor is registered, so an inert dashboard discloses nothing.
  // Reachable pre-auth via the auth-plugin skip + the network-guard public path.
  fastify.get("/api/identity/login-config", async () =>
    // D21: advertise login only while identity is enforced.
    publicLoginConfig(identityEnforced() ? browserLoginConfigRegistry.list() : []),
  );

  // D23 break-glass. `local-code` proves control of the HOST (the 0600 local token,
  // same OS user only) and mints a one-time code; `local-exchange` is the pre-auth
  // redemption for an operator bearer. The CLI (`pi-dashboard login --local`)
  // prints `http://localhost:<port>/?pi_local=<code>`; the browser exchanges it
  // like `#pi_handoff` and keeps the bearer in memory (no cookies, D22).
  fastify.post("/api/identity/local-code", async (request, reply) => {
    if (!hasLocalCredential(request.headers)) {
      reply.code(401);
      return { success: false as const, error: "local_token_required" };
    }
    const issued = breakGlass.issueCode();
    console.warn("[identity] break-glass: one-time local-operator code issued via the host-only local token");
    return { success: true as const, data: issued };
  });
  fastify.post<{ Body: { code?: unknown } }>("/api/identity/local-exchange", async (request, reply) => {
    const out = breakGlass.redeem(request.body?.code);
    if (!out) {
      reply.code(401);
      return { error: "invalid_code" };
    }
    console.warn("[identity] break-glass: local-operator bearer issued (code redeemed)");
    return { access_token: out.accessToken, expires_in: out.expiresIn, token_type: "Bearer" };
  });

  // Route → registering plugin (D24, 18.28): `loadServerEntries` activates
  // plugins sequentially; `createContext` brackets each activation, so every
  // route registered meanwhile is attributed to that plugin.
  const routeOwners = getRouteOwnerRegistry();
  fastify.addHook("onRoute", (r) => routeOwners.record(r.url));

  // Identity plane: who am I + what the host policy allows (D24, 18.28).
  // Advisory for the UI; every road is still enforced server-side.
  fastify.get("/api/identity/me", async (request) =>
    identityMe({ enforced: identityEnforced(), principal: sessionPrincipalOf(request), policy: policyRegistry }),
  );

  // Central identity road gate (D10/D11/D14/D24; tasks 18.14 + 18.28):
  // session-param routes ⇒ exact owner equality (404); non-session routes ⇒
  // the optional host policy (403). Inert plane ⇒ no-op. `preHandler` so the
  // route pattern + params are resolved; principal settled by the hooks above.
  fastify.addHook(
    "preHandler",
    createIdentityRoadGate({
      isEnforced: identityEnforced,
      policy: policyRegistry,
      ownerOf: (id) => sessionManager.get(id)?.principalOwner ?? sessionArchive.getById(id)?.principalOwner,
      routeOwnerOf: (route) => routeOwners.ownerOf(route),
    }),
  );

  // REST tier gate (change: expand-mcp-tiered-surface, D1b). Registered AFTER
  // both admission hooks above (bearer-auth, then the cookie auth plugin) so
  // `request.authVia`/`principalTier` are already set when it runs, and it
  // reads the same live trusted-network source `networkGuard` does.
  fastify.addHook(
    "onRequest",
    createRouteTierGate({
      getTrustedNetworks: admissionList,
      localTrust,
    }),
  );

  // Shared network guard (thunk, not a boot snapshot — D15): a CIDR added at
  // runtime admits without a restart. Created BEFORE registerSessionApi so the
  // new lifecycle/extension-ui routes can carry it as a preHandler.
  const networkGuard = createNetworkGuard(
    admissionList,
    { localToken, localTrust },
  );

  // `/api/health` `networkAccess` verdict: the REST pass predicate evaluated purely
  // (no telemetry / block events). The admission list goes through a 1 s TTL memo so
  // attacker-paced health requests cost at most one config `statSync` per second.
  // See change: surface-network-denial-on-health (D2).
  let verdictList: { at: number; list: string[] } | undefined;
  const memoAdmissionList = (): string[] => {
    const now = Date.now();
    if (!verdictList || now - verdictList.at >= 1000 || now < verdictList.at) {
      verdictList = { at: now, list: admissionList() };
    }
    return verdictList.list;
  };
  const readNetworkVerdict = (request: FastifyRequest): boolean =>
    evaluateNetworkPass(request, { readTrusted: memoAdmissionList, localToken, localTrust }).passed === null;

  // Session control REST API (wraps WebSocket-only operations)
  registerSessionApi(fastify, {
    sessionManager,
    piGateway,
    browserGateway,
    pendingForkRegistry,
    pendingDashboardSpawns,
    isResolverActive: identityEnforced,
    pendingPrincipalOwnerRegistry,
    pendingResumeIntents,
    pendingAttachRegistry,
    pendingInitialPromptRegistry,
    pendingPromptAcks,
    sessionArchive,
    pendingArchiveIntents,
    networkGuard,
    localTrust,
    // Shared lifecycle handler (change: expand-mcp-tiered-surface, D3): the
    // three bridge forwards plus the shared force-kill ladder.
    handleLifecycle: (sessionId, action, extras) =>
      runLifecycleAction(action, sessionId, {
        piGateway,
        forceKill: (sid) =>
          forceKillSession(sid, {
            sessionManager,
            piGateway,
            headlessPidRegistry: browserGateway.headlessPidRegistry,
            broadcast: browserGateway.broadcastToAll,
            metaPersistence,
          }),
      }, extras ?? {}),
    getTrustedNetworks: admissionList,
    // A `/reload` text over REST rides the reload busy rule + queue.
    // `reloadCtx` is declared below; this runs per request, after boot.
    // See change: fix-reload-during-run (D5).
    routeReloadPrompt: (sessionId, msg, forward) => routeReloadPrompt(sessionId, msg, reloadCtx(), forward, "rest"),
  });

  // Register route modules
  // Create network guard from merged trusted networks
  // Thunk, not a boot snapshot (D15): a CIDR added through the gateway action
  // must admit that range on the next request, with no restart.

  // ── Reload fan-out plumbing ───────────────────────────────────────────
  // Every automated reload trigger goes through the SAME ladder as the
  // reload button. Previously each hand-rolled a `sendToSession` loop over
  // `getConnectedSessionIds()`, which (a) bypassed the server-side
  // interception entirely and landed on the bridge's no-op reload, and
  // (b) could never target a headless session whose bridge WS had died.
  // See change: fix-out-of-band-reload.
  const reloadCtx = (): ReloadHostContext => ({
    sessionManager,
    eventStore,
    piGateway,
    headlessPidRegistry: browserGateway.headlessPidRegistry,
    broadcast: (msg) => browserGateway.broadcast(msg),
  });
  const dispatchReload = (sid: string, opts?: DispatchReloadOptions) =>
    dispatchReloadRaw(sid, buildDispatchReloadContext(reloadCtx()), opts);
  // No `status`-based filter here on purpose. Every id in this set is either
  // bridge-connected or registry-known, and BOTH are reloadable regardless of
  // what the session map says: a headless session whose bridge died is stamped
  // `ended` while its pi is alive, and a connected session can be forwarded to
  // over its live socket. Filtering on `status !== "ended"` dropped exactly the
  // sessions this change exists to reach.
  const reloadFanOutTargets = (): string[] =>
    reloadTargetSessionIds(
      piGateway.getConnectedSessionIds(),
      browserGateway.headlessPidRegistry,
    );

  registerSessionRoutes(fastify, {
    sessionManager,
    eventStore,
    networkGuard,
    isToolInFlight: inFlightToolCalls.isInFlight,
    toolResultStats,
    sessionArchive,
    remoteTranscriptStore,
    isResolverActive: identityEnforced,
    // `uiUrl` / `diffUrl` origin inputs (read live per request).
    // See change: add-session-ui-deep-links-for-agents (D1).
    uiLinks: {
      configuredOrigins: () =>
        [
          ...livePublicBaseUrls(),
          ...[getTunnelUrl(), ...liveTunnelOrigins()].filter((u): u is string => !!u),
          config.authConfig?.redirectBaseUrl,
        ].filter((u): u is string => !!u),
      isAdmitted: (hostHeader) => isHostAdmitted(hostHeader, getHostGateCtx().admission),
      port: () => config.port,
    },
    // Transcript-sourced session diffs dispatch through the same pool the
    // hydration path owns; `maxStringSize` is the store's cap so projected
    // tool payloads match store-sourced ones. See change:
    // fix-session-diff-durable-source.
    loadWorkerPool: () => directoryService.ensureLoadWorkerPool(),
    // The store's own parameter default resolves an unset cap to
    // DEFAULT_MAX_STRING_SIZE; mirror it here so the transcript projection
    // caps `args` with the SAME effective value the store used on ingest.
    // Passing the raw `undefined` would make the projection's `?? 0` sentinel
    // disable truncation and break payload/`truncated` parity.
    // See change: fix-session-diff-durable-source.
    maxStringSize: config.maxStringFieldSize ?? DEFAULT_MAX_STRING_SIZE,
  });
  // pi retry policy editor. Reload fan-out dispatches `/reload` to every
  // connected session so a saved policy applies without a manual restart
  // (pi reads its settings only at session construction). See change:
  // retry-forever-with-stop-control.
  const reloadConnectedSessions = (trigger = "settings") => {
    // Fire-and-forget by contract: `classifyReload` decides synchronously
    // (started vs queued) so the route answers `{reloadedSessions,
    // deferredSessions}` without awaiting any respawn. The rejection is OWNED:
    // `dispatchReload` reports failures as terminal `command_feedback`, so a
    // throw here is a bug and must be logged rather than becoming an unhandled
    // rejection. See change: fix-reload-during-run.
    let reloadedSessions = 0;
    let deferredSessions = 0;
    for (const id of reloadFanOutTargets()) {
      const c = classifyReload(id, buildDispatchReloadContext(reloadCtx()), { trigger });
      if ("queued" in c) {
        deferredSessions++;
        continue;
      }
      reloadedSessions++;
      c.started.catch((err) => {
        console.error(`[dashboard] pi-settings reload fan-out failed for ${id}:`, err);
      });
    }
    return { reloadedSessions, deferredSessions };
  };
  registerPiRetryRoutes(fastify, { networkGuard, reloadConnectedSessions });
  // Trusted Types / CSP violation counters (authenticated, rate-limited, counters
  // only). See change: harden-client-sinks (D8).
  // The store is built first: the violation route feeds its persisted `ttShadow` aggregate.
  // See change: add-trusted-types-shadow-enforce (D6).
  const cspReportStore = new CspReportStore();
  registerCspViolationRoutes(fastify, {
    networkGuard,
    log: { warn: (m) => fastify.log.warn(m) },
    recordShadow: (outcome, count) => cspReportStore.recordShadow(outcome, count),
  });
  // Baseline CSP report sink (`POST /__pi/csp-report/:policy`, public to the OAuth gate), its
  // persisted counter (`~/.pi/dashboard/csp-reports.json`) and the operator reset
  // (`POST /api/csp-reports/reset`, operate). See change: harden-cors-and-csp-reporting (D8).
  registerCspReportSink(fastify, { store: cspReportStore, networkGuard });
  // Signed navigation intents for operator-opened route-backed overlays
  // (per-process key: a restart invalidates them). See change: harden-client-sinks (D10).
  registerNavIntentRoutes(fastify, { networkGuard, intents: new NavIntents() });
  // Framing probe for web-link previews: operator click → one SSRF-hardened outbound HEAD, verdict only
  // (control tier; own browser Origin required). See change: rich-chat-links (D12).
  registerFramePolicyRoutes(fastify, {
    networkGuard,
    corsOpts,
    ownOrigins: previewEgressOwnOrigins,
    ownPorts: () => {
      const tls = loadConfig().tls;
      return [config.port, ...(tls?.enabled ? [tls.port] : [])];
    },
    // Test-only verdict seam (PI_E2E_SEED + PI_E2E_FRAME_POLICY_VERDICTS, refused in production): undefined = real probe.
    probe: resolveFramePolicyTestSeam(process.env, console),
  });
  // On-demand AI mermaid repair (opt-in via `mermaidRepair` config; 404 when off).
  // See change: add-mermaid-ai-repair.
  registerMermaidRepairRoutes(fastify, {
    networkGuard,
    getConfig: () => loadConfig().mermaidRepair,
    getRegistry: async () => {
      try {
        return await getModelRegistry();
      } catch {
        return null;
      }
    },
    getStreamSimple: getStreamSimpleFn,
  });
  // pi global settings.json editor (typed form + raw JSON) and the
  // default-model mirror/drift repair. See change: edit-pi-agent-settings.
  registerPiSettingsRoutes(fastify, { networkGuard, reloadConnectedSessions, readDashboardConfig: loadConfig });
  registerGitRoutes(fastify, {
    networkGuard, sessionManager, browserGateway, worktreeInitRegistry,
    // Plugin-contributed project config files join the setup checklist. See change: decouple-kb-plugin-core-hooks.
    pluginServiceEntries: (prefix) => pluginServiceRegistry.entries(prefix),
    sendToSession: (id, msg) => piGateway.sendToSession(id, msg),
    commitDraftRelay,
    // AI PR title/body suggestion via the server model runtime (@fast role).
    // See change: add-ai-pr-description.
    prSuggest: {
      resolveModel: resolveBriefModel,
      complete: (model, prompt, signal) => completeBrief(model, prompt, signal, 1200),
    },
    // `removeBatchCap` is new in `DashboardConfig` (D8): a host whose shared
    // build predates the field (a worktree dev server resolves shared through
    // the workspace link) yields `undefined` — the route clamps to the
    // default. The cast is dropped once the branch lands.
    removeBatchCap: (loadConfig() as DashboardConfig & { removeBatchCap?: number }).removeBatchCap,
    // Core cwd admission against the same known set as plugin routes.
    // See change: core-cwd-admission.
    knownCwds: knownFolderCwds,
    admitOptions: { onIndeterminate: cwdAdmissionLogger },
  });

  // Browser channel for worktree-init event subscriptions. The dialog
  // sends `worktree_init_subscribe { requestId }` over its existing ws
  // BEFORE issuing POST /api/git/worktree/init so the server knows which
  // ws to stream progress to. See change: generalize-worktree-init-hook.
  browserGateway.registerHandler("worktree_init_subscribe", (msg, ws) => {
    const requestId = typeof msg?.requestId === "string" ? msg.requestId : undefined;
    if (requestId) worktreeInitRegistry.subscribe(requestId, ws);
    // cwd-keyed fan-out: survives refresh, reaches every tab.
    // See change: friendlier-worktree-init.
    const cwd = typeof msg?.cwd === "string" ? msg.cwd : undefined;
    if (cwd) worktreeInitRegistry.subscribeCwd(cwd, ws);
  });
  browserGateway.registerHandler("worktree_init_unsubscribe", (msg, ws) => {
    const requestId = typeof msg?.requestId === "string" ? msg.requestId : undefined;
    if (requestId) worktreeInitRegistry.unsubscribe(requestId);
    const cwd = typeof msg?.cwd === "string" ? msg.cwd : undefined;
    if (cwd) worktreeInitRegistry.unsubscribeCwd(cwd, ws);
  });
  registerFileRoutes(fastify, {
    // Remote browse confinement (change: harden-server-capability-bounds, D1/D2):
    // strict-proof context + the two root sources only this file can read.
    localTrust,
    browseConfineRemote: confineRemoteBrowse,
    browseRootSources: {
      worktreeRoots: browseRootSources.worktreeRoots,
      projectGrants: browseRootSources.projectGrants,
    },
    sessionManager,
    preferencesStore,
    networkGuard,
    routeAdmission: fileRouteAdmission,
    // Plugin file-handler seams for POST /api/file/write-binary: live claim registry
    // (read at request time: enabled + server entry loaded), registered validators,
    // bounded worker pool. See change: add-editor-pane-file-handlers (D4).
    fileHandlers: {
      resolveClaim: (key) => {
        const ref = parseFileHandlerClaimKey(key);
        if (!ref) return undefined;
        const plugin = discoverPlugins().find((p) => p.manifest.id === ref.pluginId);
        if (!plugin || !fixtureEntryAllowed(plugin.manifest)) return undefined;
        const claim = plugin.manifest.claims.find((c) => c.slot === "editor-pane-file-handler" && c.id === ref.claimId);
        if (!claim) return undefined;
        return {
          pluginId: ref.pluginId,
          claim,
          enabled: resolvePluginEnabled(
            getPluginConfigFromFile(loadConfig(), ref.pluginId) as Record<string, unknown>,
            plugin.manifest.defaultEnabled,
          ),
          serverLoaded: getPluginStatusStore().getStatus(ref.pluginId)?.loaded === true,
        };
      },
      getValidator: (pluginId, claimId) => getFileValidatorRegistry().get(pluginId, claimId),
      validatorPool: getFileValidatorPool(),
    },
  });
  registerGrepRoutes(fastify, { sessionManager, networkGuard, routeAdmission: fileRouteAdmission });
  // Folder home marker (`.pi/home.json`) + its guarded file route. Known folders = pinned ∪ workspace
  // folders only. See change: add-welcome-tutorial.
  registerFolderHomeRoutes(fastify, {
    networkGuard,
    registry: createFolderHomeRegistry({
      knownCwds: () => [
        ...preferencesStore.getPinnedDirectories(),
        ...preferencesStore.getWorkspaces().flatMap((w) => w.folders),
      ],
      isFirstParty: (cwd) => isFirstPartyWelcome(cwd),
      onReject: (dir, reason) => console.warn(`[folder-home] ignoring marker in ${dir}: ${reason}`),
    }),
    isWelcomeDir: (cwd) => isWelcomeDir(cwd),
  });
  // Tutorial "Refresh screenshots" / "Reset to shipped" (child-process capture against this server). See change: add-welcome-tutorial.
  // Folder project identity (declared file + plugin marker rules). Rules come
  // only from plugins that are loaded + enabled + fixture-allowed, read per
  // request. See change: add-project-scoped-apps.
  registerFolderProjectRoutes(fastify, {
    networkGuard,
    knownCwds: knownFolderCwds,
    getRuleSources: () => {
      const cfg = loadConfig();
      const store = getPluginStatusStore();
      return collectRuleSources(discoverPlugins(), {
        fixtureAllowed: (m) => fixtureEntryAllowed(m),
        isLoaded: (id) => store.getStatus(id)?.loaded === true,
        isEnabled: (m) => resolvePluginEnabled(getPluginConfigFromFile(cfg, m.id), m.defaultEnabled),
      });
    },
    admitOptions: { onIndeterminate: cwdAdmissionLogger },
    onTruncated: (cwd) => console.debug(`[folder-project] detection truncated for ${cwd}`),
  });
  // Settings → Access review surface + the one endpoint that can create a
  // filesystem grant. See change: add-access-grants-and-review.
  registerAccessRoutes(fastify, {
    networkGuard,
    preferencesStore,
    writeConfigPartial,
    provisioning: { registry: provisioning.registry, announce: provisioning.announce },
    // Plugin-contributed read-only trust rows. See change: decouple-kb-plugin-core-hooks.
    pluginServiceEntries: (prefix) => pluginServiceRegistry.entries(prefix),
  });
  // openspec-pipeline trust requests: create / poll / status + the two verified-proof native routes.
  // No route settles a request (approval is the WS). See change: dashboard-grant-pipeline-trust.
  registerPipelineTrustRoutes(fastify, { networkGuard, registry: pipelineTrust.registry, admission: knownFolderAdmission });
  // Pending-question stack REST roads (list/detail/answer/summarize); the answer
  // claim is shared with the browser `prompt_response` road.
  // See change: add-pending-question-stack (D8, D9).
  registerQuestionRoutes(fastify, {
    networkGuard,
    store: questionStore,
    sendToSession: (sessionId, msg) => piGateway.sendToSession(sessionId, msg as never),
    isResolverActive: identityEnforced,
    ownerOf: (sessionId) => sessionManager.get(sessionId)?.principalOwner,
  });
  // SSE agent-event feed for external controllers. See change: add-agent-event-stream.
  registerAgentEventStreamRoutes(fastify, { networkGuard, hub: agentEventHub, isResolverActive: identityEnforced });
  registerAccessPromptRoutes(fastify, {
    networkGuard,
    coordinator: grantCoordinator,
    planes: grantPlanes,
    yolo,
    prompting: () => ({
      enabled: loadConfig().accessGrants?.promptEnabled === true,
      killSwitch: isGrantPromptKilled(),
      hostGateMode: resolveHostGateMode(process.env.PI_DASHBOARD_HOST_GATE, liveHostGateMode()).mode,
    }),
    listRefusals,
    clearRefusal,
  });
  // Grammar routes moved into the grammar plugin's server entry
  // (packages/grammar-plugin/src/server), which registers
  // /api/grammar/* via ctx.fastify + ctx.modelRuntime. See change:
  // make-grammar-fully-plugin-contained.
  // Full-resolution attachment originals for click-to-zoom. Not load-bearing:
  // the fitted derivative is already inline, so a failure here degrades only
  // the zoom view. See change: fit-attachments-for-display (task 5.7).
  registerAttachmentRoutes(fastify, { sessionManager, networkGuard });
  registerOpenSpecRoutes(fastify, {
    sessionManager,
    preferencesStore,
    directoryService,
    networkGuard,
    piGateway,
    // Live (per-request) config for the workflow-schema gates + new-project default.
    getOpenSpecConfig: () => loadConfig().openspec,
    // The directory service's ONE spawn semaphore (cap resizable by
    // `reconfigurePolling`) bounds the route's `newer`/`conflict` validate too.
    // See changes: add-pi-spec-driven-schema, move-workflow-schema-status-to-poll-worker.
    spawnSemaphore: directoryService.semaphore,
    // Core cwd admission against the same known set as plugin routes.
    // See change: core-cwd-admission.
    knownFolderCwds,
    admitOptions: { onIndeterminate: cwdAdmissionLogger },
    onOpenSpecChanged: (cwd) => {
      const data = directoryService.getOpenSpecData(cwd);
      if (data) browserGateway.broadcastToAll({ type: "openspec_update", cwd, data });
    },
  });
  // OpenSpec change-grouping routes (store created earlier next to
  // directory-service so the join can run during polls).
  // See change: add-openspec-change-grouping.
  openspecGroupStore.subscribe((cwd, payload) => {
    browserGateway.broadcastToAll({
      type: "openspec_groups_update",
      cwd,
      groups: payload.groups,
      assignments: payload.assignments,
      changeOrder: payload.changeOrder,
    });
    // Refresh OpenSpecData so the joined `groupId` field reflects the new
    // assignments on subscribers that don't consume `openspec_groups_update`
    // directly. Fire-and-forget; failures are logged inside refreshOpenSpec.
    directoryService.refreshOpenSpec(cwd).then((data) => {
      browserGateway.broadcastToAll({ type: "openspec_update", cwd, data });
    }).catch(() => {});
  });
  registerOpenSpecGroupRoutes(fastify, {
    sessionManager,
    preferencesStore,
    networkGuard,
    store: openspecGroupStore,
    routeAdmission: fileRouteAdmission,
  });


  // Embed-session-lifecycle: construct the reaper + observability metrics wired
  // to the live server components. Dormant unless config.embedLifecycle.enabled
  // (off by default) — construction/start is behavior-preserving on upgrade.
  // Reclaims the automation-produced ephemeral sessions #383 is about; the
  // acquire registry + caps are shared-layer modules the embed front constructs.
  // See change: add-embed-session-lifecycle.
  // ONE terminator behind every unattended kill (reaper, caps, automation stop):
  // strategy-agnostic (keys on session.pid, not the headless registry).
  // See change: fix-session-reclaim-tmux.
  const sessionTerminator = createSessionTerminator({
    sessionManager,
    headlessPidRegistry: browserGateway.headlessPidRegistry,
  });
  const abortSpawnedRunImpl = createAbortSpawnedRun({
    terminate: sessionTerminator.terminate,
    sendShutdownHint: (sessionId) => piGateway.sendToSession(sessionId, { type: "shutdown", sessionId }),
    recordReclaimFailure: () => embedLifecycle.metrics.recordReclaimFailure(),
  });
  // Plugin session-close hook: closer registry + close requests, shared by
  // the reaper and every plugin's ctx. See change: add-session-close-plugin-hook.
  const sessionClosers = createSessionCloserRegistry();
  const markArchiveOnEnd = (id: string, value = true): void => {
    sessionManager.update(id, { archiveOnEnd: value });
    const file = sessionManager.get(id)?.sessionFile;
    if (file) {
      try {
        mergeSessionMeta(file, { archiveOnEnd: value });
      } catch { /* best-effort */ }
    }
  };
  // Plugin-declared replay entry types (manifest `replayEntryTypes`): enabled
  // plugins replay, every declaring plugin hides. Read by each session replay;
  // short-TTL cache so a toggle lands without a per-load disk scan.
  // See change: update-flows-plugin (D3, G5).
  {
    for (const p of discoverPlugins()) {
      registerPublicPluginCallbackPaths(p.manifest.id, p.manifest.publicCallbackPaths);
    }
    let cached: { at: number; sets: ReturnType<typeof computeReplayEntryTypes> } | undefined;
    setReplayEntryTypesProvider(() => {
      const now = Date.now();
      if (cached && now - cached.at < 5_000) return cached.sets;
      const config = loadConfig();
      const sets = computeReplayEntryTypes(
        discoverPlugins().map((p) => ({
          replayEntryTypes: p.manifest.replayEntryTypes,
          // Not loaded on an unsupported OS, so its entry types are not replayed either.
          // See change: add-platform-scoped-plugin-requirements.
          enabled: !isUnsupportedPlatform(p.manifest) && resolvePluginEnabled(
            getPluginConfigFromFile(config, p.manifest.id) as Record<string, unknown>,
            p.manifest.defaultEnabled,
          ),
        })),
      );
      cached = { at: now, sets };
      return sets;
    });
  }
  const embedLifecycle = createEmbedLifecycleController({
    closers: sessionClosers,
    markArchiveOnEnd,
    // Same enabled predicate as the server-entry loader: a disabled owner's
    // closer is never consulted (no closer ⇒ close).
    isPluginEnabled: (pluginId) =>
      resolvePluginEnabled(
        getPluginConfigFromFile(loadConfig(), pluginId) as Record<string, unknown>,
        discoverPlugins().find((p) => p.manifest.id === pluginId)?.manifest.defaultEnabled,
      ),
    config: () => loadConfig().embedLifecycle,
    listSessions: () => sessionManager.listAll(),
    getSubscriberCount: (id) => browserGateway.getSubscriberCount(id),
    listTerminalCwds: () => terminalManager.list().map((t) => t.cwd),
    hasPendingUiRequest: (id) => browserGateway.hasPendingUiRequest(id),
    hasPendingPromptRequests: (id) => browserGateway.hasPendingPromptRequests(id),
    // graceMs 0: killProcess is itself SIGTERM → 2 s → SIGKILL (design D2).
    terminate: (id) =>
      sessionTerminator.terminate(id, { graceMs: 0, verifyIdentity: true, stampManualClose: true }),
    sendStopAfterTurn: (id) =>
      piGateway.sendToSession(id, { type: "stop_after_turn", sessionId: id }),
  });

  // Serve static files / SPA fallback — resolve the client directory ONCE here,
  // before every route that consumes it, so a single snapshot feeds
  // `fastifyStatic`, the PWA manifest route, the SPA fallback branches, and
  // `/api/health.clientBuild`. See change:
  // add-served-build-coherence-and-hash-parity (design D3).
  //
  // Precedence: the installed web package wins; the workspace sibling is a
  // fallback only when the package is *unresolvable*. `require.resolve` by name
  // is the canonical identity across install layouts; the workspace sibling
  // covers a checkout whose web package is not yet linked. See change:
  // eliminate-electron-runtime-install.
  const clientDirResolved = resolveStaticClientDir();
  const clientDir = clientDirResolved ?? "";
  const hasProductionBuild = clientDirResolved !== null;
  // ONE snapshot feeds the startup diagnostic, `fastifyStatic`, and
  // `/api/health.clientBuild` (passed to `registerSystemRoutes` below).
  // Served declaration's `bundledPluginIds` reach discovery BEFORE any server-side discovery call
  // (D15). See change: decouple-plugins-from-core (task 5.4).
  setDeclaredBundledPluginIds(readServedBundledPluginIds(clientDirResolved));
  const clientBuild = clientBuildSnapshotFor(clientDirResolved);
  console.log(clientBuildDiagnostic(clientBuild));
  if (!hasProductionBuild) {
    console.log("[dashboard] No client build found — running in API-only mode");
  }

  registerAcpRoutes(fastify);
  registerTlsRoutes(fastify, { networkGuard, listener: tlsListener });
  // Live pi-trust query: authenticated one-shot HTTP for the bridge's `project_trust`.
  // See change: mirror-dashboard-trust-live-remote.
  const piTrustQuery = registerPiTrustQueryRoutes(fastify, {
    getConfig: () => loadConfig().piTrustMirror,
    live: () => piTrustMirror.live,
    readSnapshot: () => piTrustMirror.readSnapshot(),
  });
  registerSystemRoutes(fastify, { readNetworkVerdict, onVaultConfigChanged: () => void vaultDelivery.pushNow(), onTlsBridgeSwitchChanged: () => onTlsBridgeSwitchChanged({ acceptBridges: tlsBridgesLive, push: () => void vaultDelivery.pushNow(), gateway: piGateway }), exposureWritePending: () => pairedDeviceRegistry.exposurePending(), tls: tlsListener, sessionManager, preferencesStore, metaPersistence, config, networkGuard, localTrust, version: pkgVersion, directoryService, piGateway, browserGateway, hydrationMetrics, readEventLoopDelay, eventLoopSpikes, eventStore, toolResultStats, embedLifecycle, clientDir, clientBuild, readTrustedNetworks: () => liveTrustedNetworks(config.resolvedTrustedNetworks ?? []), readPiTrustLive: piTrustQuery.counters, readCspReports: () => cspReportStore.snapshot(), readAccessGrants: () => snapshotAccessGrantHealth({ coordinator: grantCoordinator, yolo, refusalCount: () => listRefusals().length, promptEnabled: () => loadConfig().accessGrants?.promptEnabled === true, killSwitch: () => isGrantPromptKilled(), hostGateMode: () => resolveHostGateMode(process.env.PI_DASHBOARD_HOST_GATE, liveHostGateMode()).mode, operatorChannels: () => promptChannelCount(), provisioning: () => provisioning.registry.stats() }), keeperLogStats: { get: () => getKeeperManager().getKeeperLogStats() }, readPushErrors: pushService ? () => pushService?.errors ?? [] : pushInitError ? () => [pushInitError as string] : undefined });
  registerHostGateRoutes(fastify, { getCtx: getHostGateCtx, state: hostGateState, networkGuard });
  // GET /api/doctor — see change: doctor-rich-output (task 4.2). Auth-gated identically to /api/config.
  // Assigned by the runtime-overlay block below; read lazily per request.
  let runtimeHealthForDoctor: (() => RuntimeHealth) | null = null;
  registerDoctorRoutes(fastify, {
    // See change: electron-runtime-overlay-updates (task 9.2).
    extraChecks: () => {
      const bridges = buildPluginBridgeDoctorCheck();
      return [
        ...(runtimeHealthForDoctor
          ? [
              buildRuntimeDoctorCheck({
                health: runtimeHealthForDoctor(),
                piVersion: resolvedPiVersion(),
                mismatches: extensionReloadGuard.mismatches(),
                bundledIntact: bundledFallbackIntact(),
              }),
            ]
          : []),
        ...(bridges ? [bridges] : []),
      ];
    },
  });
  registerPushRoutes(fastify, { getPush: () => pushService });
  registerToolRoutes(fastify, { registry: getDefaultRegistry(), networkGuard });
  // Managed services: definitions + offers + lifecycle + secrets. Boot is
  // adoption only (no probes, no network I/O), and a no-op without
  // services.json. See change: add-service-registry-core.
  const serviceManager = new ServiceManager({
    paths: servicesPaths(),
    run: defaultCommandRunner,
    resolveBinary: (name) => {
      try {
        const r = getDefaultRegistry().resolve(name);
        return r.ok ? r.path : null;
      } catch {
        return null;
      }
    },
    discoverOffers: () => discoverServiceOffers(resolveInstallRoot(fileURLToPath(import.meta.url))),
    // Content-free hint (type only): Settings → Services refetches `GET /api/services`.
    // The manager coalesces to ≤ 1 per 500 ms. See change: add-services-settings-ui.
    onChange: () => browserGateway.broadcastToAll({ type: "services_changed" }),
  });
  // The knock's pre-switch gate state, built ONCE: the pairing routes and the
  // `request-access` remedy of vault / services refusals read the same Host
  // admission and the same cached LAN-interface list, so the remedy cannot drift
  // from the knock. See change: add-request-access-remedy (D1, D2, D4).
  const knockPeerDeps: KnockPeerDeps = {
    hostAdmission: () => getHostGateCtx().admission,
    getLanInterfaces: createLanInterfaceProvider({ bindHost: config.host }),
    // The RAW configured list (not the admission list): knock eligibility, read
    // live in both trust modes. See change: retire-trusted-networks-bypass (D7).
    getKnockEligibleNetworks: () => liveTrustedNetworks(config.resolvedTrustedNetworks ?? []),
  };
  const requestAccessAvailable = createRequestAccessAvailable(knockPeerDeps, localTrust);
  registerServiceRoutes(fastify, {
    manager: serviceManager,
    networkGuard,
    localTrust,
    loginAvailable,
    requestAccessAvailable,
    getTrustedNetworks: admissionList,
  });
  // Credential vault: hub-owned accounts, bindings and per-project grants.
  // Management routes need operate authority or local trust; values never leave
  // through them. See change: add-credential-vault.
  registerVaultRoutes(fastify, {
    store: vaultStore,
    importer: createVaultImport({ store: vaultStore, candidates: () => defaultKnownLocations() }),
    networkGuard,
    localTrust,
    loginAvailable,
    requestAccessAvailable,
    hostPolicy: policyRegistry,
    listOpenProjects: () => vaultDelivery.listOpenProjects(),
    projects: vaultProjects,
    getSessionBindingState: (sessionId) => vaultDelivery.getSessionState(sessionId),
    getPluginDeclarations: () =>
      discoverPlugins()
        .filter((p) => (p.manifest.vaultBindings?.length ?? 0) > 0)
        .map((p) => ({ pluginId: p.manifest.id, displayName: p.manifest.displayName, declared: p.manifest.vaultBindings ?? [] })),
  });
  // ACME certificate sources: per-entry config routes + vault-backed solver credentials
  // (the credentials route answers exactly like a vault management route).
  // See change: add-acme-dns01-certs.
  registerAcmeRoutes(fastify, {
    networkGuard,
    manageGuard: createVaultManageGuard({ localTrust, loginAvailable, requestAccessAvailable, hostPolicy: policyRegistry }),
    listener: tlsListener,
  });
  // Pi runtime discovery + atomic dual selection. See change: select-pi-runtime-install.
  registerPiRuntimeRoutes(fastify, { registry: getDefaultRegistry(), networkGuard });
  // Node family discovery + atomic triple selection (node+npm+npx).
  // See change: add-node-runtime-family-selection.
  registerNodeRuntimeRoutes(fastify, { registry: getDefaultRegistry(), networkGuard });

  // /api/bootstrap/* routes removed under change:
  // eliminate-electron-runtime-install (task 3.4). pi-core in-place
  // updates flow through /api/pi-core/update for standalone + bridge
  // arms; Electron arm uses electron-updater whole-app replacement.
  // Package management
  const packageManagerWrapper = new PackageManagerWrapper();
  // `isPiExtensionInstalled` capability (design D2): one shared, success-only
  // cached probe over the UNION of global+local installed scopes — a superset
  // of the requirement probe's global-only wiring. A scan failure rejects
  // (never resolves false) and is never cached, so a recovered registry
  // answers on the next call. See change: add-blackhole-session-pipeline.
  const isPiExtensionInstalled = createIsPiExtensionInstalled({
    listGlobal: () => packageManagerWrapper.listInstalled("global"),
    listLocal: () => packageManagerWrapper.listInstalled("local"),
  });

  // Forward progress events to all browser clients. The third arg
  // (`moveId`) is set when the event is part of a composite move op;
  // clients group events by moveId. See change: unify-package-management-ui.
  packageManagerWrapper.setProgressListener((operationId, event, moveId) => {
    browserGateway.broadcastToAll({
      type: "package_progress",
      operationId,
      ...(moveId ? { moveId } : {}),
      event,
    });
  });

  // Boot-time `modelProxy.enabled`, captured once inside the Model Proxy block
  // below. The `model-proxy` service probe reports this value, not a live
  // `loadConfig()` read: `/v1/*` route registration is itself boot-frozen, so a
  // config save without a restart must not move the probe. Declared here (at
  // `createServer` scope) because the injection sites precede the block.
  // See change: remove-pi-model-proxy-upstream-references (D1).
  let modelProxyMounted = false;

  // Dashboard-initiated re-pin (design D11): the update route marks local-caller operations; the completion
  // handler re-pins before the discovery refresh. See change: externalize-flows-and-subagents (task 6.5).
  const repinEligibility = createRepinEligibility();
  const repinHook = createRepinHook(repinEligibility, {
    listPlugins: () =>
      discoverPlugins().map((p) => ({
        id: p.manifest.id,
        source: p.source,
        packageName: p.packageName,
        hostApiRefused: Boolean(p.hostApiRefusal),
      })),
    currentHash: (id) => getRuntimeClientRegistry()?.currentContentHash(id),
    clearHashCache: () => getRuntimeClientRegistry()?.clearContentHashCache(),
    log: { info: (m) => console.log(m) },
  });

  // On completion: broadcast to browsers + invalidate the recommended cache
  packageManagerWrapper.setCompleteListener(createPackageCompletionHandler<OperationResult>({
    repin: repinHook,
    broadcastComplete: (result) => {
      browserGateway.broadcastToAll({
        type: "package_operation_complete",
        operationId: result.operationId,
        action: result.action,
        source: result.source,
        scope: result.scope,
        success: result.success,
        error: result.error,
        diagnostics: result.diagnostics,
        ...(result.cancelled ? { cancelled: true } : {}),
        ...(result.code ? { code: result.code } : {}),
        ...(result.moveId ? { moveId: result.moveId } : {}),
        ...(result.partialSuccess ? { partialSuccess: result.partialSuccess } : {}),
      } as PackageOperationCompleteMessage);
    },
    invalidateRecommendedCache,
    // Hot-add: a successful op refreshes plugin discovery (global) or local-scope detection
    // (local); ONE `plugins_changed` follows the completion broadcast. Never from
    // `package-routes.ts`. See change: decouple-plugins-from-core (task 5.7, D16).
    discovery: () => pluginDiscovery,
    // A successful package operation may have changed plugin requirement
    // satisfaction. Refresh probes and broadcast plugin_config_update for
    // any plugin whose `missingRequirements` flipped.
    // See change: add-plugin-activation-ui.
    refreshProbes: () =>
      refreshRequirementProbesFor(
        null,
        {
          listInstalled: () => packageManagerWrapper.listInstalled("global"),
          isModelProxyEnabled: () => modelProxyMounted,
        },
        (id) => getPluginConfigFromFile(loadConfig(), id) as Record<string, unknown>,
      ).then((changed) => {
        for (const id of changed) {
          const status = getPluginStatusStore().getStatus(id);
          browserGateway.broadcast({
            type: "plugin_config_update",
            id,
            config: status ?? {},
          });
        }
      }),
  }));

  // Mirror the queue to browsers: authoritative state on every change, one drained summary per drain.
  packageManagerWrapper.setQueueListener((state) =>
    browserGateway.broadcastToAll({ type: "package_queue_state", ...state } satisfies PackageQueueStateMessage),
  );
  packageManagerWrapper.setDrainedListener((summary) =>
    browserGateway.broadcastToAll({ type: "package_queue_drained", ...summary } satisfies PackageQueueDrainedMessage),
  );

  // Package fan-out, reachable only from `answerReload` (held reload question).
  // Busy sessions defer silently and reload after their turn.
  // See change: addons-queue-strip-and-result-banners (D2).
  packageManagerWrapper.setReloadSessions(
    createPackageDrainReload({
      targets: reloadFanOutTargets,
      dispatch: dispatchReload,
      onSettled: (sessionId, outcome) =>
        browserGateway.broadcastToAll({ type: "package_reload_settled", sessionId, outcome } satisfies PackageReloadSettledMessage),
    }),
  );

  registerPackageRoutes(fastify, { packageManagerWrapper, routeAdmission: fileRouteAdmission, repinEligibility, localTrust });
  registerPackageHealthRoutes(fastify, { packageManagerWrapper });
  registerResourceActivationRoutes(fastify, {
    networkGuard,
    piGateway,
    sessionManager,
    dispatchReload: (sid) => dispatchReload(sid, { trigger: "resources" }),
    registrySessions: () =>
      browserGateway.headlessPidRegistry
        .listSessions()
        .map((e) => ({ sessionId: e.sessionId, cwd: e.cwd })),
    routeAdmission: fileRouteAdmission,
    requestPackageLoad: () => void getPackageProviderLoader().requestRun({ trigger: "activation" }),
  });
  registerRecommendedRoutes(fastify, {
    packageManagerWrapper,
    isModelProxyEnabled: () => modelProxyMounted,
  });

  // Pi core version check + update (complements the extension package manager).
  const piCoreChecker = new PiCoreChecker();
  const piCoreUpdater = new PiCoreUpdater({
    packageManagerWrapper,
    launchSource: () => parseLaunchSource(process.env),
  });
  // pi-core is a BINARY swap, not a resource reload: a `swap` entry through
  // `dispatchReload`, so a busy session waits on the shared queue (one
  // `deferred` notice, 10 min bound) and is respawned on the new runtime once
  // idle. Targets every session the registry knows is headless. Runs only
  // when the run's reload question is accepted (`answerReload`), before the
  // package fan-out; respawned AND deferred ids enter its skip set.
  // See change: fix-out-of-band-reload (D6), addons-queue-strip-and-result-banners, fix-reload-during-run.
  packageManagerWrapper.setRespawnSessions(async () => {
    const respawned: string[] = [];
    for (const entry of browserGateway.headlessPidRegistry.listSessions()) {
      try {
        await dispatchReload(entry.sessionId, { kind: "swap", trigger: "pi-core" });
        respawned.push(entry.sessionId);
      } catch (err) {
        console.warn(`[pi-core] runtime-swap restart failed session=${entry.sessionId}: ${String(err)}`);
      }
    }
    // The wrapper adds these ids to the fan-out skip set itself.
    return respawned;
  });
  piCoreUpdater.setProgressListener((event) => {
    browserGateway.broadcastToAll({
      type: "pi_core_update_progress",
      name: event.name,
      phase: event.phase,
      message: event.message,
    });
  });
  registerPiChangelogRoutes(fastify, {});

  // Runtime overlay updates (Electron). Checker is notify-only; staging and
  // activation are explicit user actions. See change: electron-runtime-overlay-updates.
  {
    const runtimeDir = getRuntimeOverlayDir();
    const runtimeHealthNow = () =>
      buildRuntimeHealth({
        env: process.env,
        serverVersion: pkgVersion,
        readRequest: () => readRuntimeRequest(runtimeDir),
        readState: () => readRuntimeState(runtimeDir),
        localSnapshot: (p) => deriveLocalIdentity(p).snapshot,
      });
    runtimeHealthForDoctor = runtimeHealthNow;
    const runtimeChecker = new RuntimeUpdateChecker({
      readSelection: () => {
        const req = readRuntimeRequest(runtimeDir);
        return {
          source: deriveEffectiveSource(req, readRuntimeState(runtimeDir)),
          channel: req?.channel,
          pin: typeof req?.pin === "string" ? req.pin : undefined,
        };
      },
      activeVersion: () => pkgVersion,
      feeds: runtimeReleaseFeeds,
    });
    const stagerDeps = createStagerDeps();
    registerRuntimeRoutes(fastify, {
      dir: runtimeDir,
      launchSource: () => parseLaunchSource(process.env),
      networkGuard,
      checker: runtimeChecker,
      stage: (version, source, onProgress) => stageRuntime({ dir: runtimeDir, version, source, deps: stagerDeps, onProgress }),
      exclusive: (fn) => packageManagerWrapper.runExclusive(fn, { label: "runtime update" }),
      runtimeHealth: runtimeHealthNow,
      piVersion: resolvedPiVersion,
      broadcast: (msg) => browserGateway.broadcastToAll(msg),
    });
    // Scheduled notify-only check (Electron only): once shortly after boot,
    // then daily. Never stages or activates. Timers never hold the process.
    if (parseLaunchSource(process.env) === "electron") {
      const runCheck = () => {
        runtimeChecker
          .check()
          .then((st) => console.log(`[runtime-overlay] check state=${st.state}${"target" in st ? ` target=${st.target}` : ""}${"reason" in st ? ` reason=${st.reason}` : ""}`))
          .catch((err: unknown) => console.warn(`[runtime-overlay] check error: ${String(err)}`));
      };
      const first = setTimeout(runCheck, 60_000);
      const daily = setInterval(runCheck, 24 * 3600_000);
      first.unref();
      daily.unref();
      fastify.addHook("onClose", async () => {
        clearTimeout(first);
        clearInterval(daily);
      });
    }
  }

  registerPiCoreRoutes(fastify, {
    piCoreChecker,
    piCoreUpdater,
    onUpdateComplete: (payload) => {
      browserGateway.broadcastToAll({
        type: "pi_core_update_complete",
        results: payload.results,
        sessionsReloaded: payload.sessionsReloaded,
      });
    },
  });

  // Warm pi-coding-agent module import + DefaultPackageManager instances
  // on startup so the first user request to /api/packages/* doesn't pay
  // the 3-5s cold-load cost. Runs in background; errors are swallowed
  // (user-visible flow surfaces any real problem with the full diagnostic
  // trail via the OperationResult.diagnostics field).
  // See change: consolidate-tool-resolution.
  void Promise.allSettled([
    packageManagerWrapper.listInstalled("global"),
    packageManagerWrapper.listInstalled("local"),
  ]);

  // Global package provider load: background, never awaited (startup and
  // /api/health must not wait on third-party factories).
  // See change: package-registered-provider-loading.
  const packageProviderLoader = getPackageProviderLoader();
  packageProviderLoader.setBroadcast((msg) => browserGateway.broadcastToAll(msg));
  // Package model lists the server stored reach sessions on their next
  // credentials_updated. See change: refresh-session-models-on-provider-change.
  const notifyPackageModels = () => {
    piGateway.broadcast({ type: "credentials_updated" });
    refreshModelRegistry().catch(() => {}); // /api/models reflects a background change too
  };
  packageProviderLoader.setNotifyBridges(notifyPackageModels);
  configurePackageModelRefresh({ notifyBridges: notifyPackageModels });
  setSharedModelsIds(() => packageProviderIds.loaderOwned());
  registerPackageProvidersRoutes(fastify, {
    loader: packageProviderLoader,
    // Sign-in writes a credential: same bridge reload + registry refresh as provider-auth writes.
    notifyBridges: () => {
      piGateway.broadcast({ type: "credentials_updated" });
      refreshModelRegistry().catch(() => {});
    },
  });
  // Package provider ids (loader-owned + session-reported) for the provider-auth
  // rows and the OAuth list; session-reported changes broadcast too (D6).
  setPackageProviderIdsSource(packageProviderIds);
  const stopSessionPackageWatch = watchSessionPackageProviders(
    (msg) => browserGateway.broadcastToAll(msg),
    () => packageProviderLoader.getStatus().state,
  );
  fastify.addHook("onClose", async () => {
    stopSessionPackageWatch();
    setPackageProviderIdsSource(undefined);
  });
  packageManagerWrapper.setLoadRequester(
    (operationId) => void packageProviderLoader.requestRun({ trigger: "package_operation", operationIds: [operationId] }),
  );
  void startPackageProviderLoad(packageProviderLoader).catch((err) => {
    fastify.log.warn({ err }, "package-provider startup load failed");
  });

  // Live-server-preview routes + reverse proxy (main-origin /live/:id/*).
  registerLiveServerRoutes(fastify, liveServerManager, {
    networkGuard,
    capabilities: liveCapabilities,
    pool: previewPool,
    principalLive: capabilityPrincipalLive,
    networkTrust: poolNetworkTrust,
    previewPaths,
    hasTier5Viewer: () => hasTier5Viewer(browserGateway.wss.clients),
    exposure: previewExposure,
    promptingEnabled: () => loadConfig().accessGrants?.promptEnabled === true,
    getTrustedNetworks: admissionList,
    localTrust,
    egress: previewEgress,
    requestEgressGrant: createEgressGrantRequester(grantCoordinator),
    channelOf: (request) => sourceChannel(request.ip),
    // `start-static`: the SAME gate as a raw file read; a refusal answers with that route's status and body.
    staticGate: async (cwd, relPath, opts) => {
      const gate = await gateFilePath(cwd, relPath, fileRouteAdmission, { allowGrant: true, disclosure: opts.disclosure });
      if ("code" in gate) {
        return {
          ok: false,
          status: gate.code,
          body: denialBody(gate),
          // The 503 of an undecidable cwd admission carries `Retry-After` like every file route.
          ...(gate.code === 503 ? { headers: { "Retry-After": "1" } } : {}),
        };
      }
      return { ok: true, resolved: gate.resolved };
    },
  });
  const liveProxyDeps: LiveProxyDeps = {
    isDeviceBearer: (token, req) => pairedDeviceRegistry.verify(token, bearerChannelOf(req)) !== null,
    isKnownBearer: (token) => pairedDeviceRegistry.isKnownBearer(token),
    grantedOrigins: (grant) => previewEgress.grantedFor(grant),
    // D3(c): a tier 1-4 upstream `Location` / `Refresh` aimed at the dashboard app is contained (dropped / rewritten onto the preview).
    isDashboardUrl: (url) => {
      const tls = loadConfig().tls;
      const port = Number(url.port || (url.protocol === "https:" ? 443 : 80));
      return (
        (port === config.port || (tls?.enabled === true && port === tls.port)) &&
        !isPreviewShapedOriginUrl(url.origin) &&
        isHostAdmitted(url.host, getHostGateCtx().admission)
      );
    },
    onStaticHtmlServed: (grant, real) => previewEgress.noteServed(grant, real),
    trackPreviewResponse: (pid, res) => previewWs.track(pid, res),
    reservedHandler: createReservedHandler({
      egress: previewEgress,
      ownOriginsOf: (request) => requestOriginsOf(request),
    }),
    // Re-run on EVERY static request, so a revoked grant or pin applies on the next one. Quiet:
    // a refusal here records no denial and raises no prompt.
    staticGate: async (cwd, absPath) =>
      !("code" in (await gateFilePath(cwd, absPath, fileRouteAdmission, { allowGrant: true, quiet: true }))),
  };
  liveProxyDepsRef = liveProxyDeps;
  registerLiveServerProxy(fastify, liveServerManager, liveProxyDeps);
  previewObserver = createPreviewObserver();
  previewDispatch = createPreviewDispatch({
    onRefused: (reason, h) => previewObserver?.refused(reason, h),
    onAdmitted: (h, tier) => previewObserver?.admitted(h, tier),
    store: liveCapabilities,
    manager: liveServerManager,
    proxyDeps: liveProxyDeps,
    isPeerLocal: (request) =>
      isLocallyTrusted({ ip: request.socket.remoteAddress ?? "", headers: request.headers as Record<string, unknown> }),
  });

  // ONE model runtime for the provider-auth flow listing AND the model proxy,
  // injected so auth/ never imports model-proxy/.
  // See change: collapse-model-proxy-onto-modelruntime (D6).
  setOAuthRegistryRuntimeSource(getServerModelRuntime);
  // Radius MCP follow-up: the writer is the mcp-client `./core` service, built
  // lazily over the host's known-folder cwds + pi's project-trust rule so its
  // `-`/`_` cross-folder collision check is live. Reload goes through
  // `dispatchReload` and counts only real reloads.
  // See change: add-radius-provider-login (D5, D6).
  let radiusMcpService: RadiusMcpService | undefined;
  registerProviderAuthRoutes(fastify, {
    piGateway,
    browserGateway,
    // The completion-test routes spend provider quota with the server's credentials. See change: add-provider-completion-test (D9).
    networkGuard,
    // Key-file inspection reads only inside the browse confinement a remote
    // request gets. See change: add-provider-env-config (D7).
    browseConfine: (request) =>
      isLocallyTrusted({ ip: request.ip, headers: request.headers }, localTrust) ? Promise.resolve(null) : browseRoots(),
    radiusMcp: {
      service: () => {
        radiusMcpService ??= createMcpClientConfigService({
          configIO: createRealConfigIO(),
          knownCwds: pluginServiceRegistry.get("host.knownFolderCwds") as () => string[],
          isProjectTrusted: pluginServiceRegistry.get("host.isProjectTrusted") as (cwd: string) => boolean,
        });
        return radiusMcpService;
      },
      reload: () => countReloads(reloadFanOutTargets(), (sid) => dispatchReload(sid, { trigger: "radius-mcp" })),
    },
  });
  // Ungated model-introspection surface for in-session agents (GET /api/models).
  // Registered unconditionally (not behind modelProxy.enabled), subject only to
  // the dashboard's own auth gate — same posture as /api/provider-auth/status.
  // See change: surface-model-introspection-to-agents.
  registerModelsIntrospectionRoute(fastify, {
    getRegistry: async () => {
      try {
        return await getModelRegistry();
      } catch {
        return null;
      }
    },
  });
  registerKnownServersRoutes(fastify, {
    networkGuard,
    getPeerServers: () => peerServers,
    localToken,
    localTrust,
    hostAdmission: () => getHostGateCtx().admission,
    moves: knownServerMoves,
    ownFingerprint: () => serverIdentity.fingerprint,
  });
  registerLocalProofRoutes(fastify, { codes: localProofCodes, ctx: localTrust });
  registerPairingRoutes(fastify, {
    networkGuard,
    identity: serverIdentity,
    pairing: pairingManager,
    registry: pairedDeviceRegistry,
    localToken,
    localTrust,
    hostAdmission: knockPeerDeps.hostAdmission,
    // Shared "is a login method configured" thunk (same instance as vault/services): drives the `sign-in` remedy.
    loginAvailable,
    // Public (tunnel + configured public) base URLs, already TLS-gated.
    getReachableUrls: () => pairingManager.reachableUrls(),
    // Named in a refused bridge-token issue (HTTP → the native HTTPS address).
    getTlsListenerUrls: () => tlsListener.tlsListenerUrls().map((e) => e.url),
    getPort: () => {
      const addr = fastify.server.address();
      return typeof addr === "object" && addr !== null ? addr.port : config.port;
    },
    // LAN knock pairing: the switch is read LIVE per request (no restart), and
    // the on-link gate scores the peer against the interfaces the bind covers.
    // See change: add-lan-knock-pairing.
    getAcceptLanRequests: liveAcceptLanRequests,
    getLanInterfaces: knockPeerDeps.getLanInterfaces,
    getKnockEligibleNetworks: knockPeerDeps.getKnockEligibleNetworks,
  });
  // Operator user directory (passkeys). See change: add-passkey-user-auth.
  registerUserRoutes(fastify, {
    service: passkeyService,
    localToken,
    localTrust,
    hostAdmission: () => getHostGateCtx().admission,
  });
  // Mint a single-use WS ticket (D11). Authenticated (networkGuard: cookie,
  // trusted network, or Authorization: Bearer). The ticket is bound to a WS
  // route scope so it can't be replayed against a more-privileged route.
  fastify.post<{ Body: { scope?: WsRouteScope } }>(
    "/api/ws-ticket",
    { preHandler: networkGuard },
    async (request, reply) => {
      const scope = request.body?.scope;
      // Core scopes only: a plugin-registered scope name is refused here —
      // plugin scopes are structurally unticketable (add-browser-relay D1).
      // `bridge` is mintable by any authenticated caller (networkGuard: a
      // paired device's durable bearer, a cookie, or a trusted network). The
      // bearer authenticates this REST call and never rides the socket
      // (task 6.2/6.4).
      if (typeof scope !== "string" || !isCoreWsRouteScope(scope)) {
        reply.code(400);
        return { success: false as const, error: "invalid scope" };
      }
      if (scope === "bridge") {
        // networkGuard's OR branches include a cookie session and any
        // trusted-network host; the bridge surface is more privileged than
        // `/ws` (it registers sessions and attributes events), so it is
        // narrowed to actual bridges (@review Audit, major).
        const verdict = decideBridgeTicketMint({
          authorization: request.headers.authorization,
          ip: request.ip,
          headers: request.headers as Record<string, unknown>,
          localTrust,
          verifyDeviceBearer: (token) => pairedDeviceRegistry.verify(token, bearerChannelOf(request.raw)),
        });
        logTicketRefusal(verdict);
        if (!verdict.allow) {
          reply.code(403);
          return { success: false as const, error: verdict.reason };
        }
        // The ticket carries the minting device so the bridge that presents it
        // registers ATTRIBUTABLE sessions (origin gate, #E15).
        return {
          success: true as const,
          data: {
            ticket: mintBridgeTicket(wsTicketStore, verdict.deviceId, request.raw),
          },
        };
      }
      // Non-bridge scope: bind the human principal resolved by the identity
      // hook (§9.1) onto the ticket so the socket can owner-gate. A
      // principal-less caller (inert era, cookie/local-token/trusted-network
      // auth) mints a principal-less ticket — refused at upgrade only when the
      // resolver is active (§9.2).
      const authed = request as { principal?: Principal; principalExpiresAt?: number };
      const identity = authed.principal
        ? { principal: authed.principal, principalExpiresAt: authed.principalExpiresAt }
        : undefined;
      // A device-bearer caller's id rides the ticket (like a bridge ticket), so the socket it opens is
      // tagged with it, a revoke closes it, and a pre-revoke ticket is refused at upgrade.
      // See change: device-key-mutual-check (D7).
      const deviceId = (request as { principalDeviceId?: string }).principalDeviceId;
      return { success: true as const, data: { ticket: wsTicketStore.mint(scope, deviceId, identity) } };
    },
  );
  registerPluginConfigRoutes(fastify, {
    networkGuard,
    broadcast: (msg) => browserGateway.broadcast(msg),
  });
  // Global chat-display preferences (configurable-chat-display).
  registerPreferencesDisplayRoutes(fastify, {
    preferencesStore,
    networkGuard,
    broadcast: (msg) => browserGateway.broadcastToAll(msg),
  });
  // Custom event group definitions (add-custom-event-group-filters).
  registerCustomEventGroupsRoutes(fastify, {
    networkGuard,
    definitions: () => customEventGroupsStore.definitions(),
  });
  // Canvas-type registry read/write (auto-canvas task 5.2).
  registerCanvasTypesRoutes(fastify, { networkGuard, routeAdmission: fileRouteAdmission });
  // Opt-in worktree auto-init-on-spawn preference (auto-init-worktree-on-spawn).
  registerPreferencesWorktreeInitRoutes(fastify, { preferencesStore, networkGuard });
  // Global auto-session-naming toggle (add-auto-session-naming). Broadcasts
  // `preferences_update` to bridges on change.
  registerPreferencesAutoNameRoutes(fastify, { preferencesStore, piGateway, networkGuard });
  registerPreferencesClaudeCompatRoutes(fastify, { preferencesStore, piGateway, networkGuard });
  registerPluginActivationRoutes(fastify, {
    networkGuard,
    broadcast: (msg) => browserGateway.broadcast(msg),
  });
  // Runtime plugin clients: admitted listing, trust grant/revoke, and the content-addressed asset prefix
  // (outside the network guard's jurisdiction, no auth skip: it behaves exactly like `/assets/*`).
  // See change: decouple-plugins-from-core (6.10–6.12).
  registerPluginRuntimeClientRoutes(fastify, {
    networkGuard,
    broadcast: (msg) => browserGateway.broadcast(msg),
    localTrust,
    // `pluginDiscovery` is built after listen; a trust grant before that point just broadcasts.
    refreshDiscovery: async () => {
      if (pluginDiscovery) await pluginDiscovery.refreshPluginDiscovery();
      else browserGateway.broadcast({ type: "plugins_changed", plugins: getPluginStatusStore().listAll() });
    },
    log: { info: (m) => console.log(m) },
  });
  registerPluginAssetsRoute(fastify, { getRegistry: getRuntimeClientRegistry });
  // Add-ons hub: feature catalog + combined feature toggle. See change: addons-hub-feature-catalog.
  registerAddonsRoutes(fastify, {
    networkGuard,
    packageManagerWrapper,
    broadcast: (msg) => browserGateway.broadcast(msg),
    knownDirectories: () => directoryService.knownDirectories(),
    // The shared known set (sessions ∪ pins ∪ workspace folders), like every admitted route.
    knownCwds: knownFolderCwds,
    lookupNpm: (name) => fetchPackageMeta(name),
    setPluginsEnabled,
    // Fastify here runs with logger:false, so its log would drop every toggle line.
    log: { info: (m) => console.log(m), warn: (m) => console.warn(m), error: (m) => console.error(m) },
  });
  // Egress vet for provider probes refuses the dashboard's own port on a local
  // address. See change: close-local-listener-and-egress-gaps (NET-04).
  setProbeSelfPort(() => {
    const addr = fastify.server.address();
    const ports = addr && typeof addr === "object" ? [addr.port] : [];
    const tls = loadConfig().tls; // the TLS listener is the dashboard too (same idiom as `ownPorts` above)
    if (tls?.enabled) ports.push(tls.port);
    return ports.length ? ports : null;
  });
  registerProviderRoutes(fastify, { networkGuard, piGateway, browserGateway, port: config.port });
  registerProviderOverrideRoutes(fastify, { networkGuard, piGateway, port: config.port });

  // ── Model Proxy ───────────────────────────────────────────────────
  {
    const fullCfg = loadConfig();
    modelProxyMounted = fullCfg.modelProxy.enabled;
    if (fullCfg.modelProxy.enabled) {
      // Register proxy auth gate (runs BEFORE JWT hook for /v1/* routes)
      const proxyAuthGate = createModelProxyAuthGate({
        getConfig: () => loadConfig().modelProxy,
        persistKeyUsage: (apiKeys) => {
          writeConfigPartial({ modelProxy: { apiKeys } });
        },
      });
      fastify.addHook("onRequest", proxyAuthGate);

      // Register /v1/* routes
      registerModelProxyRoutes(fastify, {
        getConfig: () => loadConfig().modelProxy,
        getRegistry: async () => {
          try {
            return await getModelRegistry();
          } catch {
            return null;
          }
        },
        streamSimple: (opts) => {
          const fn = getStreamSimpleFn();
          if (!fn) throw new Error("streamSimple not available");
          return callPiAiStreamSimple(fn, opts);
        },
      });

      // Register API key management routes (JWT-gated)
      registerModelProxyApiKeyRoutes(fastify, {
        networkGuard,
        getModelProxyConfig: () => loadConfig().modelProxy,
        writeModelProxyApiKeys: async (apiKeys) => {
          writeConfigPartial({ modelProxy: { apiKeys } });
        },
      });

      // Register refresh route (JWT-gated)
      registerModelProxyRefreshRoutes(fastify);

      // Register diagnostics route (JWT-gated). See change: filter-oauth-incompatible-models.
      registerModelProxyDiagnosticsRoutes(fastify);
    }
  }

  // ── Universal network guard (change: add-universal-network-guard) ────────
  // Registered LAST and UNCONDITIONALLY, so `request.isAuthenticated` reflects
  // every auth source when the guard evaluates. The full root `onRequest` chain
  // this sits behind:
  //   createHostGate (1429) → @fastify/cors (1430) → createMutationOriginGate
  //   (1456) → registerBearerAuth (1471) → registerAuthPlugin (conditional,
  //   1473) → createRouteTierGate (1488) → proxyAuthGate (conditional, above)
  //   → THIS HOOK.
  // "Last" is deliberately NOT anchored on the model-proxy gate above: with
  // `modelProxy` disabled that hook does not exist, so anchoring there would
  // silently drop the guard to second-to-last. (CSP is an `onSend` hook, so it
  // is not part of the `onRequest` ordering.)
  //
  // Being registered after the routes still covers them: Fastify binds root
  // hooks to routes at `preReady` (verified against fastify@5.12.1 — `addHook`
  // defers through `this.after` and then recurses `_addHook` over `kChildren`),
  // including the encapsulated child scopes plugin routes register into. It does
  // NOT cover a route registered after `ready()` — and none can be: Fastify refuses
  // it (`route()` → `throwIfAlreadyStarted('Cannot add route!')`, fastify@5.12.1
  // `lib/route.js:205`), so a plugin hot-load whose entry registers a route fails that
  // plugin (logged, status row `loaded:false`) and the route is never served. That
  // refusal IS the enforcement: never serve sensitive-namespace routes from a second
  // instance / after-start mechanism without this hook, and install the guard on any
  // future facility that adds routes after start. Pinned by
  // `__tests__/post-start-route-registration.test.ts`; re-verify after a fastify bump.
  // See change: harden-git-terminal-plugin-boundaries (S1r).
  fastify.addHook(
    "onRequest",
    createNetworkGuardHook({
      // Live thunk, never a boot snapshot: a CIDR added at runtime admits
      // without a restart (D15). Mirrors the per-route guard at 1499.
      trustedNetworks: admissionList,
      localToken,
      localTrust,
      getBypassUrls: () => config.authConfig?.bypassUrls ?? [],
      getPairingPrefixes: () => PUBLIC_PAIRING_PREFIXES,
    }),
  );
  // Puts the request's caller in scope for every containment decision made while serving it, so the
  // dashboard-state guard (token, identity key, config out of reach of path-taking routes) and the
  // prompt-ineligible rule for an unproven local caller need no per-site plumbing. Callback style on
  // purpose: `run(store, done)` is what keeps the rest of the lifecycle inside the store.
  // See change: close-container-loopback-impersonation (D8).
  fastify.addHook("onRequest", (request, _reply, done) => {
    runWithStateCaller(stateCallerFor(request, localTrust), done);
  });
  // Boot-time inert-entry warning (loopback entry in trustedNetworks /
  // bypassHosts). Memoized; the guard re-notes on each reparse.
  // See change: fix-trusted-network-tunnel-bypass (D3).
  noteTrustedList(liveTrustedNetworks(config.resolvedTrustedNetworks ?? []));

  // serve static files / SPA fallback.
  // Client-dir resolution — single strategy under change:
  // eliminate-electron-runtime-install. The legacy 5-strategy chain
  // (sibling/hoisted/monorepo/legacy paths) defended against runtime
  // re-extraction wiping the bundled tree. Under the immutable bundle
  // architecture that scenario cannot occur; the npm-resolver-anchored
  // path is the only durable identity across install layouts.
  //
  // Dev / monorepo fallbacks are still allowed when require.resolve
  // misses (e.g. running from a checked-out workspace where the web
  // package hasn't been linked yet).

  // Dynamic PWA manifest — MUST be registered before fastify-static so
  // explicit route matching wins over the static asset. See change:
  // add-dynamic-pwa-manifest-naming.
  registerManifestRoute(fastify, {
    clientDir,
    // Re-read config per request so Settings panel changes propagate
    // without a server restart. loadConfig() is fs-cheap (<1ms).
    getDashboardName: () => loadConfig().dashboardName,
  });

  // Register static file serving for production build.
  // Always enabled — in dev mode, Vite handles most requests via the
  // not-found proxy, but asset files (JS/CSS with hashed names) must be
  // served directly when Vite is not running (production fallback).
  if (hasProductionBuild) {
    await fastify.register(fastifyStatic, {
      root: clientDir,
      prefix: "/",
      // Serve pre-compressed sibling files (assets/foo.js.gz alongside foo.js)
      // directly when the client accepts gzip. This gives every compressed
      // response a stable Content-Length header — dynamic compression via
      // @fastify/compress streams responses without Content-Length, which
      // some HTTP/2 proxy chains (notably zrok free-tier) occasionally
      // stream-reset as ERR_ABORTED 500 in browsers.
      preCompressed: true,
      // `index.html` (and its `.gz`) is never served by the static handler: every HTML response
      // passes `sendIndexWithImportMap`, which inserts the host import map. A direct `/index.html.gz`
      // falls to the not-found handler (the SPA shell, map included). See change: decouple-plugins-from-core (6.4).
      index: false,
      allowedPath: (pathName) => pathName !== "/index.html" && pathName !== "/index.html.gz",
      // @fastify/static hands `setHeaders` a FastifyReply, not the raw
      // ServerResponse, so the header goes through `.header()`.
      setHeaders: (reply, filePath) => {
        if (filePath.endsWith(".html")) {
          reply.header("Cache-Control", "no-cache, no-store, must-revalidate");
        } else if (/[\\/]assets[\\/]/.test(filePath)) {
          // Content-hashed build output: safe to cache forever.
          reply.header("Cache-Control", "public, max-age=31536000, immutable");
        }
      },
    });
  }

  // An unmatched `/api` path is a JSON 404 in every mode, never `index.html` (or a
  // Vite proxy hop: Vite proxies `/api` straight back here). The guard's own two path
  // views decide, so an encoded or dotted spelling cannot reach the SPA shell either; an
  // unparseable target gets the same answer. See change: retro-ux-credential-vault (D7).
  const replyIfApiNotFound = (request: FastifyRequest, reply: FastifyReply): FastifyReply | undefined => {
    const target = parseGuardTarget(request.url);
    const underApi = (p: string) => p === "/api" || p.startsWith("/api/");
    if (target && !underApi(target.raw) && !underApi(target.resolved)) return undefined;
    const rawPath = request.url.split(/[?#]/, 1)[0].slice(0, 200);
    return reply.code(404).send({ success: false, error: "not_found", message: `No API route for ${request.method} ${rawPath}` });
  };

  // A missing hashed `/assets/*` file is a real 404, never the SPA shell: serving HTML for a JS chunk
  // yields a MIME error and lets stale tabs cache garbage. The client's stale-chunk recovery reloads on it.
  const replyIfAssetNotFound = (request: FastifyRequest, reply: FastifyReply): FastifyReply | undefined => {
    // Canonicalise like `replyIfApiNotFound`: an encoded spelling (`/%61ssets/x.js`) is the same asset path.
    const target = parseGuardTarget(request.url);
    if (!target || !(target.raw.startsWith("/assets/") || target.resolved.startsWith("/assets/"))) return undefined;
    return reply.code(404).header("Cache-Control", "no-store").type("text/plain; charset=utf-8").send("Not found");
  };

  const indexSender = createIndexHtmlSender(clientDir, { trustedTypesMode });
  // Every HTML shell response carries a per-response nonce on its import map; `registerCsp`'s onSend hook
  // reads the same memoized nonce for the strict policy header. Off mode emits no strict policy → no nonce.
  // See change: harden-cors-and-csp-reporting (D9).
  const indexHtml = {
    sendIndexWithImportMap: (reply: FastifyReply) =>
      indexSender.sendIndexWithImportMap(reply, cspMode === "off" ? undefined : { nonce: cspNonceFor(reply) }),
  };

  if (config.dev) {
    // Dev mode: proxy to Vite dev server, fall back to production build
    const VITE_PORTS = [3000, 5173, 5174];
    let vitePort = 0;

    async function detectVitePort(): Promise<number> {
      for (const port of VITE_PORTS) {
        try {
          const res = await fetch(`http://localhost:${port}/`, { signal: AbortSignal.timeout(500) });
          if (res.ok) return port;
        } catch { /* not listening */ }
      }
      return 0;
    }

    vitePort = await detectVitePort();

    /** Proxy `request.url` to Vite; the reply when Vite answered, `undefined` when it is down (re-probed next time). */
    const proxyToVite = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | undefined> => {
      if (!vitePort) vitePort = await detectVitePort();
      if (!vitePort) return undefined;
      try {
        const viteUrl = `http://localhost:${vitePort}${request.url}`;
        const res = await fetch(viteUrl);
        const contentType = res.headers.get("content-type");
        if (contentType) reply.header("Content-Type", contentType);
        reply.code(res.status);
        markViteProxied(reply); // dev response: baseline CSP only, no strict/nonce/report destination (D10)
        return reply.send(Buffer.from(await res.arrayBuffer()));
      } catch {
        vitePort = 0; // Vite stopped — re-probe next time
        return undefined;
      }
    };

    // `/` and `/index.html` keep today's order: Vite first (its HTML carries no injected map), then the
    // production HTML with the map (D21, R21).
    if (hasProductionBuild) {
      const devHtml = async (request: FastifyRequest, reply: FastifyReply) =>
        (await proxyToVite(request, reply)) ?? indexHtml.sendIndexWithImportMap(reply);
      fastify.get("/", devHtml);
      fastify.get("/index.html", devHtml);
    }

    fastify.setNotFoundHandler(async (request, reply) => {
      const apiMiss = replyIfApiNotFound(request, reply);
      if (apiMiss) return apiMiss;
      // Try Vite proxy first
      const proxied = await proxyToVite(request, reply);
      if (proxied) return proxied;
      const assetMiss = replyIfAssetNotFound(request, reply);
      if (assetMiss) return assetMiss;
      // Fallback: serve production build if available
      if (hasProductionBuild) return indexHtml.sendIndexWithImportMap(reply);
      return reply.code(404).send({ error: "API-only mode: no client build available. Install @blackbelt-technology/pi-dashboard-web or run npm run build." });
    });
  } else if (hasProductionBuild) {
    // Production mode: SPA fallback (and the explicit `/`, `/index.html`) through the import-map sender.
    fastify.get("/", (_request, reply) => indexHtml.sendIndexWithImportMap(reply));
    fastify.get("/index.html", (_request, reply) => indexHtml.sendIndexWithImportMap(reply));
    fastify.setNotFoundHandler(async (request, reply) => {
      const apiMiss = replyIfApiNotFound(request, reply);
      if (apiMiss) return apiMiss;
      const assetMiss = replyIfAssetNotFound(request, reply);
      if (assetMiss) return assetMiss;
      return indexHtml.sendIndexWithImportMap(reply);
    });
  } else {
    fastify.setNotFoundHandler(async (request, reply) => {
      const apiMiss = replyIfApiNotFound(request, reply);
      if (apiMiss) return apiMiss;
      return reply.code(500).send({ error: "No client build found. Run `npm run build` first." });
    });
  }

  const server: DashboardServer = {
    inject: fastify.inject.bind(fastify) as FastifyInstance["inject"],
    sessionManager,
    eventStore,
    browserGateway,
    pendingDashboardSpawns,
    pendingInitialPromptRegistry,
    directoryService,
    sessionOrderManager,

    flush() {
      metaPersistence.flushAll();
      preferencesStore.flush();
    },

    httpPort() {
      const addr = fastify.server.address();
      if (addr && typeof addr === "object") return addr.port;
      return null;
    },
    tls: tlsListener,
    piPort() {
      // TCP only: a UDS listener has no port, and callers of `piPort()` are
      // building `ws://host:<port>` URLs. Socket-transport callers read
      // `piGateway.transport()` instead. See change:
      // add-pi-gateway-transport-identity (task 2.9).
      const addr = piGateway.address();
      return typeof addr === "number" ? addr : null;
    },

    async start(opts: { deadlineMs?: number | null } = {}) {
      // D1: bound + tear down. A failure after `piGateway.start()` must not
      // leave this process holding the gateway port, and a startup that never
      // settles must not linger forever. Teardown preserves the original error.
      await runBoundedStartup({
        deadlineMs: opts.deadlineMs ?? null,
        core: () => server._startCore(),
        teardown: async () => {
          // Disarm the host-gate rate-limiter window flush (created unref'd
          // below) so a failed/aborted startup leaves nothing ticking.
          clearInterval(hostGateFlushTimer);
          // Gateway FIRST — it is the port bound earliest and the one the
          // captured zombie held. `stop()` also clears `pingTimer`, which is
          // what actually lets the process exit.
          try { piGateway.stop(); } catch { /* ignore */ }
          // After the gateway: bridge teardown ends sessions (→ schedule);
          // stop() clears pending grace timers and latches the sweeper.
          // See change: archive-service-sessions-on-end.
          archiveSweeper.stop();
          stopServerLogRotation?.();
          stopKeeperLogSweeps?.();
          if (secondFastify) {
            try { await secondFastify.close(); } catch { /* ignore */ }
            secondFastify = null;
          }
          try { await tlsListener.stop(); } catch { /* ignore */ }
          try { await previewDispatch?.close(); } catch { /* ignore */ }
          try { liveCapabilities.close(); } catch { /* ignore */ }
          try { await previewPool?.close(); } catch { /* ignore */ }
          try { await fastify.close(); } catch { /* ignore */ }
        },
      });
    },

    // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: legacy server wiring, grandfathered; decompose in a dedicated refactor, not piecemeal
    async _startCore() {
      stopServerLogRotation = startServerLogRotation({ maxBytes: loadConfig().serverLog.maxBytes });
      // Clean up orphan headless processes from a previous server instance
      await browserGateway.headlessPidRegistry.cleanupOrphans();

      // Wire the singleton KeeperManager into the headless-pid registry so
      // `cleanupKeeperOrphans` can reattach surviving keepers after a server
      // restart. Same instance the spawn path uses. The registry no longer
      // writes RPC lines: `dispatch_extension_command` is retired (the bridge
      // dispatches in-process) as of change
      // retire-slash-dispatch-via-expand-prompt-templates.
      // See change: add-rpc-stdin-dispatch-with-keeper-sidecar.
      try {
        browserGateway.headlessPidRegistry.setKeeperWriter(getKeeperManager());
        const keeperAliveIds = await browserGateway.headlessPidRegistry.cleanupKeeperOrphans();
        // Class 1 synchronous liveness gate: a candidate whose keeper+pi the
        // reclaim found alive was never lost — drop it before the offer is
        // built and consume its marker. Runs before the broadcast below.
        // See change: fix-recovery-offer-bridge-liveness-gate.
        for (const id of keeperAliveIds) {
          if (liveRecoveryCandidates.has(id)) {
            retractRecoveryCandidate(id, "keeper-alive");
          }
        }
        // Startup keeper-log sweep (fix-runaway-keeper-log-growth D5): runs
        // after discovery has classified live vs dead keepers, and seeds the
        // stats snapshot /api/health serves. Truncates oversized, expired or
        // over-budget dead-session logs; never unlinks. Then repeats without
        // blocking (harden-log-retention-and-meta-writes D3).
        const reportSweep = (sweep: KeeperLogSweepResult) => {
          if (sweep.reclaimedFiles === 0) return;
          console.log(
            `[dashboard] keeper-log sweep: reclaimed ${sweep.reclaimedFiles} file(s) / ${sweep.reclaimedBytes} bytes` +
              ` (scanned ${sweep.scanned}, skipped live ${sweep.skippedLive})`,
          );
        };
        reportSweep(getKeeperManager().sweepKeeperLogs());
        stopKeeperLogSweeps = getKeeperManager().startPeriodicSweep(reportSweep);
      } catch (err) {
        console.warn("[dashboard] keeper-manager wire-up failed (RPC dispatch disabled):", err);
      }

      // Spawned pi sessions must connect back to THIS server's gateway, not
      // the config-default piPort. Critical for multi-instance setups (e.g. a
      // git-worktree dashboard on a non-default --pi-port). See
      // setSpawnDashboardPiPort in process-manager.ts.
      {
        const { setSpawnDashboardPiPort } = await import("./spawn-process/process-manager.js");
        // The bind host is supplied below, once the listener policy is known: the
        // gateway's ACTUAL TCP host is not always `config.host`.
        // See change: harden-credential-proof-binding.
        setSpawnDashboardPiPort(config.piPort);
        // Pin spawned sessions to the transport actually served (read lazily,
        // after the gateway starts) — never to another instance's socket.
        // See change: fix-gateway-socket-stale-owner (D6).
        const { setSpawnGatewayTransport } = await import("./spawn-process/process-manager.js");
        setSpawnGatewayTransport(() => {
          const { listeners } = piGateway.bridgeListeners();
          const t = piGateway.transport();
          if (listeners.includes("unix") && t?.transport === "unix") return { transport: "unix", path: t.path };
          if (listeners.includes("loopback-fallback")) return { transport: "loopback-fallback" };
          return { transport: "tcp" };
        });
      }

      // Claim (or attach to) this HOME's rendezvous BEFORE the gateway starts
      // listening: the record is what an unpinned bridge resolves its
      // dashboard through, and until this call existed no `server.lock` was
      // ever written for a running dashboard (task 2.0a).
      //
      // An attach-mode instance still binds its own per-instance socket and
      // serves pinned bridges — it just never claims the HOME's default
      // (task 2.0c).
      try {
        const { ensureInstanceId } = await import("./lifecycle/instance-id.js");
        const { establishHomeRendezvous } = await import("./lifecycle/home-rendezvous.js");
        homeRendezvous = await establishHomeRendezvous({
          httpPort: config.port,
          piPort: config.piPort,
          version: pkgVersion,
          identity: ensureInstanceId(undefined, config.piPort),
          bindHost: config.host,
          // NO signal handlers. `installReleaseHandlers` ends in
          // `process.exit(0)`, and `cli.ts` already owns SIGTERM/SIGINT
          // (`recordExitIntent` → `flush` → exit). A second exit-forcing
          // handler registered from inside `start()` races that teardown and
          // can cost the exit-intent record. Release happens in `stop()`; a
          // record left behind by a signal is safe, because every reader
          // verifies liveness + identity before trusting it, and the next
          // starter takes over through acquire-then-verify.
          installHandlers: false,
        });
        console.log(`[home-lock] rendezvous mode: ${homeRendezvous.mode}`);
      } catch (err) {
        // A dashboard that cannot claim the rendezvous still serves pinned
        // bridges; refusing to boot would be a worse failure than no default.
        console.warn("[home-lock] could not establish the rendezvous:", err);
      }

      // D10/D15 (tasks 8.1, 8.6, 5.2): the default POSIX start binds the unix
      // socket and NO TCP port. TCP survives as an explicit `PI_GATEWAY_TCP`
      // opt-in (bridge auth mandatory — section 6) and as the loopback
      // fallback where a socket is unrepresentable, pinned to 127.0.0.1.
      {
        const { resolveLocalGatewayEndpoint } = await import(
          "@blackbelt-technology/pi-dashboard-shared/dashboard-paths.js"
        );
        const { decideGatewayListeners, isTcpOptIn, spawnDialHost } = await import("./pi/gateway-transport-policy.js");
        const policy = decideGatewayListeners({
          local: resolveLocalGatewayEndpoint(undefined, config.piPort),
          tcpOptIn: config.gatewayTcp ?? isTcpOptIn(process.env),
          host: config.host,
          piPort: config.piPort,
        });
        console.log(`[pi-gateway] ${policy.reason}`);
        // Spawned bridges dial — and on a loopback host demand the counter-proof
        // from — the host the gateway really binds (`policy.tcp.host`; 127.0.0.1 on
        // the fallback path), never the HTTP bind host.
        {
          const { setSpawnDashboardPiPort } = await import("./spawn-process/process-manager.js");
          setSpawnDashboardPiPort(config.piPort, spawnDialHost(policy));
        }
        const { startGatewayListeners } = await import("./pi/gateway-listeners.js");
        await startGatewayListeners(piGateway, policy, { piPort: config.piPort });
      }

      // Load plugin server entries BEFORE fastify.listen() so plugins can
      // register routes. Fastify rejects route registration after listen().
      // Failure-isolated per-plugin via loader; awaited so all routes are
      // mounted before requests can arrive.
      //
      // Plugin-owned WS routes (change: add-browser-relay D1): the runtime
      // registry resolves plugin scopes inside routeScopeForUrl, AFTER the
      // four core prefixes. Wired BEFORE loadServerEntries so a plugin
      // registering during its activation is immediately routable.
      const wsRouteRegistry = getWsRouteRegistry();
      setPluginScopeResolver((path) => wsRouteRegistry.resolveScope(path));
      // Spawn-env contributors of a plugin disabled in config are skipped at
      // each spawn (the loader has no teardown hook). Same predicate as the
      // loader's `isEnabled` below. See change: add-context-mode-settings-plugin.
      setSpawnEnvPluginEnabledCheck((pluginId) => {
        const pluginCfg = getPluginConfigFromFile(loadConfig(), pluginId) as Record<string, unknown>;
        const manifest = discoverPlugins().find((p) => p.manifest.id === pluginId)?.manifest;
        return resolvePluginEnabled(pluginCfg, manifest?.defaultEnabled);
      });
      try {
        // Runtime-client registry: derives `PluginStatus.client` at every status read (live content hash,
        // trust, config) and serves the admitted-plugin listing. See change: decouple-plugins-from-core (6.7).
        const runtimeClients = installRuntimeClientRegistry();
        const pluginLoadDeps: ServerLoadDeps = {
          // pi-package server entries stay refused until the operator grants server trust (D12, R9).
          isServerTrusted,
          // A failed activation (boot OR a post-boot hot-load) drops the plugin's capability prefixes at once.
          // See change: add-plugin-capability-routes (D2).
          onActivationFailed: (pluginId) => {
            capabilityRegistry.releasePlugin(pluginId);
          },
          isEnabled: (pluginId) => {
            const cfg = loadConfig();
            const pluginCfg = getPluginConfigFromFile(cfg, pluginId) as Record<string, unknown>;
            // defaultEnabled (add-browser-relay GAP B): an explicit config
            // `enabled` wins; else the manifest default (false = opt-in
            // plugin, e.g. `browser`); else the historical default-allow.
            const manifest = discoverPlugins().find((p) => p.manifest.id === pluginId)?.manifest;
            return resolvePluginEnabled(pluginCfg, manifest?.defaultEnabled);
          },
          requirementDeps: {
            listInstalled: () => packageManagerWrapper.listInstalled("global"),
            isModelProxyEnabled: () => modelProxyMounted,
          },
          // Supplies the validated config a `requires.paths` ${configKey}
          // placeholder resolves against. See change: add-apple-tools-imcp-plugin.
          getPluginConfig: (id) =>
            getPluginConfigFromFile(loadConfig(), id) as Record<string, unknown>,
          // Bracket this plugin's activation for route-owner attribution (D24): the
          // next plugin's createContext re-begins; the finally below ends.
          createContext: (plugin) => (routeOwners.begin(plugin.manifest.id), pluginManifestEmits.set(plugin.manifest.id, plugin.manifest.emits ?? []), (plugin.manifest.consumesServicePrefix ? pluginServicePrefixes.set(plugin.manifest.id, plugin.manifest.consumesServicePrefix) : pluginServicePrefixes.delete(plugin.manifest.id)), recordPluginPolicyOwnership(plugin), createServerPluginContext(
            {
              fastify,
              isPiExtensionInstalled,
              // pi-resources seams (design D4/D5). Default read mirrors
              // `GET /api/pi-resources` (SWR); `fresh` = a scan started after
              // the call. Raw scan, no provenance join. See change: add-skill-atlas-screen.
              getPiResources: async (cwd?: string, opts?: { fresh?: boolean }) => {
                const key = cwd ?? process.cwd();
                if (opts?.fresh) return directoryService.refreshPiResourcesFresh(key);
                const cached = directoryService.getPiResources(key);
                if (cached?.stale) void directoryService.refreshPiResources(key).catch(() => { /* next read retries */ });
                return cached?.data ?? directoryService.refreshPiResources(key);
              },
              onPiResourcesInvalidated: (handler: (cwd: string | undefined) => void) =>
                directoryService.onPiResourcesInvalidated(handler),
              // `isConnected` = open bridge socket, trusted plugins only (same
              // gate as abortSpawnedRun). See change: polish-automation-board.
              sessionManager: createPluginSessionManager({
                listActive: () => sessionManager.listActive(),
                listAll: () => sessionManager.listAll(),
                getSession: (id: string) => sessionManager.get(id),
                isSessionConnected: (id: string) => piGateway.isSessionConnected(id),
                trusted: (plugin.manifest.priority ?? 1000) <= 100,
              }),
              eventStore: {
                getEvents: (sessionId) => eventStore.getEvents(sessionId, 0),
                getLatestEvent: (sessionId) => {
                  const events = eventStore.getEvents(sessionId, 0);
                  return events.length > 0 ? events[events.length - 1] : undefined;
                },
              },
              broadcastToSubscribers: (msg) => {
                // Intercept plugin_intents broadcasts and cache them so
                // reconnecting clients can replay the current intent state.
                // See change: adopt-server-driven-intent-rendering.
                const m = msg as { type?: string; pluginId?: string; sessionId?: string | null; slot?: string; intent?: unknown } | undefined;
                if (m && m.type === "plugin_intents" && typeof m.pluginId === "string" && typeof m.slot === "string") {
                  pluginIntentCache.set(
                    m.pluginId,
                    m.sessionId ?? null,
                    m.slot as Parameters<typeof pluginIntentCache.set>[2],
                    (m.intent ?? null) as Parameters<typeof pluginIntentCache.set>[3],
                  );
                }
                // §10 / 18.37b: a plugin's GLOBAL (non-session) frame is a domain event.
                // Enforced + a host policy ⇒ per-socket policy fan-out; else the plain
                // broadcast. Session-scoped frames, intents and config echoes keep
                // their own roads (owner-gated / replay-cached / settings).
                if (m && typeof m.type === "string" && m.sessionId == null && !NON_DOMAIN_PLUGIN_FRAMES.has(m.type)) {
                  browserGateway.broadcastDomainEvent(msg as ServerToBrowserMessage, plugin.manifest.id, m.type);
                } else {
                  browserGateway.broadcast(msg as ServerToBrowserMessage);
                }
              },
              subscribeSession: (sessionId, handler) => {
                // Trusted gate — same priority rule as the other control-plane
                // seams (sendExtensionMessage / emitEventToSession). Untrusted
                // plugins receive nothing.
                // See change: add-chat-gateway.
                if ((plugin.manifest.priority ?? 1000) > 100) return () => {};
                const unsub = browserGateway.addInProcessSubscriber(sessionId, handler);
                // Replay any ALREADY-pending PromptBus request so a gateway
                // that (re)subscribes renders an open ask_user instead of a
                // dead card.
                browserGateway.replayPendingPromptsTo(sessionId, handler);
                return unsub;
              },
              registerPiHandler: (type, handler) => {
                const arr = pluginPiHandlers.get(type) ?? [];
                arr.push(handler);
                pluginPiHandlers.set(type, arr);
              },
              onEvent: (handler) => {
                pluginRawEventSubs.add(handler);
                return () => pluginRawEventSubs.delete(handler);
              },
              onSessionEnded: (handler) => {
                pluginSessionEndSubs.add(handler);
                return () => pluginSessionEndSubs.delete(handler);
              },
              onSessionStatusEnded: (handler) => {
                pluginSessionStatusEndSubs.add(handler);
                return () => pluginSessionStatusEndSubs.delete(handler);
              },
              appendEvent: (sessionId, event) => appendPluginOwnedEvent(plugin.manifest.id, sessionId, event),
              registerStorePolicy: (policy) => getPluginPolicyRegistry().registerStorePolicy(plugin.manifest.id, policy),
              registerDeliveryPolicy: (policy) => getPluginPolicyRegistry().registerDeliveryPolicy(plugin.manifest.id, policy),
              registerReplayCarry: (handler) => getPluginPolicyRegistry().registerReplayCarry(plugin.manifest.id, handler),
              onSessionResolved: (handler) => {
                const id = plugin.manifest.id;
                let set = pluginSessionResolvedSubs.get(id);
                if (!set) {
                  set = new Set();
                  pluginSessionResolvedSubs.set(id, set);
                }
                set.add(handler);
                return () => set.delete(handler);
              },
              // Side-thread gate (D2): a `/btw` prompt for a session without the
              // capability is refused with an explanation in its chat.
              // See change: add-btw-side-thread.
              // A `/reload` text rides the reload busy rule + queue, never
              // straight to the bridge. See change: fix-reload-during-run (D5).
              sendToSession: (sessionId, text, opts) => {
                const msg = buildPluginSendPrompt(sessionId, text, opts);
                const send = () =>
                  sendPromptExplainingBtwRefusal(
                    { sessionManager, piGateway, eventStore, broadcastEvent: (sid, seq, ev) => browserGateway.broadcastEvent(sid, seq, ev) },
                    sessionId,
                    msg,
                  );
                const routed = routeReloadPrompt(sessionId, msg, reloadCtx(), send, "plugin");
                return routed === "continue" ? send() : routed !== "error";
              },
              // Session-spawn hook. Gated to first-party/trusted plugins
              // (priority <= 100 by convention). Untrusted plugins get a
              // hook that always rejects. The flow (incl. the optional `worktree`
              // block) lives in `createPluginSpawnHook`.
              // See change: add-automation-plugin, add-plugin-spawn-worktree.
              spawnSession: createPluginSpawnHook({
                plugin: { id: plugin.manifest.id, priority: plugin.manifest.priority },
                defaultModel: () => loadConfig().defaultModel,
                mintSpawnToken,
                validateAcp: validatePluginAcpSpawn,
                pendingPluginRefRegistry,
                pendingInitialPromptRegistry,
                pendingAttachRegistry,
                spawnPi: (cwd, o) => spawnPiSession(cwd, o as Parameters<typeof spawnPiSession>[1]),
                spawnAcp: spawnAcpSession,
                armWatchdog: (cwd, result) => armSpawnWatchdog(cwd, "headless", result),
                registerHeadlessPid: (pid, cwd, child, token, result) =>
                  browserGateway.headlessPidRegistry.register(
                    pid,
                    cwd,
                    child as Parameters<typeof browserGateway.headlessPidRegistry.register>[2],
                    token,
                    keeperOptsFromSpawnResult(result),
                  ),
                ensureWorktree: (o) =>
                  ensureWorktree({ ...o, knownCwds: knownFolderCwds, admitOptions: { onIndeterminate: cwdAdmissionLogger } }),
                resolveCwdPolicy: (cwd) => cwdPolicyRegistry.resolve(cwd),
                autoInitEnabled: () => preferencesStore.getAutoInitWorktreeOnSpawn(),
                startWorktreeInit: (cwd, o) => startWorktreeInit(cwd, { ...o, registry: worktreeInitRegistry }),
                awaitInitRun: (cwd) => awaitInitRun(worktreeInitRegistry, cwd),
                isStopping: () => serverStopping,
              }),
              // Spawn-env contributor hook. Trusted-gated like `spawnSession`
              // (policy, not a sandbox); untrusted plugins get a no-op.
              // See change: add-context-mode-settings-plugin.
              registerSpawnEnvContributor: (fn, opts) =>
                registerSpawnEnvContributorForPlugin(plugin.manifest, fn, opts),
              // Session-abort hook. Gated to first-party/trusted plugins
              // (priority <= 100), mirroring `spawnSession`. Untrusted plugins
              // get a hook that returns false without sending anything.
              // See change: automation-ui-mockup-parity.
              abortSession: (sessionId) => {
                const trusted = (plugin.manifest.priority ?? 1000) <= 100;
                if (!trusted) return false;
                return piGateway.sendToSession(sessionId, { type: "abort", sessionId });
              },
              // Session-shutdown hook (Chat Gateway `!close`). Reuses the ONE
              // shutdown body the browser + REST paths share — never a parallel
              // {type:"shutdown"} send (#449/#452). Same trust gate as above.
              // See change: chat-gateway-close-command.
              shutdownSession: async (sessionId) => {
                const trusted = (plugin.manifest.priority ?? 1000) <= 100;
                if (!trusted) return false;
                if (!sessionManager.get(sessionId)) return false;
                await browserGateway.shutdownSession(sessionId);
                return true;
              },
              // Terminate an automation run's spawned session. Same trust
              // gate as spawnSession/abortSession. Both branches resolve through
              // the ONE shared terminator (`createAbortSpawnedRun`): `graceful`
              // sends a clean-exit hint first; the spawn token reclaims a run
              // not yet registered.
              // See change: fix-automation-stop-zombie-runs, fix-session-reclaim-tmux.
              abortSpawnedRun: async (args) => {
                const trusted = (plugin.manifest.priority ?? 1000) <= 100;
                if (!trusted) return false;
                return abortSpawnedRunImpl(args);
              },
              // Plugin session-close hook: closer + close requests for sessions
              // this plugin declared. Same trust gate as spawnSession.
              // See change: add-session-close-plugin-hook.
              ...createPluginSessionCloseApi(
                {
                  registry: sessionClosers,
                  getSession: (id) => sessionManager.get(id),
                  // Same confirmed shutdown-hint + shared-terminator path as a
                  // graceful abortSpawnedRun (failures counted there).
                  closeNow: (id) => abortSpawnedRunImpl({ sessionId: id, graceful: true }),
                  markArchiveOnEnd,
                  onCloseRequest: () => embedLifecycle.metrics.recordPluginCloseRequest(),
                },
                plugin.manifest.id,
                (plugin.manifest.priority ?? 1000) <= 100,
              ),
              // Pin a tightening cwd capability floor. Same trust gate as
              // spawnSession (priority <= 100). Untrusted plugins get a no-op
              // so a forged manifest cannot constrain unrelated sessions.
              // Throws (observable) when the policy carries extensions/
              // extensionConfig or the target is overly broad (design B3/B7).
              // See change: add-plugin-spawn-scope.
              registerCwdPolicy: (cwd, policy) => {
                const trusted = (plugin.manifest.priority ?? 1000) <= 100;
                if (!trusted) return;
                cwdPolicyRegistry.register(plugin.manifest.id, cwd, policy);
              },
              // Raise the `cwd` access dialog for a user-initiated write whose cwd
              // the plugin's guard refused. Same trust gate as registerCwdPolicy
              // (priority <= 100); an untrusted plugin's hook resolves `refuse`
              // without raising anything. See change: harden-plugin-cwd-admission.
              holdCwdDenial: createCwdHold({
                pluginId: plugin.manifest.id,
                trusted: (plugin.manifest.priority ?? 1000) <= 100,
                known: pluginServiceRegistry.get("host.knownFolderCwds") as () => string[],
                logger: { warn: (m) => console.warn(m) },
                admitOptions: { onIndeterminate: cwdAdmissionLogger },
              }),
              // Remove the caller's own cwd policy (owner-scoped, idempotent).
              // No-op for untrusted plugins. See change: add-plugin-spawn-scope.
              unregisterCwdPolicy: (cwd) => {
                const trusted = (plugin.manifest.priority ?? 1000) <= 100;
                if (!trusted) return;
                cwdPolicyRegistry.unregister(plugin.manifest.id, cwd);
              },
              // Mint a fresh spawn-correlation token for a caller that must
              // KNOW it before spawnSession (persisting it as crash-recovery
              // state). Trusted-gated: an untrusted plugin's spawns are
              // rejected anyway, so a minter would only widen the surface —
              // its hook THROWS instead. See change:
              // relocate-goal-product-to-plugin (D1-#1).
              mintSpawnToken: () => {
                const trusted = (plugin.manifest.priority ?? 1000) <= 100;
                if (!trusted) {
                  throw new Error(`mintSpawnToken not permitted for plugin "${plugin.manifest.id}"`);
                }
                return mintSpawnToken();
              },
              // Guarded UTF-8 file read for plugin routes that return file CONTENT: `null` when the
              // dashboard-state / pi-agent-credential guard refuses the real path (caller from the
              // `onRequest` scope) or the opened handle. Not trust-gated (it only narrows).
              // See change: close-security-map-high-findings (D1, H1).
              readFileGuarded: guardedReadFile,
              // Public base for plugin OAuth return URLs: same resolution as the dashboard login redirect.
              // See change: add-google-connect.
              getDashboardBaseUrl: () => resolveRedirectBase(config.port, config.authConfig?.redirectBaseUrl).base,
              // Rename a live session: in-memory + `session_updated` broadcast
              // + `rename_session` to pi — the host's own rename block, lifted
              // verbatim (the broadcast carries `{ name: name || undefined }`).
              // Trusted-gated; false for unknown session / non-string or empty
              // name. See change: relocate-goal-product-to-plugin (D1-#4).
              renameSession: (sessionId, name) => {
                const trusted = (plugin.manifest.priority ?? 1000) <= 100;
                if (!trusted) return false;
                if (typeof name !== "string" || name.length === 0) return false;
                if (!sessionManager.get(sessionId)) return false;
                // Empty names never reach here (rejected above, E9) — the
                // host's old `name || undefined` normalization is dead by
                // design; see relocate-goal-product-to-plugin (D1-#4 note).
                // A plugin rename is a SYSTEM rename: it overwrites the name but never
                // downgrades `user`. See change: investigate-auto-name-provenance-relabel.
                const updates = systemRenameUpdates(sessionManager.get(sessionId), name);
                sessionManager.update(sessionId, updates);
                browserGateway.broadcastSessionUpdated(sessionId, updates);
                piGateway.sendToSession(sessionId, { type: "rename_session", sessionId, name, origin: "system" });
                return true;
              },
              // Merge a plugin-owned ref onto a session — post-spawn sibling
              // of the register-time pluginRef merge. Same sanitization
              // boundary (reserved keys, cross-owner keys, first-writer-wins,
              // warn-once) via the shared registry instance, so spawn-filed
              // and assign-merged keys claim ownership in ONE map.
              // `persist !== false` = memory + .meta.json + broadcast
              // (warn-only on meta failure, same posture as the goal routes);
              // `persist: false` = memory only (C2e). See change:
              // relocate-goal-product-to-plugin (D1-#5).
              // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: legacy server wiring, grandfathered; decompose in a dedicated refactor, not piecemeal
              assignSessionRef: (sessionId, ref, opts) => {
                const trusted = (plugin.manifest.priority ?? 1000) <= 100;
                if (!trusted) return false;
                if (typeof sessionId !== "string" || !sessionManager.get(sessionId)) return false;
                const persist = opts?.persist !== false;
                // Durable: persisted refs go into the plugin's `pluginRefs` bag,
                // which the routine full-overwrite save keeps (session/plugin-refs.ts).
                const sanitized = applyPluginRef(
                  { sessionManager, sanitize: pendingPluginRefRegistry.sanitize },
                  sessionId, plugin.manifest.id, ref, { persist },
                );
                if (Object.keys(sanitized).length === 0) return true;
                if (persist) {
                  const session = sessionManager.get(sessionId);
                  if (session?.sessionFile) {
                    try {
                      mergeSessionMeta(session.sessionFile, {
                        ...sanitized,
                        pluginRefs: session.pluginRefs,
                      } as Partial<SessionMeta>);
                    } catch (err) {
                      console.warn(
                        `[plugin-assignSessionRef] failed to persist ref to .meta.json for ${sessionId}:`,
                        err,
                      );
                    }
                  }
                  browserGateway.broadcastSessionUpdated(
                    sessionId,
                    sanitized as Partial<DashboardSession>,
                  );
                }
                return true;
              },
              // Subscribe to server shutdown. Dispatched in stop() at the
              // goal-supervisor dispose point (before piGateway.stop()),
              // try/catch per sub. Not trust-gated. See change:
              // relocate-goal-product-to-plugin (D1-#8).
              onShutdown: (fn) => {
                pluginShutdownSubs.add(fn);
                return () => {
                  pluginShutdownSubs.delete(fn);
                };
              },
              // Workspace seam (add-chat-gateway-team-controls): read-only,
              // store-anchored, over-fire tolerant. Not trust-gated. The
              // accessor maps to `{id,name,folders}` and re-clones so the
              // plugin can never mutate host state.
              listWorkspaces: () =>
                preferencesStore.getWorkspaces().map((w) => ({
                  id: w.id,
                  name: w.name,
                  folders: [...w.folders],
                })),
              onWorkspacesChanged: (handler) => preferencesStore.onWorkspacesChanged(handler),
              // The host's network guard — the SAME instance core mounts on
              // its own route groups. Attaching a guard only tightens, so
              // this is NOT trust-gated. See change:
              // relocate-goal-product-to-plugin (D1-#7).
              networkGuard,
              // `ctx.serveApp`: trust-gated (bundled plugin dir, `auth.trustedPlugins` OR legacy `auth.capabilityRoutePlugins`),
              // mounts `/apps/<appId>/`. See change: add-plugin-capability-routes (D2, D5).
              serveApp: createHostServeApp({
                fastify,
                plugin: { packageDir: plugin.packageDir, manifestId: plugin.manifest.id, source: plugin.source },
                readConfiguredIds: () => loadConfig().auth?.capabilityRoutePlugins ?? [],
              }),
              // `ctx.registerCapabilityRoute` / `ctx.requestPrincipal`: the same trust decision as `serveApp`
              // (bundled plugin dir, `auth.trustedPlugins` or `auth.capabilityRoutePlugins`), read when the
              // plugin activates. See change: add-plugin-capability-routes (D2, D4).
              ...(() => {
                const pluginTrust = createPluginTrustCheck({
                  plugin: { packageDir: plugin.packageDir, manifestId: plugin.manifest.id, source: plugin.source },
                  readConfiguredIds: () => loadConfig().auth?.capabilityRoutePlugins ?? [],
                });
                return {
                  registerCapabilityRoute: createHostCapabilityRoute({ registry: capabilityRegistry, pluginId: plugin.manifest.id, isTrusted: pluginTrust }),
                  requestPrincipal: createPluginRequestPrincipal({ isTrusted: pluginTrust(), isEnforced: identityEnforced, localTrust }),
                };
              })(),
              // Emit a configured pi event into a session (relayed as a
              // `plugin_emit_event` control message; the in-session bridge
              // re-emits it on pi.events). Same trust gate as abortSession.
              // See change: automation-emit-configured-event.
              // Only event types in the plugin's manifest `emits` (live; a plugin declaring
              // `consumesServicePrefix` also gets its accepted providers' emits) pass.
              // See change: harden-git-terminal-plugin-boundaries (D16).
              // Rejected plugin_action / plugin-route command counter (/api/health).
              // See change: update-flows-plugin (task 2.4).
              recordRejectedPluginAction: () => recordRejectedPluginAction(),
              emitEventToSession: (sessionId, eventType, data) =>
                pluginEventSeam.emitEventToSession(
                  (plugin.manifest.priority ?? 1000) <= 100,
                  (sid, m) => piGateway.sendToSession(sid, m),
                  sessionId, eventType, data,
                  {
                    pluginId: plugin.manifest.id,
                    allowed: () =>
                      pluginEventSeam.computeEmitAllowlist(plugin.manifest.id, {
                        manifestEmits: loadedManifestEmits,
                        servicePrefix: loadedServicePrefix,
                        serviceEntries: (prefix) => pluginServiceRegistry.entries(prefix),
                      }),
                  },
                ),
              // Raw server→extension control message to one session's bridge
              // socket — the `credentials_updated` lane, WITHOUT the
              // `pi.events` re-emit `plugin_emit_event` does. mcp-server-plugin
              // delivers the minted session token over this; a credential must
              // never ride the shared bus. Same trust gate as
              // emitEventToSession. See change: wire-mcp-session-token (D5).
              sendExtensionMessage: (sessionId, msg) =>
                pluginEventSeam.sendExtensionMessage(
                  (plugin.manifest.priority ?? 1000) <= 100,
                  (sid, m) => piGateway.sendToSession(sid, m as Parameters<typeof piGateway.sendToSession>[1]),
                  sessionId, msg,
                ),
              // Attributed to this plugin; owned-namespace keys are refused unless
              // `<source>` is this plugin's id (logged, no throw).
              provide: (name, value) => { pluginServiceRegistry.provide(plugin.manifest.id, name, value); },
              consume: <T = unknown>(name: string) =>
                pluginServiceRegistry.get<T>(name),
              // Prefix enumeration for publish/collect (in-process only).
              // See change: decouple-automation-action-registry.
              consumeAll: <T = unknown>(prefix: string) => pluginServiceRegistry.entries<T>(prefix),
              // plugin_action fans out by pluginId (manifest-authoritative, not
              // self-declared) so multiple plugins coexist; other custom types
              // stay single-owner. See change: fix-plugin-action-fanout-and-handlers.
              registerBrowserHandler: (type, handler) =>
                type === "plugin_action"
                  ? browserGateway.registerPluginActionHandler(
                      plugin.manifest.id,
                      (msg, ws) => handler(msg, ws as unknown),
                    )
                  : browserGateway.registerHandler(
                      type,
                      (msg, ws) => handler(msg, ws as unknown),
                      plugin.manifest.id,
                    ),
              // Scope/tier of this plugin's own browser→server frames; core tables
              // carry no plugin literals. See change: decouple-browser-plugin-protocol.
              registerWsMessageScope: (entries) => registerPluginWsMessageScope(plugin.manifest.id, entries),
              getPluginConfig: (id) => {
                const cfg = loadConfig();
                return getPluginConfigFromFile(cfg, id);
              },
              updatePluginConfig: async (id, partial) => {
                const cfg = loadConfig();
                const current = getPluginConfigFromFile(cfg, id);
                const merged = { ...current, ...partial };
                let rawConfig: Record<string, unknown> = {};
                try {
                  const raw = (await import('node:fs')).default.readFileSync(CONFIG_FILE, 'utf-8');
                  rawConfig = JSON.parse(raw);
                } catch { /* start fresh */ }
                rawConfig.plugins = { ...(rawConfig.plugins as Record<string, unknown> ?? {}), [id]: merged };
                const _fs = (await import('node:fs')).default;
                writeConfigFileSecure(CONFIG_FILE, `${JSON.stringify(rawConfig, null, 2)}\n`);
                browserGateway.broadcast({
                  type: 'plugin_config_update',
                  id,
                  // writeOnly fields (e.g. the browser plugin's per-profile SSO
                  // tokens) never cross to a client — spec add-browser-relay
                  // browser-plugin-settings F2 / GAP A.
                  config: redactPluginConfigForClient(id, merged),
                });
              },
              // In-process model runtime seam for plugin server entries (e.g. the
              // grammar plugin's llm backend) — mirrors the grammar-route wiring
              // above; maps `system`→`context.systemPrompt` (pi-ai contract).
              // See change: make-grammar-fully-plugin-contained.
              // Stored provider credentials for plugin server entries (e.g. the
              // quota plugin's usage fetch). Replaces deep-importing
              // provider-auth-storage from this package — a plugin published to
              // npm has no pi-dashboard-server source tree to reach into.
              //
              // Trust gate is SCOPE-based, deliberately NOT the `priority <= 100`
              // gate used by spawnSession/abortSession: `priority` also drives
              // slot render-order, so a plugin that renders late (quota = 600)
              // cannot raise it without moving its widget AND silently gaining
              // spawn/abort powers. Returns raw OAuth refresh/access tokens, so
              // untrusted plugins get `undefined`.
              // See change: publish-quota-plugin.
              // Own-namespace plugin credential store, plugin OAuth flows and
              // the private request lane. Not trust-gated: each is scoped to
              // the calling plugin's manifest id. See change:
              // expose-plugin-credential-and-oauth-seams (D2, D3, D7).
              pluginCredentials: (id) =>
                createPluginCredentialStore(id, { codec: getCredentialCodec("plugin-credentials") }),
              // Declared + user-approved vault reads, bound to this plugin's manifest.
              // See change: add-credential-vault (D4).
              pluginVault: (id) => createPluginVaultReader(vaultStore, id, plugin.manifest.vaultBindings ?? []),
              startPluginOAuthFlow: async (id, opts) => {
                const res = await beginFlow({
                  provider: pluginFlowProvider(id, opts.key),
                  loginFlow: opts.loginFlow as OAuthLoginFlow,
                  preAnswers: [],
                  // The login result reaches `persist` untouched; never auth.json.
                  writeCredential: async (_provider, credential) => {
                    await opts.persist(credential);
                  },
                  notifyBridges: () => {},
                });
                return res.ok ? { ok: true, flowId: res.flow.id } : res;
              },
              registerPiRequestHandler: (id, type, handler, opts) =>
                pluginRequestLane.register(id, type, handler, opts),
              // First-party scope gate shared with the `/api/plugins` `firstParty`
              // projection. See change: promote-model-roles-settings.
              providerAuth: createGatedProviderAuth(plugin.packageName, readAuthJson),
              // Same first-party gate as providerAuth: untrusted plugins get no providersFile.
              providersFile: gateProvidersFile(plugin.packageName, providersFileService),
              registerAliasProvider: (pluginId, provider) => aliasProviders.register(pluginId, provider),
              modelRuntime: {
                getModelRegistry: async () => {
                  try {
                    return await getModelRegistry();
                  } catch {
                    return null;
                  }
                },
                streamSimple: (opts) => {
                  const fn = getStreamSimpleFn();
                  if (!fn) throw new Error("streamSimple not available");
                  return fn(opts.model, { messages: opts.messages, systemPrompt: opts.system }, opts);
                },
              },
              // Identity plane (D4): bind this plugin's id + manifest priority
              // to the host resolver registry. Trust is host-owned; an
              // untrusted plugin gets a no-op registrar (registers nothing,
              // returns an inert unregister handle) rather than a throw.
              registerPrincipalResolver: (resolve, options) => {
                const id = plugin.manifest.id;
                if (!resolverRegistry.isTrusted(id)) {
                  console.warn(`[identity] plugin '${id}' is not trusted to register a principal resolver; ignoring`);
                  return () => {};
                }
                if (refuseLateIdentityRegistration(id, "principal resolver")) return () => {};
                return identityRegistrations.track(id, resolverRegistry.register({
                  pluginId: id,
                  priority: plugin.manifest.priority ?? 1000,
                  active: options?.active ?? true,
                  clockSkewSeconds: options?.clockSkewSeconds,
                  resolve,
                }));
              },
              // Identity plane (D9): bind this plugin's host access policy to the
              // host registry. Only the configured `trustedPolicyPlugin` is
              // accepted; any other plugin gets a no-op registrar.
              registerHostAccessPolicy: (authorize) => {
                const id = plugin.manifest.id;
                if (!policyRegistry.isTrusted(id)) {
                  console.warn(`[identity] plugin '${id}' is not trusted to register a host access policy; ignoring`);
                  return () => {};
                }
                if (refuseLateIdentityRegistration(id, "host access policy")) return () => {};
                return identityRegistrations.track(id, policyRegistry.register(id, authorize));
              },
              // Identity plane (D16): a TRUSTED resolver plugin publishes its
              // browser login descriptor; core stamps the owning pluginId (F6)
              // and relays it pre-auth. Untrusted plugin ⇒ no-op registrar.
              // D24 consumer seam (18.27): principal, policy, per-user data for THIS plugin.
              identity: createPluginIdentity(plugin.manifest.id, {
                isEnforced: identityEnforced,
                principalOfRequest: (req) => sessionPrincipalOf(req as object),
                resolveUpgrade: resolveUpgradePrincipal,
                policy: policyRegistry,
                pluginDataRoot: (pid) => path.join(os.homedir(), ".pi", "dashboard", "plugins", pid),
                localTrust,
              }),
              registerBrowserLoginConfig: (loginConfig) => {
                const id = plugin.manifest.id;
                if (!resolverRegistry.isTrusted(id)) {
                  console.warn(`[identity] plugin '${id}' is not trusted to publish a browser login config; ignoring`);
                  return () => {};
                }
                if (refuseLateIdentityRegistration(id, "browser login config")) return () => {};
                // D19: the host never forwards an unvetted redirect target —
                // sanitize at the trust boundary, before stamping the owner.
                const safe = sanitizeBrowserLoginConfig(loginConfig);
                if (!safe) {
                  console.warn(
                    `[identity] plugin '${id}' published an unusable browser login config (needs issuer+clientId or a same-origin loginUrl); ignoring`,
                  );
                  return () => {};
                }
                return identityRegistrations.track(id, browserLoginConfigRegistry.set({ pluginId: id, ...safe }));
              },
            },
            plugin.manifest.id,
            // Own editor-pane-tab prefixes gate `ctx.openEditorTab`. See change: add-browser-editor-pane-tab (D5).
            plugin.manifest.claims.flatMap((c) => (c.slot === "editor-pane-tab" && c.pathPrefix ? [c.pathPrefix] : [])),
            // Own file-handler edit claims + package dir gate `ctx.registerFileValidator`. See change: add-editor-pane-file-handlers (D4).
            {
              packageDir: plugin.packageDir,
              editClaimIds: plugin.manifest.claims.flatMap((c) => (c.slot === "editor-pane-file-handler" && c.mode === "edit" && c.id ? [c.id] : [])),
            },
          )),
        };
        pluginDiscovery = createPluginDiscoveryWiring({
          loadDeps: pluginLoadDeps,
          readDeclaredBundledIds: () => readServedBundledPluginIds(clientDirResolved),
          clearContentHashCache: () => runtimeClients.clearContentHashCache(),
          logAdmissions: () => logRuntimeAdmissions({ info: (m) => console.log(m) }, "refresh"),
          listActiveCwds: () => sessionManager.listActive().map((s) => s.cwd),
          broadcastPluginsChanged: (plugins) => browserGateway.broadcast({ type: "plugins_changed", plugins }),
        });
        await loadServerEntries(pluginLoadDeps);
        // Offer the manifest `eventGroups` of every plugin whose server entry
        // loaded as shipped groups, then re-read the list for the resolver. Must
        // run before `listen`: bridges connect (and events are stamped) only after
        // it. A failure here leaves core's groups in force.
        // See change: externalize-flows-and-subagents (D4).
        try {
          customEventGroupsStore.mergePluginGroups(getLoadedPluginEventGroups());
          customEventGroupResolver.reload(customEventGroupsStore.list());
        } catch (err) {
          console.error('[custom-event-groups] plugin group merge failed; using core groups:', err);
        }
      } catch (err) {
        console.error('[plugin-loader] Unexpected error during pre-listen load:', err);
      } finally {
        // Close the last activation's attribution bracket (D24 route owners).
        routeOwners.end();
      }

      // Named so the optional TLS listener shares this exact switch (one upgrade
      // path, two transports). See change: add-tailscale-cert-tls (D1).
      // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: legacy server wiring, grandfathered; decompose in a dedicated refactor, not piecemeal
      const onUpgrade = (request: import("node:http").IncomingMessage, socket: import("node:stream").Duplex, head: Buffer): void => {
        // FIRST branch (D3): a preview-shaped Host is served — or refused — by the preview dispatcher, ahead of
        // the dashboard host gate, Origin gate and ticket. It never reaches the switch below.
        if (routePreviewUpgrade(previewDispatch, request, socket, head)) return;
        // Stamp the local-credential verdict FIRST (before the Host/Origin gates):
        // everything below reads it via `hasLocalCredential(request.headers)`.
        // The proof floor is per transport: a TLS socket is stamped against the
        // TLS listener's own bind time, so a proof for the main port never
        // verifies here. See change: add-tailscale-cert-tls (D1).
        localCredential.stamp(request, {
          kind: "http",
          boundAt: (socket as import("node:tls").TLSSocket).encrypted ? tlsBoundAt : httpBoundAt,
        });
        // Ephemeral single-use ticket (D11) bound to the requested WS route
        // scope. The one cheap read BEFORE the first gate — the host-admission
        // log line names the scope.
        const scope = routeScopeForUrl(request.url);

        // Host-admission check (issue #637, D1). FIRST gate on the upgrade
        // path, ahead of the Origin gate below: under rebinding the attacker's
        // Origin equals its own Host, so only an ADMITTED Host may vouch for a
        // matching Origin. Refused before any ticket is consumed.
        // See change: add-host-allowlist-admission.
        if (
          evaluateHostGate(
            request.headers.host,
            getHostGateCtx(),
            hostGateState,
            `origin=${sanitizeHeaderForLog(request.headers.origin)} scope=${scope ?? "none"}`,
          ) === "refuse"
        ) {
          socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
          socket.destroy();
          return;
        }

        // Duplicate `pi_dash_*` cookie names: 400 + expiry lines before any Origin gate or ticket (D10).
        if (refuseDuplicateCookieUpgrade(request, socket)) return;

        // Access check for WebSocket upgrades
        const remoteAddress = request.socket.remoteAddress || "";
        // Live admission list per upgrade (empty under `pair`) — NOT the boot
        // value. See change: retire-trusted-networks-bypass (D1).
        const trusted = admissionList();
        const secWsProtocol = request.headers["sec-websocket-protocol"] as string | undefined;

        // ── Plugin-owned WS routes (change: add-browser-relay D1) ──────────
        // A NON-core scope resolved from the plugin registry is gated
        // STRICTER than core, and NONE of the credential branches below
        // (cookie, local token, trusted-CIDR, ticket) run for it: the
        // plugin's `handleUpgrade` owns its per-connection credential. Gate
        // order: host admission (above, unchanged) → origin admission — a
        // non-empty `admitOrigins` list REPLACES the dashboard policy →
        // deterministic genuinely-local (loopback peer AND loopback `Host`
        // AND none of the 8 forwarding headers), so tunnel reachability
        // cannot depend on whether the tunnel injects markers.
        if (scope !== null && !isCoreWsRouteScope(scope)) {
          const registration = wsRouteRegistry.get(scope);
          // Torn down between scope resolution and here (toggle raced the
          // upgrade): same deliberate 404 as a tombstoned prefix below.
          if (!registration) {
            socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
            socket.destroy();
            return;
          }
          const wsReqHeaders = request.headers as unknown as Record<string, unknown>;
          if (
            !isPluginWsOriginAdmitted(
              request.headers.origin,
              request.headers.host,
              registration.admitOrigins,
              corsOpts(),
            ) ||
            !isPluginScopePeerLocal(remoteAddress, request.headers.host, wsReqHeaders, localTrust, {
              pluginAuthenticatesPeer: registration.peerCredential === "plugin",
            })
          ) {
            console.error(
              redactCapability(
                `[ws-gate] rejected upgrade origin=${sanitizeHeaderForLog(request.headers.origin)} scope=${scope} peer=${sanitizeHeaderForLog(remoteAddress)}`,
              ),
            );
            socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
            socket.destroy();
            return;
          }
          // A plugin's handleUpgrade is third-party code — a bug there must
          // never escape the upgrade event listener (an uncaught throw here
          // is fatal to the process). Refuse the socket, log, keep serving.
          try {
            registration.handleUpgrade(request, socket, head, {
              pluginId: registration.pluginId,
              scope,
              trackSocket: (ws) => wsRouteRegistry.trackSocket(registration.pluginId, ws),
            });
          } catch (err) {
            console.error(
              `[ws-gate] plugin handleUpgrade threw scope=${scope} plugin=${registration.pluginId}:`,
              err,
            );
            socket.destroy();
          }
          return;
        }
        // A prefix whose plugin was toggled off stays reachable-but-dead: a
        // deliberate 404 (not the bare TCP destroy an unrouted path gets)
        // lets a client tell "plugin disabled" from "wrong port".
        if (scope === null && wsRouteRegistry.isTombstonedPath(request.url)) {
          socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
          socket.destroy();
          return;
        }

        // Cross-site upgrade gate (issue #625). Runs after the host-admission
        // check and ahead of the `bridge` early-return and the auth branches,
        // so an untrusted Origin can never consume a ticket and cannot tell a
        // routed path from an unrouted one. A browser cannot omit or forge
        // `Origin` on a handshake; every non-browser client sends none and is
        // unaffected. See change: fix-ws-origin-cswsh (D1).
        // A live-scope upgrade may be admitted by a validated capability path
        // (token read from the path segment only — never query/subprotocol).
        // Any other scope ignores it entirely. The opaque `Origin: null` is admitted
        // only WITH a valid capability. See change: retire-trusted-networks-bypass (D5),
        // improve-canvas-html-and-url-ux (D10).
        const liveCap = scope === "live" ? parseCapabilityPath(request.url) : null;
        const wsLocal = isLocallyTrusted({ ip: remoteAddress, headers: request.headers as Record<string, unknown> });
        // Tier 5: the same `live` scope, admitted by a valid `/preview/<pid>/` (full path forwarded). D8.
        const previewWsPath = scope === "live" ? parsePreviewPath(request.url) : null;
        const previewWsGrant = previewWsPath ? (previewPaths?.validate(previewWsPath.pid, { genuinelyLocal: wsLocal }) ?? null) : null;
        const liveCapPrincipal = previewWsGrant
          ? previewWsGrant.principal
          : liveCap
            ? liveCapabilities.validate(liveCap.targetId, liveCap.token, { genuinelyLocal: wsLocal })
            : null;
        if (!isWsOriginTrusted(request.headers.origin, request.headers.host, scope, corsOpts(), liveCapPrincipal !== null)) {
          console.error(
            redactCapability(
              `[ws-gate] rejected upgrade origin=${sanitizeHeaderForLog(request.headers.origin)} scope=${scope ?? "none"} peer=${sanitizeHeaderForLog(remoteAddress)}`,
            ),
          );
          socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
          socket.destroy();
          return;
        }
        // `bridge` belongs to the pi-gateway listener, not to this one. Letting
        // it through would CONSUME the single-use ticket here and then fall to
        // the routing `default:` and destroy the socket — a bridge that dialled
        // the dashboard port would silently burn its ticket and see a bare TCP
        // close (@review Audit, minor).
        if (scope === "bridge") {
          // The native TLS listener may admit a paired device's bridge (opt-in `tls.acceptBridges`); every
          // other case keeps the 400 without consuming the ticket. See change: prove-vault-bridge-tls (D2).
          routeBridgeUpgrade(
            {
              acceptBridges: tlsBridgesLive,
              gateway: piGateway,
              rejectLog: ({ status, reason }) =>
                wsUpgradeRejectLog.log({
                  status,
                  scope,
                  remoteAddress,
                  headers: request.headers as unknown as Record<string, unknown>,
                  // Presence only — read from the URL/protocol header, never consumed.
                  ticketPresent: extractTicket(request.url, secWsProtocol) !== null,
                  ...(reason ? { reason } : {}),
                }),
            },
            request,
            socket,
            head,
          );
          return;
        }
        const ticket = extractTicket(request.url, secWsProtocol);
        const consumeTicket = (t: string, s: CoreWsRouteScope) => wsTicketStore.consumeDetailed(t, s);
        const wsHeaders = request.headers as unknown as Record<string, unknown>;
        // §9.2: when the resolver is active a browser socket MUST present a
        // principal-bearing identity ticket — cookie / local-IPC token /
        // trusted-network / no-ticket browser upgrades are all refused. Other
        // scopes (terminal/live) and the inert era are unchanged.
        // 18.13: while enforced the terminal + live scopes also require a
        // principal-bearing ticket — they were the legacy loopback / local-token /
        // trusted-network / principal-less-ticket allowances that bypassed it.
        const requireIdentityTicket = (scope === "browser" || scope === "terminal" || scope === "live") && identityEnforced();
        const upgradeAuth = authorizeWsUpgrade({
          cookieHeader: request.headers.cookie,
          remoteAddress,
          secret: config.authConfig?.secret ?? null,
          trustedNetworks: trusted,
          ticket,
          scope,
          consumeTicket,
          headers: wsHeaders,
          localToken,
          localTrust,
          requireIdentityTicket,
          liveCapability: liveCapPrincipal
            ? { identity: liveCapPrincipal.identity, identityExpiresAt: liveCapPrincipal.identityExpiresAt }
            : null,
          // A revoked / disabled passkey user's cookie opens no socket (D4).
          isSessionLive: (p) => effectiveSessionTier(p, passkeyService, sessionProviderRejected) !== null,
          // A ticket minted before its device was revoked opens nothing (D7).
          isDeviceActive: (id) => pairedDeviceRegistry.activeIds().has(id),
        });
        // Cookie-session sockets carry the session's LIVE tier (passkey users
        // re-read the directory). Terminals need operate, live previews
        // control; browser messages are gated per type in the gateway.
        // See change: add-passkey-user-auth.
        const sessionPayload = upgradeAuth.ok ? upgradeAuth.session : undefined;
        const sessionTierOf = sessionPayload ? () => effectiveSessionTier(sessionPayload, passkeyService, sessionProviderRejected) : undefined;
        const roadTier = scope === "terminal" ? TERMINAL_TIER : scope === "live" ? LIVE_PREVIEW_TIER : undefined;
        if (sessionTierOf && roadTier) {
          const t = sessionTierOf();
          if (t === null || rank(t) < rank(roadTier)) {
            socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
            socket.destroy();
            return;
          }
        }
        if (!upgradeAuth.ok) {
          // 401 when an auth secret is configured (cookie realm), else 403 for
          // the no-auth allowances — preserving the prior status semantics.
          const status = config.authConfig?.secret ? "401 Unauthorized" : "403 Forbidden";
          wsUpgradeRejectLog.log({
            status: config.authConfig?.secret ? 401 : 403,
            scope: scope ?? "none",
            remoteAddress,
            headers: wsHeaders,
            ticketPresent: ticket !== null,
            // A bare-loopback dial refused only for want of proof: say so (fixed token, no caller input).
            ...(needsLocalProof({ ip: remoteAddress ?? "", headers: wsHeaders }, localTrust) ? { reason: "local_proof_required" } : {}),
          });
          socket.write(`HTTP/1.1 ${status}\r\n\r\n`);
          socket.destroy();
          return;
        }

        // Route on the already-computed `scope` (the single source of truth
        // for "which gateway"), NOT on `request.url` — the raw URL carries the
        // `?ticket=` query a paired device appends (F6), so an exact-match on
        // "/ws" would destroy the authorized upgrade. `routeScopeForUrl` strips
        // the query, so scope stays query-string-safe by construction and
        // auth-scope + routing-scope cannot drift.
        // Review B2: a ticket proves WHO; the optional host policy still decides
        // whether that principal may reach the terminal / live roads. Bounded +
        // fail-closed (`authorizeRoadUpgrade`); unchanged when inert or no policy.
        const gateRoadUpgrade = (action: HostAction, resource: HostResource, proceed: () => void) => {
          if (!identityEnforced() || !policyRegistry.hasPolicy()) {
            proceed();
            return;
          }
          authorizeRoadUpgrade({
            enforced: true,
            policy: policyRegistry,
            principal: upgradeAuth.principal ?? null,
            action,
            resource,
          })
            .then((ok) => {
              if (ok) {
                proceed();
              } else {
                socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
                socket.destroy();
              }
            })
            .catch(() => socket.destroy());
        };

        switch (scope) {
          case "browser": {
            // 18.37a: decide the non-session policy grants BEFORE the upgrade
            // completes (the policy is async; the gateway's connect handler is
            // not). Only when enforced AND a policy exists — otherwise the
            // upgrade proceeds synchronously, byte-for-byte as before.
            const finishBrowserUpgrade = (grants?: BootstrapGrants) =>
            browserGateway.wss.handleUpgrade(request, socket, head, (ws) => {
              // §9.3: attach the immutable principal + its expiry resolved at
              // upgrade so every session road can owner-gate. Absent in the
              // inert era (no identity ticket required). Frozen so downstream
              // handlers cannot rebind the socket's identity.
              if (upgradeAuth.principal) {
                const bound = ws as {
                  principal?: Principal;
                  principalExpiresAt?: number;
                };
                // D23: the break-glass operator is matched by REFERENCE, so keep it
                // (it is already frozen); every other principal is bound as a copy.
                bound.principal = isLocalOperator(upgradeAuth.principal)
                  ? upgradeAuth.principal
                  : Object.freeze({ ...upgradeAuth.principal });
                bound.principalExpiresAt = upgradeAuth.principalExpiresAt;
              }
              // Locality is decided ONCE here, from the upgrade request; handlers read the bit.
              // See change: harden-server-capability-bounds (D1b).
              const socketLocal = stampSocketLocality(ws, request, localTrust);
              // D9: does this socket classify to tier 5? (counted only after the tab's `live_preview_accept`)
              stampPreviewViewer(ws, request, { genuinelyLocal: socketLocal, resolved: getResolvedPreviewOrigins() });
              if (grants) (ws as { bootstrapGrants?: BootstrapGrants }).bootstrapGrants = grants;
              if (sessionTierOf) (ws as TieredSocket).sessionTier = sessionTierOf;
              // Tag with the minting device so `closeDeviceSockets` can find it on revoke (D7).
              if (upgradeAuth.deviceId) (ws as { deviceId?: string }).deviceId = upgradeAuth.deviceId;
              browserGateway.wss.emit("connection", ws, request);
            });
            if (identityEnforced() && policyRegistry.hasPolicy()) {
              decideBootstrapGrants(upgradeAuth.principal, policyRegistry, terminalManager.list())
                .then(finishBrowserUpgrade, () => finishBrowserUpgrade(DENY_ALL_GRANTS))
                .catch((err) => {
                  console.error("[ws-gate] browser upgrade failed after the policy decision:", err);
                  socket.destroy();
                });
            } else {
              finishBrowserUpgrade();
            }
            break;
          }
          case "terminal": {
            // 18.13: owner equality on the PTY attach (shell I/O is the most
            // sensitive surface). Inert ⇒ no gate; break-glass operator ⇒ all.
            // Review B2: the host policy also decides `terminal.read` BEFORE the
            // upgrade; B1: the attached socket closes at the ticket's expiry.
            const termId = terminalGateway.parseTerminalId(request.url ?? "")?.split("?")[0];
            gateRoadUpgrade(HostActions.terminalRead, hostResource.terminal(termId), () =>
              terminalGateway.handleUpgrade(
                request,
                socket,
                head,
                identityEnforced()
                  ? (id) =>
                      canAccessSession({
                        active: true,
                        principal: upgradeAuth.principal ?? null,
                        owner: terminalManager.get(id)?.principalOwner,
                      })
                  : undefined,
                upgradeAuth.principalExpiresAt,
                sessionTierOf,
              ),
            );
            break;
          }
          case "live": {
            // Review B2 (policy `live.read` before the upgrade) + B1 (a proxied
            // dev-server socket must not outlive the ticket's principal).
            gateRoadUpgrade(HostActions.liveRead, { kind: "live", route: redactCapability((request.url ?? "").split("?")[0]) }, () => {
              // Chunked past the 32-bit timer cap (`scheduleAtExpiry`), released on close.
              const cancelExpiry = scheduleAtExpiry(upgradeAuth.principalExpiresAt, () => socket.destroy());
              socket.once("close", cancelExpiry);
              if (previewWsGrant && previewWsPath) previewWs.track(previewWsPath.pid, socket);
              handleLiveServerUpgrade(liveServerManager, request, socket, head, {
                isDeviceBearer: (token, req) => pairedDeviceRegistry.verify(token, bearerChannelOf(req)) !== null,
                isKnownBearer: (token) => pairedDeviceRegistry.isKnownBearer(token),
                capabilityPrefix: liveCapPrincipal && liveCap ? liveCap.prefix : undefined,
                ...(previewWsGrant ? { previewTargetId: previewWsGrant.targetId } : {}),
              });
            });
            break;
          }
          default:
            socket.destroy();
        }
      };
      fastify.server.on("upgrade", onUpgrade);
      tlsUpgrade = onUpgrade;

      // Identity-plane arming (D1/D8/D9/D21). Runs AFTER plugins have loaded
      // (outside the loader try, so a loader throw cannot skip it) and BEFORE
      // listen(). Releases every identity registration of a plugin that failed
      // to load, then decides + latches enforcement. A conflicting or partial
      // config never aborts boot: it stays inert and says why.
      {
        releaseFailedIdentityRegistrations(identityRegistrations, (pid) => getPluginStatusStore().getStatus(pid)?.loaded === true);
        // Same for capability prefixes: a plugin that registered one and then failed (or was loader-disabled)
        // must not keep admitting. See change: add-plugin-capability-routes (D2).
        capabilityRegistry.releaseUnloaded((pid) => getPluginStatusStore().getStatus(pid)?.loaded === true);
        const idCfg = loadConfig();
        const input = {
          resolverActive: resolverRegistry.hasActiveResolver(),
          loginProviderRegistered: browserLoginConfigRegistry.get() !== null,
          legacyConnectorsActive,
          trustedPolicyPlugin: idCfg.identity.trustedPolicyPlugin,
          registeredPolicyCount: policyRegistry.size,
        };
        identityArmed = isIdentityEnforced(input);
        identityRegistrations.freeze();
        const disarmed = identityDisarmedWarning(input);
        if (disarmed) console.warn(disarmed);
        // D23: name the recovery path while enforced, so an IdP outage is never a mystery lockout.
        if (identityArmed) {
          console.log("[identity] identity is ENFORCED. Locked out (IdP unreachable)? On this host run: pi-dashboard login --local");
        }
      }

      // The proof floor is taken after readiness, immediately before the bind.
      await previewDispatch?.ready();
      await listenWithProofFloor(fastify, (at) => (httpBoundAt = at), { port: config.port, host: config.host });
      const bound = fastify.server.address();
      if (bound && typeof bound === "object") httpListenPort = bound.port;
      writePid(process.pid);
      console.log(`Dashboard server running at http://${config.host}:${config.port}`);
      // Optional TLS listener: only after Fastify is ready and the main listen resolved.
      // Failure-isolated — a TLS problem never affects the main listener.
      // See change: add-tailscale-cert-tls (D1, D7).
      void tlsListener.markReady().catch((err: unknown) => {
        console.warn(`[tls] listener start failed: ${err instanceof Error ? err.message : String(err)}`);
      });

      // Managed services: adoption + scheduler only once the server really
      // started (a created-but-never-started server touches nothing). Boot is
      // adoption only and a no-op without services.json; never blocks startup.
      // See change: add-service-registry-core.
      // The scheduler starts whether or not adoption succeeded: lease sweeps,
      // leased re-probes and idle-stop must run regardless.
      serviceManager
        .boot()
        .catch((err: unknown) => console.warn(`[services] boot adoption failed: ${(err as Error).message}`))
        .finally(() => serviceManager.startScheduler());

      // Bind-vs-trust reachability. A loopback or specific-NIC bind silently
      // voids a trusted network outside its range: the TCP connection is
      // refused before any handler runs, so no block event is ever recorded and
      // the Settings banner stays blank. Operators who never open Settings get
      // this line instead. Failure-isolated — never blocks startup.
      // See change: warn-unreachable-trusted-networks.
      try {
        initBindReachability({ resolvedBindHost: config.host, hostFlag: config.hostFlag });
        const warning = formatBindReachabilityWarning(computeBindReachability(loadConfig));
        if (warning) console.warn(warning);
      } catch { /* advisory only */ }
      console.log(`Pi gateway listening on port ${config.piPort}`);

      // ── Optional second port for model proxy (/v1/*) ──────────────
      // INVARIANT (change: add-universal-network-guard): this instance runs ONLY
      // `proxyAuthGate` — no universal guard, no `isAuthenticated` decoration,
      // no network check. It is safe SOLELY because it binds hardcoded
      // `127.0.0.1` below (safe-by-design, asserted by
      // `__tests__/model-proxy-second-port.test.ts`). If that host is ever made
      // configurable beyond loopback, the universal guard MUST be installed on
      // this instance too (with the `isAuthenticated` decorator), or the /v1
      // surface is exposed with no network policy at all.
      {
        const proxyCfg = loadConfig().modelProxy;
        if (proxyCfg.enabled && proxyCfg.secondPort) {
          try {
            const F = (await import("fastify")).default;
            const sf = F({ logger: false });
            const proxyAuthGate = createModelProxyAuthGate({
              getConfig: () => loadConfig().modelProxy,
              persistKeyUsage: (apiKeys) => {
                writeConfigPartial({ modelProxy: { apiKeys } });
              },
            });
            sf.addHook("onRequest", proxyAuthGate);
            registerModelProxyRoutes(sf, {
              getConfig: () => loadConfig().modelProxy,
              getRegistry: async () => {
                try { return await getModelRegistry(); } catch { return null; }
              },
              streamSimple: (opts) => {
                const fn = getStreamSimpleFn();
                if (!fn) throw new Error("streamSimple not available");
                return callPiAiStreamSimple(fn, opts);
              },
            });
            await sf.listen({ port: proxyCfg.secondPort, host: "127.0.0.1" });
            secondFastify = sf;
            console.log(`Model proxy second port listening at http://127.0.0.1:${proxyCfg.secondPort}`);
          } catch (err) {
            console.warn(`Model proxy second port bind failed (continuing without):`, err);
          }
        }
      }

      // Opt-out for isolated / CI runs: PI_DASHBOARD_NO_MDNS=1 keeps the
      // server network-silent (no multicast advertise, no peer browser) so a
      // test instance never leaks onto the LAN or pollutes a live dashboard's
      // peer list. NOTE: test-infra, not part of auto-hide-headless-worker-sessions.
      const rawNoMdns = (process.env.PI_DASHBOARD_NO_MDNS ?? "").trim().toLowerCase();
      const mdnsDisabled = rawNoMdns === "1" || rawNoMdns === "true" || rawNoMdns === "yes";

      // Advertise via mDNS
      try {
        if (mdnsDisabled) {
          console.log("mDNS: advertising disabled (PI_DASHBOARD_NO_MDNS)");
        } else {
          // The verdict names skips honestly: a loopback-bound server must not
          // log "advertising" when nothing was published. (CodeRabbit review,
          // fix-bridge-mdns-migration-hijack.)
          // advertiseDashboard logs the verdict itself (loopback skip, no
          // advertisable address, or the derived instance name + addresses).
          advertiseDashboard(config.port, config.piPort, {
            bindHost: config.host,
            addresses: await resolveAdvertisedAddresses(config.host),
            fingerprint: serverIdentity.fingerprint,
            version: pkgVersion,
            name: () => loadConfig().dashboardName || "",
            resolveAddresses: () => resolveAdvertisedAddresses(config.host),
          });
        }
      } catch (err) {
        console.warn(`mDNS advertisement failed (will continue without):`, err);
      }

      // Start continuous mDNS browser for peer discovery
      try {
        if (mdnsDisabled) {
          // skip peer discovery entirely
        } else {
        mdnsBrowser = createBrowser({ ownFingerprint: () => serverIdentity.fingerprint });
        wirePeerServers({
          browser: mdnsBrowser,
          peers: peerServers,
          self: () => ({
            host: selfHostname,
            port: config.port,
            piPort: config.piPort,
            version: pkgVersion,
            fingerprint: serverIdentity.fingerprint,
            name: loadConfig().dashboardName || selfHostname.replace(/\.local$/i, ""),
          }),
          broadcast: (servers) => browserGateway.broadcast({ type: "servers_updated", servers }),
          moves: knownServerMoves,
        });
        }
      } catch (err) {
        console.warn(`mDNS browser failed (peer discovery disabled):`, err);
      }

      // Always sweep leftover zrok processes on startup, even when tunnel is
      // disabled (--no-tunnel). Orphans from a previous run hold reservations
      // on the zrok edge and keep old URLs "alive but broken" until their
      // agents are killed. Scavenge runs unconditionally when the binary is
      // present; the tunnel-creation branch below is gated separately.
      const hasZrok = detectZrokBinary();
      if (hasZrok) {
        // Boot must not hang or die on a failed sweep: a leftover zrok process
        // is a degraded state, not a fatal one. Log and keep booting.
        // See change: cleanup-async-semantics-server-extension (design D1).
        cleanupStaleZrok().catch((err: unknown) => {
          console.warn("[zrok] stale-process cleanup failed (continuing boot):", err);
        });
        scavengeOrphanZrokProcesses(config.port);
      }

      if (config.tunnel) {
        if (hasZrok) {
          // v2: resolve the reserved NAME (stored or minted-when-persistent),
          // cache it so watchdog recycles reuse the SAME name (stable URL).
          const reservedName = ensureReservedName({
            reservedName: config.tunnelReservedName,
            persistent: config.tunnelPersistent,
          });
          config.tunnelReservedName = reservedName;
          const tunnelUrl = await createTunnel(config.port, reservedName);
          if (tunnelUrl) {
            console.log(`🌐 Tunnel: ${tunnelUrl}`);
            // Start the watchdog so a stale zrok edge connection is detected
            // and recycled automatically (preserves reserved name / URL).
            const wd = config.tunnelWatchdog;
            if (wd?.enabled !== false) {
              startTunnelWatchdog(
                {
                  getUrl: getTunnelUrl,
                  recycle: async () => {
                    await deleteTunnel(config.port);
                    return await createTunnel(config.port, config.tunnelReservedName);
                  },
                },
                wd,
              );
            }
          }
        }
      }

      // Discover sessions and start OpenSpec polling (async, non-blocking)
      // Deliberately not awaited — boot proceeds to listening while discovery
      // runs. The rejection needs an owner all the same, or a discovery failure
      // is invisible except as an anonymous crash-safety-net line.
      // See change: cleanup-async-semantics-server-extension (design D1).
      discoverAndBroadcastSessions({ sessionManager, browserGateway, directoryService, sessionArchive })
        .then(() => { archiveSweeper.start(); })
        .catch(
          (err: unknown) => {
            console.warn("[boot] session discovery failed:", err);
            // Start the sweeper anyway — discovery failure must not disable
            // automatic archiving. See change: archive-sessions-lazy-load.
            archiveSweeper.start();
          },
        );

      // Upgrade lower-tier context windows once the model registry settles, and build
      // the registry in the background so that happens without a UI open. A failed
      // build is logged and never fatal. See change: authoritative-context-window (D4).
      stopContextWindowSettlePass = startContextWindowSettlePass({
        sessionManager,
        broadcastSessionUpdated: (id, updates) => browserGateway.broadcastSessionUpdated(id, updates),
      });

      // Auto-register plugin bridge entries
      const discoveredPlugins = discoverPlugins();
      // A fixture bridge left in settings.json by an earlier opt-in run must
      // not survive into a gated run (reconciliation below would keep it).
      // See change: expose-plugin-credential-and-oauth-seams (D8).
      for (const p of discoveredPlugins) {
        if (p.bridgeEntryPath && !fixtureEntryAllowed(p.manifest)) {
          try { deregisterPluginBridge(p.manifest.id); } catch (err) {
            console.warn(`[plugin-bridge] could not deregister fixture bridge "${p.manifest.id}":`, err);
          }
        }
      }
      const pluginsWithBridges = discoveredPlugins
        .filter(p => p.bridgeEntryPath)
        // Fixture bridges (demo-plugin) only under PI_DASHBOARD_FIXTURE_PLUGINS=1,
        // or they would land in every pi session's tool list.
        // See change: expose-plugin-credential-and-oauth-seams (D8).
        .filter(p => fixtureEntryAllowed(p.manifest))
        // A pi-package bridge is not auto-registered until the operator grants server trust
        // (D12, R9). See change: decouple-plugins-from-core (task 5.2).
        .filter(p => pluginServerAllowed(p, isServerTrusted))
        // A disabled plugin's bridge is deregistered (both registries) and an
        // enabled one registered — same predicate as the server-entry loader.
        // The toggle route answers `restartRequired`, so this boot pass is
        // where a toggle lands. See change: add-plugin-bridge-contributions (D13).
        .map(p => ({
          pluginId: p.manifest.id,
          bridgePath: p.bridgeEntryPath!,
          // A plugin on an unsupported OS (manifest `platforms`) keeps no bridge registered.
          // See change: add-platform-scoped-plugin-requirements.
          enabled: !isUnsupportedPlatform(p.manifest) && resolvePluginEnabled(
            getPluginConfigFromFile(loadConfig(), p.manifest.id) as Record<string, unknown>,
            p.manifest.defaultEnabled,
          ),
        }));
      if (pluginsWithBridges.length) {
        try {
          syncPluginBridges(pluginsWithBridges);
        } catch (err) {
          console.warn("[plugin-bridge] Registration failed (non-fatal):", err);
        }
      }

      // One-shot reconciliation: heal pre-existing installs where the bridge
      // was registered only in `dashboardPluginBridges` (pi ignores that key).
      // See change: fix-pi-flows-end-to-end (Group 1, task 1.5).
      try {
        const summary = reconcilePluginBridgePackages();
        for (const entry of summary) {
          if (entry.action === "added") {
            console.info(
              `[plugin-bridge] Reconciled packages[] for plugin "${entry.pluginId}": ${entry.bridgePath}`,
            );
          }
        }
      } catch (err) {
        console.warn("[plugin-bridge] Reconciliation failed (non-fatal):", err);
      }

      // Log-only health scan of settings.json packages[] (never mutates, never
      // throws). Not awaited: cold listConfiguredPackages can take seconds on
      // Windows and boot must not wait on a diagnostic. See change: add-package-health-cleanup.
      logPackageHealthAtBoot({ listInstalled: () => packageManagerWrapper.listInstalled("global") }).catch((err) =>
        console.warn("[package-health] boot scan failed (non-fatal):", err),
      );

      idleTimer.start();
      // Arm the ephemeral boot-parent watch (D5) — a no-op unless --ephemeral
      // was passed. Its interval IS the stated exit-latency bound.
      ephemeralParentWatch.start();
      // Start the embed-lifecycle reaper sweep (dormant unless the feature is
      // enabled). See change: add-embed-session-lifecycle.
      embedLifecycle.start();

      // Cold-start recovery offer. Gated by `reopenSessionsAfterShutdown`:
      //   off  → handled at classify time (candidates normalized to `ended`,
      //          so `liveRecoveryCandidates` is empty here — this block is skipped)
      //   ask  → broadcast one recovery offer to all connected clients
      //   auto → resume every candidate via the existing resume flow
      // Concurrent acceptances are deduped by `pendingResumeIntents`
      // (last-write-wins) so a session spawns at most once.
      //
      // Liveness gate (change: fix-recovery-offer-bridge-liveness-gate): the
      // Class 1 keeper-alive candidates were already removed from
      // `liveRecoveryCandidates` above; the remaining set is offered/resumed.
      // A late bridge reattach within `RECOVERY_REATTACH_GRACE_MS` retracts a
      // candidate (Class 2, via the onChange check); after the window the map
      // is finalized so a legitimate offer for a genuine loss is never revoked.
      // See change: reopen-sessions-after-shutdown.
      if (liveRecoveryCandidates.size > 0) {
        const mode = recoveryMode;
        if (mode === "ask") {
          // Deadline until which Class-2 liveness is unresolved. Retained on the
          // wire for a client that connects mid-window (it renders the
          // non-actionable "verifying" state). See change: fix-recovery-offer-bridge-liveness-gate.
          recoveryGraceUntil = Date.now() + RECOVERY_REATTACH_GRACE_MS;
          // DEFER the broadcast until liveness is finalized. Broadcasting now
          // and merely disabling the button still renders a card for every
          // candidate that is about to be retracted — the flash-then-vanish
          // offer users actually complain about. Wait out the window, then
          // broadcast ONCE with the survivors. See change: fix-recovery-exit-intent (D6).
          recoveryGraceTimer = setTimeout(() => {
            const survivors = [...liveRecoveryCandidates.values()];
            // Stop retracting: a reattach after this must NOT revoke a
            // legitimate offer for a genuine loss.
            liveRecoveryCandidates.clear();
            console.info(`[recovery] grace window closed; offering ${survivors.length} candidate(s)`);
            if (survivors.length === 0) return;
            pendingRecoveryOffer = buildRecoveryOffer(survivors);
            recoveryOfferBroadcast = true;
            // Reaches any already-connected clients; onConnect replays to the rest.
            browserGateway.broadcastToAll(pendingRecoveryOffer);
            // Consume each offered candidate's on-disk liveness sentinel so the
            // offer is shown ONCE per dirty boot: a later cold start (no NEW
            // unclean shutdown) will NOT re-classify these sessions, regardless
            // of whether the user reopens, dismisses (×), or just hides the
            // session card. Without this, `restore()`'s in-memory-only
            // normalization leaves `live:true` on disk, so every cold boot
            // re-offers a session the user already dealt with (the phantom).
            // The in-memory `pendingRecoveryOffer` still drives within-boot
            // reconnect replay; Reopen re-stamps `{live:true,liveEpoch}` on the
            // resumed session's next activity (event-wiring). Mirrors the
            // marker clear in `recovery_dismiss`.
            // See change: fix-recovery-offer-dismiss-and-phantom-reopen.
            for (const cand of survivors) {
              if (cand.sessionFile) metaPersistence.setLiveness(cand.sessionFile, { live: false });
            }
          }, RECOVERY_REATTACH_GRACE_MS);
          recoveryGraceTimer.unref?.();
        } else if (mode === "auto") {
          // Defer the resume by the grace window so a session whose bridge
          // reattaches (Class 2) is retracted before we spawn — a second
          // `continue` for an already-alive sessionId double-registers it and
          // breaks message routing. Keeper-alive candidates (Class 1) were
          // already excluded above.
          recoveryGraceTimer = setTimeout(() => {
            // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: legacy server wiring, grandfathered; decompose in a dedicated refactor, not piecemeal
            void (async () => {
              const resumeConfig = loadConfig();
              const survivors = [...liveRecoveryCandidates.values()];
              liveRecoveryCandidates.clear();
              for (const cand of survivors) {
                if (!cand.sessionFile) continue;
                // Tag the resume intent so the ended→alive reattach branch keeps
                // the slot; dedupes concurrent acceptances. Mirrors the core of
                // handleResumeSession (no ws at cold start).
                pendingResumeIntents.record(cand.id, "keep");
                const result = await spawnPiSession(cand.cwd, {
                  sessionFile: cand.sessionFile,
                  mode: "continue",
                  strategy: resumeConfig.spawnStrategy,
                });
                // Cold-start recovery resume: no ws, reclaim still required.
                armSpawnWatchdog(cand.cwd, resumeConfig.spawnStrategy, result);
                if (result.process && result.pid) {
                  browserGateway.headlessPidRegistry.register(
                    result.pid,
                    cand.cwd,
                    result.process,
                    result.spawnToken,
                    keeperOptsFromSpawnResult(result),
                  );
                }
                if (result.dashboardSpawned && result.success) {
                  pendingDashboardSpawns.set(cand.cwd, (pendingDashboardSpawns.get(cand.cwd) ?? 0) + 1);
                }
              }
            })();
          }, RECOVERY_REATTACH_GRACE_MS);
          recoveryGraceTimer.unref?.();
        }
        // mode === "off": no-op.
      }
    },

    // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: legacy server wiring, grandfathered; decompose in a dedicated refactor, not piecemeal
    async stop(opts: { exitIntent?: ExitIntent } = {}) {
      serverStopping = true;
      stopContextWindowSettlePass?.();
      stopServerLogRotation?.();
      stopKeeperLogSweeps?.();
      // Committal: refuse new credential work (an OAuth refresh spends a
      // single-use token) while teardown runs; waited for below.
      // See change: settle-server-credential-writes-on-exit.
      exitBarrier.closeGate();
      // A clean stop must also disarm the ephemeral watch so a
      // create/stop cycle in one process leaves no ticking timer.
      ephemeralParentWatch.stop();
      pushService?.shutdown();
      // Uninstall the module-level access-grant hooks so a create/stop cycle in
      // one process never leaves a stale coordinator answering for a dead server.
      // See change: add-access-grant-dialog.
      installGrantCoordinator(null);
      setNetworkDenialObserver(null);
      setLocalProofRefusalObserver(null);
      // Stop the event-loop-delay monitor so the libuv timer doesn't linger
      // after teardown. See change: instrument-session-hydration-timing.
      try { eventLoopDelayHistogram.disable(); } catch { /* ignore */ }
      // Stop the dedicated ELD safety-net sampler + its histogram.
      // See change: attribute-openspec-poll-eventloop-stalls.
      try { eventLoopSampler.stop(); } catch { /* ignore */ }
      // Stop the embed-lifecycle reaper sweep.
      // See change: add-embed-session-lifecycle.
      try { embedLifecycle.stop(); } catch { /* ignore */ }
      // Stop mDNS before closing
      try {
        if (mdnsBrowser) { mdnsBrowser.stop(); mdnsBrowser = null; }
        stopAdvertising();
      } catch { /* ignore mDNS cleanup errors */ }
      removePid();
      idleTimer.cancel();
      // Disarm the host-gate rate-limiter window flush (created with the gate
      // wiring above; unref'd, so this is leak-hygiene not liveness).
      clearInterval(hostGateFlushTimer);
      directoryService.stopPolling();
      // ACP host A: end in-process sessions through the gateway (unregister →
      // ended + persisted with `driver:"acp"`), killing their agents, BEFORE the
      // headless sweep. See change: add-acp-session-driver (D1).
      await stopAllLocalAcpSessions();
      await new Promise<void>((resolve) => setImmediate(resolve));
      // SIGTERMs every dashboard-spawned pi: after this the sessions below are
      // GONE and can never reattach.
      // Awaited: restored entries are verified first (bounded 5 s). The stop's
      // intent decides whether an unverifiable restored pid may be signalled.
      // See change: guard-restored-headless-identity (D7).
      await browserGateway.shutdownHeadlessProcesses({ exitIntent: opts.exitIntent ?? "idle" });
      // Record `exitIntent` (default "idle") instead of erasing the evidence.
      // `stop()` reaches here from the idle timer — the server chose to stop,
      // the user closed nothing — so the sessions it just killed stay
      // recoverable. Clearing their `live` markers here (the old behaviour) is
      // what destroyed the recovery signal for a reboot preceded by an idle
      // auto-stop. Per-session user intent still lives in
      // `closedReason:"manual"`; marker consumption on dismiss / retract /
      // offer-broadcast is unchanged.
      // See change: fix-recovery-exit-intent (D3).
      // fix-autostart-discovery-precedence (D5, tasks 5.4–5.6): the ephemeral
      // watch passes `exitIntent:"ephemeral"` so a parent-death exit is
      // recorded as deliberate and suppresses crash recovery.
      recordExitIntent(opts.exitIntent ?? "idle");
      metaPersistence.flushAll();
      metaPersistence.dispose();
      // Cancel the recovery grace timer (ask: finalize-clear; auto: deferred
      // resume) so a create/stop cycle leaves no stale timer / late spawn.
      // See change: fix-recovery-offer-bridge-liveness-gate.
      if (recoveryGraceTimer) clearTimeout(recoveryGraceTimer);
      // Dispatch plugin onShutdown subs (ServerPluginContext.onShutdown) at
      // the exact point the goal supervisor disposes — BEFORE piGateway.stop()
      // tears bridges down, so plugin supervisors / backoff timers are disposed
      // before bridge-teardown deaths can reach them. try/catch per sub: a
      // throwing sub never blocks the others or the shutdown.
      // See change: relocate-goal-product-to-plugin (D1-#8).
      for (const sub of pluginShutdownSubs) {
        try { sub(); } catch (err) { console.error("[plugin-onShutdown]", err); }
      }
      pendingForkRegistry.dispose();
      pairingManager.dispose();
      pipelineTrust.dispose();
      stopDeviceExpirySweep();
      vaultDelivery.dispose();
      sudoCredential.dispose();
      cliSignIn.dispose();
      // Every pending ack holds a timer; a create/stop cycle must not leak them.
      // See change: fix-spawn-correlation-ttl-coupling (D7).
      pendingPromptAcks.dispose();
      preferencesStore.flush();
      preferencesStore.dispose();
      // Terminate fit workers so a restart never leaves orphaned threads.
      // See change: fit-attachments-for-display (task 5.1).
      await fitWorkerPool.dispose();
      // Same for the custom-event-group matcher worker.
      // See change: add-custom-event-group-filters.
      await customEventGroupMatcher.dispose();

      stopTunnelWatchdog();
      await deleteTunnel(config.port);
      // Release the HOME's rendezvous before the gateway stops answering, so
      // no bridge resolves a record whose endpoint is already dead.
      try {
        await homeRendezvous?.stop();
      } catch {
        /* ignore */
      }
      homeRendezvous = null;
      piGateway.stop();
      // Await the socket teardown stop() hands off, so stop() never resolves
      // while it can still touch HOME (and log after a test tore HOME down).
      await piGateway.stopped();
      // Clears pending on-end archive timers + latches the sweeper; after the
      // gateway so sessions it ends cannot re-arm one.
      // See change: archive-service-sessions-on-end.
      archiveSweeper.stop();
      serviceManager.dispose();
      for (const client of browserGateway.wss.clients) {
        client.terminate();
      }
      browserGateway.wss.close();
      terminalGateway.close();
      // Kill all active terminal PTY processes
      for (const t of terminalManager.list()) {
        try { terminalManager.kill(t.id); } catch {}
      }
      // Wait (bounded, never throws) for in-flight credential writes before the
      // flows and listeners go away. Adds no delay when nothing is pending.
      await exitBarrier.settle();
      // Abort every in-flight provider OAuth flow (releases callback ports,
      // stops device-code polls).
      try { const { abortAllFlows } = await import("./auth/provider-auth-adapter.js"); abortAllFlows(); } catch {}
      // Close second port before main server
      if (secondFastify) {
        try { await secondFastify.close(); } catch { /* ignore */ }
        secondFastify = null;
      }
      // The TLS listener (and its open connections) closes with the server.
      try { await tlsListener.stop(); } catch { /* ignore */ }
      try { await previewDispatch?.close(); } catch { /* ignore */ }
          try { liveCapabilities.close(); } catch { /* ignore */ }
          try { await previewPool?.close(); } catch { /* ignore */ }
      await fastify.close();
    },
  };

  idleTimer.setStopFn(server.stop.bind(server));
  return server;
}
