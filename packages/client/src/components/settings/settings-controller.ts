// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).

import { type RegisteredSource, resolveSaveLabel, type SettingsDraftRegistry, useSlotIntents } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import type { ServerToBrowserMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { mergeModelOptions } from "@blackbelt-technology/pi-dashboard-shared/model-catalogue.js";
import type { GroupByMode, GroupByPrefs } from "@blackbelt-technology/pi-dashboard-shared/session-group-by.js";
import type { ModelInfo } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useRoute, useSearch } from "wouter";
import { useAddonIssues } from "../../hooks/useAddonIssues.js";
import { useAsyncAction } from "../../hooks/useAsyncAction.js";
import { useModelCatalogue } from "../../hooks/useModelCatalogue.js";
import { usePersistedBoolean } from "../../hooks/usePersistedBoolean.js";
import { usePiCompatibility } from "../../hooks/usePiCompatibility.js";
import { usePiResources } from "../../hooks/usePiResources.js";
import { usePluginList, usePluginToggle } from "../../hooks/usePluginToggle.js";
import { useResourceActivation } from "../../hooks/useResourceActivation.js";
import { useServices } from "../../hooks/useServices.js";
import { getApiBase } from "../../lib/api/api-context.js";
import { type BindReachability, collectTrustedEntries, pendingEffectiveHost, unreachableTrustedEntries } from "../../lib/gateway/gateway-config-ops.js";
import { t as i18nT, useI18n } from "../../lib/i18n/i18n.js";
import { displayTrustMode, parseTrustPosture, resolveClientTrustMode, type TrustPosture } from "../../lib/network-trust/trust-posture.js";
import { resolvedMirrorDefaults, useRolesSnapshot } from "../../lib/roles/useRolesSnapshot.js";
import { needsAttention } from "../../lib/services/services-model.js";
import { RESERVED_SETTINGS_LABELS, resolveSettingsPlacements } from "../../lib/settings-promotions.js";
import { useShowPluginInternals } from "../../lib/state/plugin-internals-pref.js";
import { useShowTestFixtures } from "../../lib/state/test-fixtures-pref.js";
import { randomUuid } from "../../lib/util/random-uuid.js";
import { useOverlayDismissGuard } from "../overlay/overlay-dismiss-guard.js";
import { computeAddonSettingsPages } from "./pages/addon-pages.js";
import { DEFAULT_SETTINGS_PAGE, lastSettingsPageScroll, readLastSettingsPage, resolveSettingsRoute, SERVICES_RUNTIMES_TAB, SETTINGS_ALIAS_SCROLL, settingsPath, writeLastSettingsPage } from "./pages/registry.js";
import { type Config, computeConfigPartial, configChangeCountOnPage, dirtyConfigPages, type OpenEnrolmentEntry, parseEditorLimitMb, revertConfigPage } from "./settings-config.js";

export interface SettingsPanelProps {
  /**
   * Per-session `models_list` union pushed by live bridges. Merged with the session-independent
   * `GET /api/models` catalogue this panel fetches itself; session rows win on collision.
   * See change: settings-default-model-without-session.
   */
  availableModels?: ModelInfo[];
  /** Currently-selected session's cwd: backs the canvas-types project scope and folder-access prompts. */
  selectedCwd?: string;
  /** WS bus subscribe (from App) used to correlate the confirm:"ws" restart. */
  onMessage?: (handler: (msg: ServerToBrowserMessage) => void) => () => void;
  /** The live socket (`null` while disconnected): a reconnect refetches the Services list. */
  ws?: WebSocket | null;
  /** Depth-aware back action (App's `goBack`); falls back to `navigate("/")`. See change: fix-settings-back-to-launching-route. */
  onBack?: () => void;
  /** Server-owned grouping prefs + default setter (session-list-group-by). */
  groupByPrefs?: GroupByPrefs;
  onSetDefaultGroupBy?: (mode: GroupByMode) => void;
}

/**
 * Pending-nav sentinel meaning "resolve via the depth-aware back action"
 * (not a literal route). Routes never start with "@@".
 * See change: fix-settings-back-to-launching-route.
 */
const BACK_SENTINEL = "@@back";
/** Allowlist for the external `?scroll=` value (card-sections-global-pointer D4). */
const SCROLL_TARGET_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** What the Save bar shows once a save was attempted (the dirty state itself is derived). */
export type SaveOutcome =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved" }
  | { kind: "restart" }
  | { kind: "error"; reason: string };

/** How long the "Saved" confirmation stays before the bar hides. */
export const SAVED_VISIBLE_MS = 2000;

/**
 * The settings controller: ONE draft store for the whole shell (config draft + registered draft
 * sources + validity), route resolution, plugin/add-on page data and the save state machine.
 * The shell (`SettingsPanel`) and every page read it through `useSettingsPage()`.
 * See change: redesign-settings-ux-and-onboarding (tasks 8.2, 8.7).
 */
export function useSettingsController({ availableModels, onMessage, ws, onBack, selectedCwd, groupByPrefs, onSetDefaultGroupBy }: SettingsPanelProps) {
  const { language, setLanguage, t } = useI18n();
  const [, navigate] = useLocation();
  /** Settings pages scroll pane — the popover clipping boundary for this surface. */
  const settingsPaneRef = useRef<HTMLDivElement>(null);
  const [config, setConfig] = useState<Config | null>(null);
  const [original, setOriginal] = useState<Config | null>(null);
  /**
   * Bind-vs-trust reachability, held OUTSIDE the editable config draft: it is
   * computed server-side, must never enter `configPartial`, and is pushed over
   * the WS independently of a config reload. Seeded from `GET /api/config`.
   * See change: warn-unreachable-trusted-networks.
   */
  const [reachability, setReachability] = useState<BindReachability | null>(null);
  const [loading, setLoading] = useState(true);
  // Per-browser view aid (localStorage, instant, never a config write). See change: retro-ux-plugin-settings-wave-2.
  const [showPluginInternals, setShowPluginInternals] = useShowPluginInternals();
  const [saving, setSaving] = useState(false);
  // Result of mirroring the Default model into pi's settings.json on the last
  // config save, and a counter that makes the pi settings section re-read its
  // mirrored keys afterwards. See change: edit-pi-agent-settings.
  const [piMirror, setPiMirror] = useState<{ ok: boolean; error?: string; skipped?: string } | null>(null);
  const [piSettingsRefreshKey, setPiSettingsRefreshKey] = useState(0);
  const [spawnTimeoutInvalid, setSpawnTimeoutInvalid] = useState(false);
  // Typed text of the editor large-file limit, kept so an invalid entry stays
  // visible (and flagged) instead of snapping back. null = show the config value.
  const [editorLimitText, setEditorLimitText] = useState<string | null>(null);
  const editorLimitInvalid = editorLimitText !== null && parseEditorLimitMb(editorLimitText) === null;
  // Heap-field validity, reported up by `HeapMbField`. A refused value never
  // reaches the draft, so without these Save would persist the last VALID value
  // while the field displays an error on a different one.
  // See change: bound-session-heap-and-gc-telemetry (CodeRabbit review).
  const [sessionHeapInvalid, setSessionHeapInvalid] = useState(false);
  const [serverHeapInvalid, setServerHeapInvalid] = useState(false);
  // archive-sessions-lazy-load field validation: days ≥ 0 (0 disables),
  // sweep interval ≥ 1 min. Invalid → field error + Save disabled.
  const [archiveDaysInvalid, setArchiveDaysInvalid] = useState(false);
  const [archiveSweepInvalid, setArchiveSweepInvalid] = useState(false);
  // Every field-level validation flag. Guards BOTH Save paths (the Save Bar button and the
  // unsaved-changes dialog's Save), so an invalid typed value never persists the last valid one.
  // A named reason per invalid field: the Save bar disables Save and says which field blocks it.
  // Editors and pages report validity through these flags (and `setFieldInvalid` below).
  const [extraInvalid, setExtraInvalid] = useState<Record<string, string>>({});
  const setFieldInvalid = useCallback((id: string, reason: string | null) => {
    setExtraInvalid((prev) => {
      if (reason === null) {
        if (!(id in prev)) return prev;
        const { [id]: _drop, ...rest } = prev;
        return rest;
      }
      return prev[id] === reason ? prev : { ...prev, [id]: reason };
    });
  }, []);
  const invalidReasons = [
    editorLimitInvalid && "Large-file limit",
    spawnTimeoutInvalid && "+Session register timeout",
    archiveDaysInvalid && "Archive after (days)",
    archiveSweepInvalid && "Archive sweep interval",
    sessionHeapInvalid && "Session heap ceiling",
    serverHeapInvalid && "Server heap ceiling",
    ...Object.values(extraInvalid),
  ].filter((r): r is string => typeof r === "string");
  const fieldsInvalid = invalidReasons.length > 0;
  const [message, setMessage] = useState<{ type: "success" | "error" | "warn"; text: string } | null>(null);
  // Save bar outcome of the last save (dirty / clean are derived from the draft).
  const [saveOutcome, setSaveOutcome] = useState<SaveOutcome>({ kind: "idle" });
  useEffect(() => {
    if (saveOutcome.kind !== "saved") return;
    const timer = setTimeout(() => setSaveOutcome({ kind: "idle" }), SAVED_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [saveOutcome]);
  // Security ▸ open-enrolment posture, server-derived (live auth state). Fetched on mount and after
  // a successful save; a refused fetch (caller below `operate`) or a failure keeps the prior
  // state and renders no error. See change: close-security-map-high-findings (D3).
  const [openEnrolment, setOpenEnrolment] = useState<OpenEnrolmentEntry[]>([]);
  const refreshOpenEnrolment = useCallback(async () => {
    try {
      const res = await fetch(`${getApiBase()}/api/auth/diagnostics`);
      if (!res?.ok) return;
      const body = await res.json();
      const list = body?.data?.openEnrolment;
      if (Array.isArray(list)) {
        setOpenEnrolment(
          list.filter(
            (e: unknown): e is OpenEnrolmentEntry =>
              typeof e === "object" && e !== null && typeof (e as OpenEnrolmentEntry).provider === "string" &&
              ((e as OpenEnrolmentEntry).mode === "refused" || (e as OpenEnrolmentEntry).mode === "open"),
          ),
        );
      }
    } catch {
      // keep the prior state
    }
  }, []);
  useEffect(() => {
    void refreshOpenEnrolment();
  }, [refreshOpenEnrolment]);
  // Restart is a slow op: the HTTP ack returns immediately but the effect lands
  // when the server re-broadcasts `server_restarting` with our requestId. Hold
  // pending until that correlated event (confirm:"ws"), with a timeout fallback.
  // See change: add-async-action-feedback.
  const restartReqIdRef = useRef<string>("");
  const restart = useAsyncAction(
    async () => {
      const requestId = randomUuid();
      restartReqIdRef.current = requestId;
      // The server returns {ok:true} then exits ~200ms later; a rejected fetch
      // (socket closed mid-response on exit) is also a success signal, so swallow
      // it. Only an explicit ok:false from a completed response is an error.
      let res: Response;
      try {
        res = await fetch(`${getApiBase()}/api/restart`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ requestId }),
        });
      } catch {
        return; // socket closed on exit → restart underway
      }
      const data = await res.json().catch(() => ({ ok: true }));
      if (data && data.ok === false) throw new Error(data.error || i18nT("settings.restartFailed", undefined, "Restart failed"));
    },
    {
      confirm: "ws",
      onMessage,
      confirmEvent: (msg) =>
        msg.type === "server_restarting" && msg.requestId === restartReqIdRef.current,
      onSuccess: () => {
        setMessage({ type: "success", text: "Server restarting…" });
        setTimeout(() => navigate("/"), 1500);
      },
      // Route the hook's outcome toasts into the existing settings banner.
      showToast: (text, variant) =>
        setMessage({ type: variant === "info" ? "warn" : variant === "success" ? "success" : "error", text }),
    },
  );
  const restarting = restart.pending;
  // Dual-URL routing: canonical `/settings/:page?/:sub?`, legacy `/settings?tab=<id>`. A single
  // mounted panel resolves the active page from the URL so the shared unsaved draft survives page
  // changes. `:sub` is read only for `plugins` (plugin id), `services` (service id or the
  // `runtimes` tab) and `library` (tab); every other page ignores it.
  // See change: redesign-settings-ux-and-onboarding (task 8.4).
  const [, routeParams] = useRoute("/settings/:page?/:sub?");
  const routePage = routeParams?.page;
  const routeSub = routeParams?.sub;
  const resolvedRoute = resolveSettingsRoute(routePage, routeSub);
  const activeTab: string = resolvedRoute?.page ?? DEFAULT_SETTINGS_PAGE;
  const activePluginId = resolvedRoute?.page === "plugins" ? resolvedRoute.sub : null;
  const activeServiceId =
    resolvedRoute?.page === "services" && resolvedRoute.sub && resolvedRoute.sub !== SERVICES_RUNTIMES_TAB ? resolvedRoute.sub : null;
  const servicesTab: "services" | "runtimes" =
    resolvedRoute?.page === "services" && resolvedRoute.sub === SERVICES_RUNTIMES_TAB ? "runtimes" : "services";
  const libraryTab = resolvedRoute?.page === "library" ? (resolvedRoute.sub ?? "skills") : "skills";
  /** Canonical path of the open page (the target of every in-place rewrite). */
  const activePath = settingsPath(resolvedRoute ?? { page: DEFAULT_SETTINGS_PAGE, sub: null });
  // Live list for the nav attention indicator and the Services pages (list refetch on
  // `services_changed` / reconnect only — never the probing detail GET).
  const services = useServices({ onMessage, ws });
  const servicesNeedingAttention = (services.list?.services ?? []).filter(needsAttention).length;
  // Add-ons rail badge: the same count the Issues tab shows. See change: addons-hub-folder-view.
  const addonIssueCount = useAddonIssues().count;

  // Plugin rows back the nav children, the plugin page, and the Save Bar's
  // `Plugins › <name>` labels. See change: plugin-settings-pages (task 4.2).
  const pluginList = usePluginList();
  const pluginToggle = usePluginToggle(pluginList);
  const pluginRows = pluginList.rows;
  const activePluginRow = activePluginId
    ? pluginRows.find((r) => r.id === activePluginId) ?? null
    : null;
  // "Contributes settings" must cover BOTH contribution forms, or an
  // intent-only plugin (no refs claim in its manifest — e.g. a JSON-Schema
  // descriptor broadcast) would be gated out of the nav AND bounced to the
  // not-found notice, so its intent would never reach the slot that renders it.
  // `PluginRow.claims` is built from the manifest alone
  // (`plugin-activation-routes.ts`), so intents are invisible to it.
  // See change: plugin-settings-pages (design D7).
  const settingsIntents = useSlotIntents("settings-section", null);
  const contributesSettings = useCallback(
    (r: (typeof pluginRows)[number]) =>
      r.claims.some((c) => c.slot === "settings-section") || settingsIntents.has(r.id),
    [settingsIntents],
  );
  // A page exists only for a plugin that actually contributes settings; an
  // unknown id or a settings-less plugin falls back to the activation index
  // plus a notice (design D2).
  const activePluginHasSettings = !!activePluginRow && contributesSettings(activePluginRow);
  // An unknown add-on id, or one without settings, opens Add-ons with a "not found" notice.
  const addOnsNoticeId = activePluginId && !activePluginHasSettings ? activePluginId : null;
  // Where each plugin's settings show (addons | rail | embed), from the plugins' declared
  // placement. Keyed on the MANIFEST claims on the row, so a disabled promoted plugin stays
  // listed. `promotions` = the honoured rail placements (compact chrome, Models entries).
  // See changes: promote-model-roles-settings (D2/D6), settings-plugin-page-placement-seam (D2).
  const placements = useMemo(() => resolveSettingsPlacements(pluginRows, RESERVED_SETTINGS_LABELS), [pluginRows]);
  const promotions = placements.rail;
  // Add-on settings rail group (A-Z) and the promoted Models entries: enabled AND contributing
  // settings. Keys on `enabled`, NOT `loaded`: a plugin that failed to load is exactly when the
  // user needs to reach its page. Test fixtures stay hidden unless "Show test fixtures" is on;
  // embedded plugins are sections of their host page, never an add-on entry.
  // See change: redesign-settings-ux-and-onboarding (task 8.3; plugin-settings-consistency).
  const [showTestFixtures] = useShowTestFixtures();
  const { addonPages: pluginNavChildren, promotedModelPages } = useMemo(
    () => computeAddonSettingsPages(pluginRows, { contributes: contributesSettings, placements, showFixtures: showTestFixtures }),
    [pluginRows, contributesSettings, placements, showTestFixtures],
  );

  // The Add-on settings group is collapsed by default. An add-on page being active forces it
  // open (derived at render, never written); only an explicit toggle persists.
  // See change: addons-hub-declutter (D7).
  const [pluginsExpandedPref, setPluginsExpandedPref] = usePersistedBoolean("dashboard:settings-plugins-expanded");
  const pluginsForcedOpen = !!activePluginId && pluginNavChildren.some(({ row }) => row.id === activePluginId);
  const pluginsExpanded = pluginsForcedOpen || pluginsExpandedPref === true;

  // Global-scope resource card pages (Library, Add-ons extensions). One fetch backs the grids.
  // See change: resources-card-tabs.
  const piResources = usePiResources(null, { globalOnly: true });
  const resourceActivation = useResourceActivation();

  useEffect(() => {
    // 1) a known page id: an alias (or an id carrying a consumed sub-segment) is rewritten to its
    //    canonical path with `replace`; a canonical id is left exactly as typed.
    // The old Session card sections pointer (`/settings/general?scroll=card-sections-settings`) lands on Session cards
    // (redesign-settings-ux-and-onboarding, test-plan AE54).
    if (routePage === "general" && new URLSearchParams(window.location.search).get("scroll") === "card-sections-settings") {
      navigate(`/settings/session-cards${window.location.search}`, { replace: true });
      return;
    }
    // An embedded plugin's own page opens its host page (`/settings/plugins/roles` → Default model
    // & roles). Generic: decided by the plugin's placement, never by its name.
    // See change: settings-plugin-page-placement-seam (design D3).
    const embeddedHost = resolvedRoute?.page === "plugins" && resolvedRoute.sub ? placements.embedOf(resolvedRoute.sub)?.page : undefined;
    if (embeddedHost) {
      navigate(`/settings/${embeddedHost}${window.location.search}`, { replace: true });
      return;
    }
    if (resolvedRoute) {
      // An alias keeps the query, so an old deep link's one-shot `?scroll=` is still consumed.
      // A retired page that landed on a section of its new page (`devices` → Remote access › Devices) asks for it
      // through the one-shot `?scroll=` (never a hash).
      const aliasScroll = routePage && Object.hasOwn(SETTINGS_ALIAS_SCROLL, routePage) ? SETTINGS_ALIAS_SCROLL[routePage] : undefined;
      const search = aliasScroll && !new URLSearchParams(window.location.search).has("scroll") ? `?scroll=${aliasScroll}` : window.location.search;
      if (resolvedRoute.page !== routePage) navigate(`${settingsPath(resolvedRoute)}${search}`, { replace: true });
      return;
    }
    // 2) an unknown id, or none: a legacy `?tab=<id>`, else the last page used (first open: Providers).
    const legacy = new URLSearchParams(window.location.search).get("tab");
    const legacyRoute = resolveSettingsRoute(legacy);
    const fallbackScroll = legacyRoute ? (legacy && Object.hasOwn(SETTINGS_ALIAS_SCROLL, legacy) ? SETTINGS_ALIAS_SCROLL[legacy] : undefined) : lastSettingsPageScroll();
    navigate(`${legacyRoute ? settingsPath(legacyRoute) : `/settings/${readLastSettingsPage()}`}${fallbackScroll ? `?scroll=${fallbackScroll}` : ""}`, { replace: true });
  }, [routePage, resolvedRoute?.page, resolvedRoute?.sub, navigate, placements]);
  // Remember the page for the next open (this browser only).
  useEffect(() => {
    if (resolvedRoute && resolvedRoute.page === routePage) writeLastSettingsPage(resolvedRoute);
  }, [resolvedRoute?.page, resolvedRoute?.sub, routePage]);

  // Windows-only live git/sh source readout from /api/health. null on
  // macOS/Linux (section hidden). See change: embed-git-bash-on-windows.
  const [gitSourceReadout, setGitSourceReadout] = useState<{
    setting: string; source: string; gitPath: string | null;
    gitVersion: string | null; shellPath: string | null;
    bashSetting?: string; shellIsWslLauncher?: boolean;
  } | null>(null);
  // Session-independent model catalogue (GET /api/models). The panel owns the
  // refetch triggers (credential writes) and the unavailable callout; the state
  // itself lives in `useModelCatalogue` (shared with the sessionless composers).
  // `loading` is the COLD state only (see the hook). See changes:
  // settings-default-model-without-session, redesign-directory-home-split.
  const {
    models: catalogueModels,
    unavailable: catalogueUnavailable,
    loading: catalogueLoading,
    refetch: refetchCatalogue,
  } = useModelCatalogue();
  /** Default Model options: catalogue ∪ every session list, session row wins. */
  const defaultModelOptions = useMemo(
    () => mergeModelOptions(catalogueModels, availableModels ?? []),
    [catalogueModels, availableModels],
  );
  // Live role map + active preset for an `@role` Default model (follow hint,
  // role-derived level, resolved drift baseline). See change: default-model-follows-role (D3).
  const rolesSnapshot = useRolesSnapshot();
  const piDashboardDefaults = useMemo(
    () => resolvedMirrorDefaults(original ?? undefined, rolesSnapshot.liveRows),
    [original, rolesSnapshot.liveRows],
  );
  // LIVE gateway endpoint. The Pi Gateway Port field below is the CONFIGURED
  // value, and since the gateway became socket-by-default that number names a
  // port nothing is bound to — the field advertised a listener that did not
  // exist. `/api/health.piGatewayPort` carries what is actually bound: a number
  // for TCP, the socket PATH for a unix listener, null for neither.
  // See change: add-pi-gateway-transport-identity (task 2.9).
  const [gatewayEndpoint, setGatewayEndpoint] = useState<number | string | null | undefined>(undefined);

  // The ceiling the RUNNING server process was started with. `serverHeap` is
  // cold-start-only, so a saved value can legitimately differ from this one;
  // rides the same health read rather than adding a second poller.
  // See change: bound-session-heap-and-gc-telemetry (D13, task 13.6).
  const [effectiveServerHeapMb, setEffectiveServerHeapMb] = useState<number | null | undefined>(undefined);

  // Network-trust posture from the same health read (null when undisclosed to this caller).
  // See change: retire-trusted-networks-bypass.
  const [trustPosture, setTrustPosture] = useState<TrustPosture | null>(null);

  const refreshGitSourceReadout = useCallback(() => {
    return fetch(`${getApiBase()}/api/health`)
      .then((res) => (res.ok ? res.json() : null))
      .then((h) => {
        setTrustPosture(parseTrustPosture(h));
        setGitSourceReadout(h?.gitSource ?? null);
        setGatewayEndpoint(h ? (h.piGatewayPort ?? null) : null);
        setEffectiveServerHeapMb(h ? (h.server?.effectiveMaxOldSpaceMb ?? null) : undefined);
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    void refreshGitSourceReadout();
  }, [refreshGitSourceReadout]);

  // `GET /api/config` loads in the background: the shell renders first (skeleton rows), a failure
  // shows an error notice with Retry while the rail stays usable. See change: redesign-settings-ux-and-onboarding (8.6).
  const [loadError, setLoadError] = useState(false);
  // The refusal was "this browser has no local proof": Settings shows the lockout screen, never a dead-end notice.
  const [lockout, setLockout] = useState(false);
  const [loadNonce, setLoadNonce] = useState(0);
  const reloadConfig = useCallback(() => {
    setLoadError(false);
    setLockout(false);
    setLoading(true);
    setLoadNonce((n) => n + 1);
  }, []);
  useEffect(() => {
    let live = true;
    fetch(`${getApiBase()}/api/config`)
      .then((res) => res.json())
      .then((configData) => {
        if (!live) return;
        if (configData.success) {
          setConfig(configData.data);
          setOriginal(JSON.parse(JSON.stringify(configData.data)));
          setReachability(configData.data.reachability ?? null);
        } else {
          if (configData.reason === "local_proof_required") setLockout(true);
          setLoadError(true);
        }
      })
      .catch(() => { if (live) setLoadError(true); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [loadNonce]);

  // ── Unified-Save draft registry ──────────────────────────────────────────────
  // Built-in + plugin settings sources register here so a single Save commits
  // every dirty store. See change: unify-settings-save-contract.
  const [draftSources, setDraftSources] = useState<Map<string, RegisteredSource>>(new Map());
  const draftRegistry = useMemo<SettingsDraftRegistry>(() => ({
    upsert: (id, source) => setDraftSources((prev) => {
      const existing = prev.get(id);
      if (existing && existing.page === source.page && existing.isDirty === source.isDirty
        && existing.commit === source.commit && existing.reset === source.reset && existing.saveLabel === source.saveLabel) return prev;
      const next = new Map(prev);
      next.set(id, source);
      return next;
    }),
    remove: (id) => setDraftSources((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Map(prev);
      next.delete(id);
      return next;
    }),
  }), []);

  // Live diff for the config + providers sources (the rest register via context).
  const configPartial = useMemo(
    () => (config && original ? computeConfigPartial(config, original) : {}),
    [config, original],
  );
  const configDirty = Object.keys(configPartial).length > 0;
  const dirtyDraftCount = useMemo(
    () => Array.from(draftSources.values()).filter((s) => s.isDirty).length,
    [draftSources],
  );
  const unsavedCount = (configDirty ? 1 : 0) + dirtyDraftCount;
  const isDirty = unsavedCount > 0;
  // Save bar action label: a lone dirty plugin source's `saveLabel` (never while the config draft is dirty too).
  // See change: redesign-kb-folder-page-and-stale-resolver.
  const saveLabel = configDirty ? undefined : resolveSaveLabel(draftSources.values());
  // Pages with unsaved edits → nav-rail dirty dots.
  const dirtyPages = useMemo(() => {
    const pages = config && original ? dirtyConfigPages(configPartial, config, original) : new Set<string>();
    for (const s of draftSources.values()) {
      if (!s.isDirty) continue;
      // An embedded plugin's draft is filed under `plugins/<id>`; its dot belongs to the host page.
      // See change: settings-plugin-page-placement-seam (design D3).
      const embedded = s.page.startsWith("plugins/") ? placements.embedOf(s.page.slice("plugins/".length)) : undefined;
      pages.add(embedded ? embedded.page : s.page);
    }
    return pages;
  }, [configPartial, draftSources, config, original, placements]);

  // ── Bind-vs-trust reachability ───────────────────────────────────────
  // The predicate's input is the RESOLVED bind host, never `config.bindHost`:
  // a container seeds no `bindHost` key, so the saved value reads `127.0.0.1`
  // while the server actually binds `0.0.0.0` from `PI_DASHBOARD_HOST` — the
  // advisory would then fire in every container that has a trusted network.
  // An UNSAVED listen-interface edit outranks even the server's pending value,
  // because that draft is what the next restart applies.
  // See change: warn-unreachable-trusted-networks.
  useEffect(() => {
    if (!onMessage) return;
    return onMessage((msg) => {
      if (msg.type === "reachability_updated") setReachability(msg.reachability);
    });
  }, [onMessage]);

  const pendingBindHost = useMemo(
    () =>
      pendingEffectiveHost({
        draftBindHost:
          config && original && config.bindHost !== original.bindHost ? config.bindHost : null,
        pendingBindHost: reachability?.pendingBindHost,
        resolvedBindHost: reachability?.resolvedBindHost,
      }),
    [config, original, reachability],
  );

  // Recomputed CLIENT-SIDE from the draft, so adding an entry or flipping the
  // listen interface converges the advisory without a save or a reload.
  const unreachableEntries = useMemo(
    () => (config ? unreachableTrustedEntries(pendingBindHost, collectTrustedEntries(config)) : []),
    [config, pendingBindHost],
  );

  // `--host` / `PI_DASHBOARD_HOST` outrank `config.bindHost`, so under either
  // the inline remediation (which writes config.bindHost) cannot take effect.
  const bindHostShadowedBy =
    reachability?.bindHostSource === "flag" || reachability?.bindHostSource === "env"
      ? reachability.bindHostSource
      : null;

  // A saved-but-unapplied bind host. Surfaced through the header's EXISTING
  // Restart affordance rather than a new notice component.
  const restartPendingForBindHost =
    !!reachability && reachability.resolvedBindHost !== reachability.pendingBindHost;

  // Security ▸ Network access: the radio edits the DRAFT; the saved mode and the
  // saved LAN-requests switch are read from the loaded baseline, never the draft.
  const networkTrust = useMemo(() => {
    if (!config) return null;
    const draft = resolveClientTrustMode(config);
    return {
      draftMode: displayTrustMode(config, trustPosture),
      savedMode: displayTrustMode(original, trustPosture),
      unrecognised: draft.unrecognised,
      posture: trustPosture,
      lanSaved: original?.pairing?.acceptLanRequests === true,
      lanDraft: config.pairing?.acceptLanRequests === true,
    };
  }, [config, original, trustPosture]);

  // Plugin draft state lives in the plugin component and dies on unmount, so
  // leaving a dirty plugin page must guard. Scoped to THIS page's sources —
  // keying off the panel-level `isDirty` would block a user with unsaved Server
  // edits from opening any other page (design D5a).
  const activePluginPageDirty = useMemo(() => {
    if (!activePluginId) return false;
    return dirtyPages.has(`plugins/${activePluginId}`);
  }, [activePluginId, dirtyPages]);

  const handleDiscard = useCallback(() => {
    if (original) setConfig(JSON.parse(JSON.stringify(original)));
    for (const s of draftSources.values()) s.reset();
    setEditorLimitText(null);
    setMessage(null);
    setSaveOutcome({ kind: "idle" });
  }, [original, draftSources]);

  // Page-scoped helpers for the search guard: how many changes sit on one page, and drop only those.
  const pageChangeCount = useCallback((page: string) => {
    const sources = Array.from(draftSources.values()).filter((s) => s.isDirty && s.page === page).length;
    return Math.max(1, sources + (config && original ? configChangeCountOnPage(config, original, page) : 0));
  }, [draftSources, config, original]);
  const discardPage = useCallback((page: string) => {
    if (original) setConfig((c) => (c ? revertConfigPage(c, original, page) : c));
    for (const s of draftSources.values()) if (s.page === page) s.reset();
    if (page === "chat") setEditorLimitText(null);
  }, [original, draftSources]);

  const handleSave = useCallback(async (): Promise<boolean> => {
    if (!config || !original) return false;
    if (fieldsInvalid) return false;
    if (!isDirty) {
      // Nothing left to write (a failed source converged on its own, e.g. its confirming snapshot arrived
      // late): Retry settles the error bar instead of leaving it stuck. See change: settings-fixes-r2 (D4).
      if (saveOutcome.kind === "error") setSaveOutcome({ kind: "saved" });
      return true;
    }
    setSaving(true);
    setMessage(null);
    setSaveOutcome({ kind: "saving" });

    // One commit task per dirty source. Each is independent — Save does NOT
    // claim cross-store atomicity; failed sources stay dirty for Retry.
    type Task = {
      label: string;
      run: () => Promise<{ restartRequired?: boolean }>;
    };
    const tasks: Task[] = [];

    if (configDirty) {
      tasks.push({
        label: t("settings.sourceConfig", undefined, "Settings"),
        run: async () => {
          const res = await fetch(`${getApiBase()}/api/config`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(configPartial),
          });
          const data = await res.json();
          if (!data.success) throw new Error(data.error || "config");
          setOriginal(JSON.parse(JSON.stringify(config)));
          if (configPartial.windowsGitSource !== undefined || configPartial.windowsBashSource !== undefined || configPartial.network !== undefined) void refreshGitSourceReadout();
          setPiMirror(data.piMirror ?? null);
          return { restartRequired: !!data.restartRequired };
        },
      });
    }

    for (const [id, src] of draftSources) {
      if (!src.isDirty) continue;
      tasks.push({ label: id, run: async () => { await src.commit(); return {}; } });
    }

    const results = await Promise.allSettled(tasks.map((tk) => tk.run()));
    // The config save may have mirrored the Default model into pi's file.
    // (The config task is queued first, so it is `results[0]` when present.)
    if (configDirty && results[0]?.status === "fulfilled") {
      setPiSettingsRefreshKey((k) => k + 1);
      void refreshOpenEnrolment();
    }
    const failed: string[] = [];
    let restartRequired = false;
    results.forEach((r, i) => {
      if (r.status === "fulfilled") {
        restartRequired ||= !!r.value.restartRequired;
      }
      else {
        const reason = r.reason instanceof Error ? r.reason.message : "";
        failed.push(reason ? `${tasks[i].label}: ${reason}` : tasks[i].label);
      }
    });

    // Failed sources stay dirty (count + dots kept) so Retry resubmits only them.
    if (failed.length > 0) setSaveOutcome({ kind: "error", reason: failed.join(", ") });
    else setSaveOutcome({ kind: restartRequired ? "restart" : "saved" });
    setSaving(false);
    return failed.length === 0;
  }, [config, original, isDirty, configDirty, configPartial, draftSources, refreshGitSourceReadout, refreshOpenEnrolment, fieldsInvalid, saveOutcome.kind, t]);

  // ── Unsaved-changes navigation guards ─────────────────────────────────────
  const [pendingNav, setPendingNav] = useState<string | null>(null);
  // Resolver for a pending "disable this plugin while its page is dirty" prompt.
  const [disableGuard, setDisableGuard] = useState<((ok: boolean) => void) | null>(null);
  const isDirtyRef = useRef(isDirty);
  isDirtyRef.current = isDirty;

  // Rail navigation between settings pages. Guards ONLY when leaving a plugin
  // page with unsaved edits of its own — built-in draft state lives in this
  // panel's `useState` and survives the switch. See design D5a.
  const pluginPageDirtyRef = useRef(activePluginPageDirty);
  pluginPageDirtyRef.current = activePluginPageDirty;
  // Transient scroll intent for navigate-then-scroll (e.g. the General runtime
  // row's `Change…` → the picker on Developer). Carried through the
  // deferred-navigation round trip in its own ref — deliberately NOT a
  // `pendingNav` type change, leaving the BACK_SENTINEL string comparisons
  // untouched — and consumed once the destination page has rendered. Never
  // encoded in the route. See change: surface-pi-runtime-on-general (D4).
  const pendingScrollTargetRef = useRef<string | null>(null);
  const requestRailNavigate = useCallback((to: string, scrollTarget?: string) => {
    pendingScrollTargetRef.current = scrollTarget ?? null;
    if (pluginPageDirtyRef.current) setPendingNav(to);
    else navigate(to);
  }, [navigate]);
  // Navigation that LEAVES Settings from inside a page (a "Differs in N folders" folder link): built-in
  // drafts live in the panel and die with it, so any unsaved change asks first (Save / Discard / Cancel).
  // See change: settings-fixes-r2 (design D1).
  const requestGuardedNavigate = useCallback((to: string) => {
    if (isDirtyRef.current) setPendingNav(to);
    else navigate(to);
  }, [navigate]);
  // Consume the scroll intent after the destination renders. `activeTab` is
  // the dependency: the effect fires on the commit that paints the target
  // page, whose section root (e.g. data-testid="pi-runtime-section") is
  // rendered synchronously with it.
  useEffect(() => {
    const target = pendingScrollTargetRef.current;
    if (!target) return;
    pendingScrollTargetRef.current = null;
    document.querySelector(`[data-testid="${target}"]`)?.scrollIntoView({ block: "start" });
  }, [activeTab]);
  // External one-shot `?scroll=<data-testid>` (canonical `/settings/:page?/:sub?`
  // URLs only), for navigation from OUTSIDE the panel; the in-panel helper
  // above stays route-free. Read via the reactive `useSearch()` so a param that
  // arrives while Settings is already open is consumed too. Waits for the
  // loaded panel (a rejected `/api/config` leaves param + URL untouched). The
  // value is untrusted URL input: only `^[A-Za-z0-9_-]{1,64}$` reaches the
  // selector (selector-safe by construction). The param is then replaced away
  // whether or not the target exists, keeping any `:sub`. The consumed-ref
  // blocks a StrictMode double scroll and resets once `scroll` is gone, so a
  // repeat trip scrolls again. See change: card-sections-global-pointer (D4).
  const search = useSearch();
  const externalScroll = new URLSearchParams(search).get("scroll");
  const externalScrollConsumedRef = useRef(false);
  useEffect(() => {
    if (externalScroll === null) {
      externalScrollConsumedRef.current = false;
      return;
    }
    // Wait until the route is canonical: the alias / invalid-page / legacy
    // `?tab=` rewrite above owns that replace, and this render's fallback
    // `activeTab` would otherwise clobber its destination.
    if (!resolvedRoute || resolvedRoute.page !== routePage) return;
    if (loading || !config || externalScrollConsumedRef.current) return;
    externalScrollConsumedRef.current = true;
    if (SCROLL_TARGET_RE.test(externalScroll)) {
      document.querySelector(`[data-testid="${externalScroll}"]`)?.scrollIntoView({ block: "start" });
    }
    // Other query params (e.g. Session cards `?view=focus`) ride through the replace.
    const rest = new URLSearchParams(search);
    rest.delete("scroll");
    const qs = rest.toString();
    navigate(qs ? `${activePath}?${qs}` : activePath, { replace: true });
  }, [loading, config, activePath, externalScroll, search, resolvedRoute, routePage, navigate]);
  // The runtime row + advisory share one navigate-then-scroll affordance.
  const navigateToRuntimePicker = useCallback(() => {
    requestRailNavigate("/settings/pi", "pi-runtime-card");
  }, [requestRailNavigate]);
  // One `/api/health` poller per panel (the hook is instance-scoped): its
  // `compatibility` feeds the advisory, its `piRuntime` the status row.
  // Invoked EXACTLY here — the row and the advisory poll nothing themselves.
  // See change: surface-pi-runtime-on-general (D2 wiring rule).
  const { compatibility, piRuntime } = usePiCompatibility();

  // Disabling the plugin whose page is open must resolve unsaved edits BEFORE
  // the rail drops the nav child, or a dirty source ends up filed under a page
  // with no entry (design Open Question 3). Resolves `false` when the user
  // cancels, leaving the toggle untouched.
  const pluginDisableGuard = useCallback(async () => {
    if (!pluginPageDirtyRef.current) return true;
    return await new Promise<boolean>((resolve) => {
      setDisableGuard(() => resolve);
    });
  }, []);

  // Back arrow: resolve through the depth-aware `onBack` (launching route) when
  // provided, else fall back to the card list. Routed through the same dirty
  // guard via the BACK_SENTINEL pending value so unsaved edits still prompt.
  // See change: fix-settings-back-to-launching-route.
  const performBack = useCallback(() => {
    if (onBack) onBack();
    else navigate("/");
  }, [onBack, navigate]);
  const requestBack = useCallback(() => {
    if (isDirtyRef.current) setPendingNav(BACK_SENTINEL);
    else performBack();
  }, [performBack]);

  // Overlay dismissal (backdrop / Escape / ✕) — gestures the full page never
  // had. Route them through the SAME prompt as the back arrow rather than
  // letting the container navigate out from under unsaved edits (R1). Opt-in,
  // so this arms only while dirty.
  // See change: add-route-backed-overlay-dialogs (task 6.2).
  useOverlayDismissGuard(isDirty, requestBack);

  // Hard exits (tab close / reload / Electron window close): native prompt,
  // registered only while dirty.
  useEffect(() => {
    if (!isDirty) return;
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  // Browser back/forward: while dirty, re-push state and prompt instead of
  // losing edits. See change: unify-settings-save-contract.
  useEffect(() => {
    if (!isDirty) return;
    window.history.pushState(null, "", window.location.href);
    const onPop = () => {
      if (isDirtyRef.current) {
        window.history.pushState(null, "", window.location.href);
        // Discarding must return to the LAUNCHING route, not the card list.
        // The old hardcoded "/" evicted the user to the cards — exactly the
        // defect this change exists to fix (D1b).
        // See change: add-route-backed-overlay-dialogs (task 6.3).
        setPendingNav(BACK_SENTINEL);
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [isDirty]);

  const confirmDiscardLeave = useCallback(() => {
    const to = pendingNav;
    handleDiscard();
    setPendingNav(null);
    if (to === BACK_SENTINEL) performBack();
    else if (to) navigate(to);
  }, [pendingNav, handleDiscard, navigate, performBack]);

  const confirmSaveLeave = useCallback(async () => {
    const to = pendingNav;
    const ok = await handleSave();
    setPendingNav(null);
    if (!ok) {
      // Save failed: the navigation never happens, so the carried scroll
      // intent must not survive for a later page switch to inherit.
      pendingScrollTargetRef.current = null;
      return;
    }
    if (to === BACK_SENTINEL) performBack();
    else if (to) navigate(to);
  }, [pendingNav, handleSave, navigate, performBack]);

  const update = (fn: (c: Config) => void) => {
    setConfig((prev) => {
      if (!prev) return prev;
      const next = JSON.parse(JSON.stringify(prev));
      fn(next);
      return next;
    });
  };

  return {
    availableModels,
    onBack,
    selectedCwd,
    groupByPrefs,
    onSetDefaultGroupBy,
    language,
    setLanguage,
    t,
    navigate,
    settingsPaneRef,
    config,
    original,
    loading,
    showPluginInternals,
    setShowPluginInternals,
    saving,
    piMirror,
    piSettingsRefreshKey,
    spawnTimeoutInvalid,
    setSpawnTimeoutInvalid,
    editorLimitText,
    setEditorLimitText,
    editorLimitInvalid,
    setSessionHeapInvalid,
    setServerHeapInvalid,
    archiveDaysInvalid,
    setArchiveDaysInvalid,
    archiveSweepInvalid,
    setArchiveSweepInvalid,
    message,
    setMessage,
    openEnrolment,
    restart,
    restarting,
    routePage,
    servicesTab,
    libraryTab,
    loadError,
    lockout,
    addOnsNoticeId,
    reloadConfig,
    promotedModelPages,
    saveOutcome,
    invalidReasons,
    setFieldInvalid,
    activeTab,
    activePluginId,
    activeServiceId,
    services,
    servicesNeedingAttention,
    addonIssueCount,
    pluginList,
    pluginToggle,
    pluginRows,
    activePluginRow,
    contributesSettings,
    activePluginHasSettings,
    promotions,
    placements,
    pluginNavChildren,
    setPluginsExpandedPref,
    pluginsForcedOpen,
    pluginsExpanded,
    piResources,
    resourceActivation,
    gitSourceReadout,
    catalogueModels,
    catalogueUnavailable,
    catalogueLoading,
    refetchCatalogue,
    defaultModelOptions,
    rolesSnapshot,
    piDashboardDefaults,
    gatewayEndpoint,
    effectiveServerHeapMb,
    draftRegistry,
    unsavedCount,
    saveLabel,
    isDirty,
    dirtyPages,
    pendingBindHost,
    unreachableEntries,
    bindHostShadowedBy,
    restartPendingForBindHost,
    networkTrust,
    handleDiscard,
    pageChangeCount,
    discardPage,
    handleSave,
    pendingNav,
    setPendingNav,
    disableGuard,
    setDisableGuard,
    pendingScrollTargetRef,
    requestRailNavigate,
    requestGuardedNavigate,
    navigateToRuntimePicker,
    compatibility,
    piRuntime,
    pluginDisableGuard,
    requestBack,
    confirmDiscardLeave,
    confirmSaveLeave,
    update,
  };
}
