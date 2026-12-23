/**
 * Plugin context provider and hooks for dashboard plugins.
 *
 * The PluginContextProvider wraps the entire React app. Each slot consumer
 * pushes a nested CurrentPluginContext layer when rendering a contribution,
 * scoping hooks like usePluginConfig<T>() and logger to the contributing plugin.
 *
 * @deprecated The `./context` subpath is a deprecated alias kept for one minor
 * release. Plugin-facing hooks (`useT`, `usePluginConfig`, `usePluginLogger`,
 * `usePluginRouter`, `useSessionEvents`, ...) are exported by the package ROOT
 * (`public.ts`, the versioned host API); the shell names (`PluginContextProvider`,
 * `useSlotRegistry`, `useSlotRegistryOrNull`, `initPluginConfigs`,
 * `applyPluginConfigUpdate`, `CurrentPluginLayer`) live in `./host`. This file is
 * the single implementation both resolve to, so the alias exposes both groups.
 *
 * See change: decouple-plugins-from-core (design D6).
 */

import type { PluginConfigUpdateMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import type { PluginSectionKind } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import type { SlotId } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-types.js";
import type { DashboardEvent, DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import React, {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  type DockSurfaceInput,
  type HostRequestDockSurface,
  noopDockSurfaceEnd,
  type RequestDockSurface,
  sanitizeDockSurfaceInput,
} from "./dock-surface.js";
import { getSessionData, subscribeSessionData } from "./session-data-store.js";
import { getSessionEvents, subscribeSessionEvents } from "./session-events-store.js";
import { type ClaimEntry, createSlotRegistry, type SlotRegistry } from "./slot-registry.js";

/**
 * Snapshot shape of an interactive UI request as exposed to plugins. Mirrors
 * the shell's `InteractiveUiRequest` shape but typed independently so the
 * runtime doesn't reach into shell internals.
 *
 * See change: route-flow-asks-to-upper-slot.
 */
export interface InteractiveUiRequestSnapshot {
  requestId: string;
  method: string;
  /**
   * `_pluginMeta`: the namespaced `metadata.plugin` object a plugin attached to
   * the dialog (`ctx.ui.*` `pluginMeta`), when any. See change: add-browser-editor-pane-tab.
   */
  params: Record<string, unknown> & { _pluginMeta?: Record<string, unknown> };
  status: "pending" | "resolved" | "cancelled" | "dismissed";
  result?: unknown;
}

/** Stable default, so an omitted `sessions` prop does not change the context value. */
const EMPTY_SESSIONS: DashboardSession[] = [];
const EMPTY_INTERACTIVE_REQUESTS: readonly InteractiveUiRequestSnapshot[] = Object.freeze([]);
/**
 * Frozen empty config — the STABLE snapshot for a never-set plugin id.
 * `getConfig` returns a fresh `{}` for an unset id, which would make
 * `useSyncExternalStore` loop on an unstable snapshot.
 * See change: model-picker-everywhere-favorites (design D3).
 */
const EMPTY_CONFIG = Object.freeze({}) as Record<string, unknown>;

// ── Logger ───────────────────────────────────────────────────────────────────

export interface PluginLogger {
  info(msg: string, ...args: unknown[]): void;
  warn(msg: string, ...args: unknown[]): void;
  error(msg: string, ...args: unknown[]): void;
}

function createPluginLogger(pluginId: string): PluginLogger {
  const prefix = `[plugin:${pluginId}]`;
  return {
    info: (msg, ...args) => console.info(prefix, msg, ...args),
    warn: (msg, ...args) => console.warn(prefix, msg, ...args),
    error: (msg, ...args) => console.error(prefix, msg, ...args),
  };
}

// ── Router ───────────────────────────────────────────────────────────────────

export interface PluginRouter {
  open(viewId: string, params?: Record<string, unknown>): void;
  close(): void;
}

/** Stable stand-in for a host that wires no router. */
const UNWIRED_ROUTER: PluginRouter = {
  open: (viewId, _params) => console.warn(`[plugin-router] open(${viewId}) not wired`),
  close: () => console.warn("[plugin-router] close() not wired"),
};

// ── Shell toast ──────────────────────────────────────────────────────────────

/** A message a plugin asks the shell to show in the plugin toast tray. */
export interface ShellToastInput {
  text: string;
  variant?: "success" | "info" | "warning" | "error" | "neutral";
  /** One action button; activating it calls `onClick` and closes the toast. */
  action?: { label: string; onClick: () => void };
  /** Keep the toast until it is acted on or closed (default: it auto-dismisses). */
  noAutoDismiss?: boolean;
}

/** Shows one message in the shell's plugin toast tray. */
export type ShellToast = (toast: ShellToastInput) => void;

const noopShellToast: ShellToast = () => {};

/**
 * Where the client runs and where its server is, as the shell detects it. A UX hint only, NOT a
 * trust boundary: never gate auth, credentials, pairing, local proof or consent on it.
 * See change: add-electron-local-agent-browser (task 4.00), add-client-environment-detection.
 */
export interface ClientEnvironment {
  shell: "electron" | "pwa" | "browser";
  pwaMode?: "standalone" | "window-controls-overlay" | "minimal-ui" | "ios-standalone";
  serverLocality: "same-host" | "other-host" | "unknown";
  localityBasis: "server-peer" | "electron-owned" | "origin" | "none";
}

/** No host detection: the less-privileged variant (plain browser, unknown locality). */
const UNKNOWN_CLIENT_ENVIRONMENT: ClientEnvironment = { shell: "browser", serverLocality: "unknown", localityBasis: "none" };
const unknownClientEnvironment = (): ClientEnvironment => UNKNOWN_CLIENT_ENVIRONMENT;

/**
 * Whether one section of the calling plugin is shown in a folder, as the host resolves it. Read-only.
 * See change: add-ticket-boardui (design D7).
 */
export interface PluginSectionVisibility {
  visible: boolean;
  /** `focus` when Focus mode decided `visible`, not the folder or global setting. */
  reason?: "focus";
  /** `false` until the host has received the stored settings; `visible` is a default until then. */
  ready: boolean;
}

/** Host hook behind {@link usePluginSectionVisibility}; the runtime binds the plugin id. */
export type HostPluginSectionVisibilityHook = (pluginId: string, kind: PluginSectionKind, cwd: string) => PluginSectionVisibility;

const SECTION_VISIBLE: PluginSectionVisibility = { visible: true, ready: true };
const unwiredSectionVisibility: HostPluginSectionVisibilityHook = () => SECTION_VISIBLE;

// ── Plugin context (outer) ───────────────────────────────────────────────────

export interface PluginContextValue {
  registry: SlotRegistry;
  /** Access session state by id. */
  useSessionState(sessionId: string): DashboardSession | undefined;
  /** Access all sessions. */
  useAllSessions(): DashboardSession[];
  /**
   * The session the user is currently viewing (URL `/session/:id`), or
   * `undefined` when no session is selected. Plugins rendering in global
   * surfaces (e.g. `settings-section`) use this to scope per-session UI.
   *
   * See change: fix-pi-flows-end-to-end (Group 5).
   */
  useSelectedSessionId(): string | undefined;
  /**
   * Access the per-session event stream as a stable, reactive
   * snapshot. Plugins use this to derive their own state via internal
   * reducers + `useMemo`. The returned array reference is stable
   * across renders that don't add a new event for this session.
   *
   * See change: pluginize-flows-via-registry.
   */
  useSessionEvents(sessionId: string): readonly DashboardEvent[];
  /**
   * Access the shell's WebSocket connection status. Plugins use this to
   * gate effects that send messages (e.g. cold-open `subscribe` on mount):
   * sending before `connected` is silently dropped by the shell's send
   * primitive (only fires when `readyState === OPEN`).
   *
   * See change: fix-flows-plugin-polish (popout cold-open subscribe).
   */
  useShellConnectionStatus(): "connecting" | "connected" | "disconnected" | "offline" | "auth_required";
  /**
   * Access the per-session active interactive UI requests (PromptBus
   * pending prompts). Wired by the shell to the same array it stores
   * on its event-reducer state; plugins read it to derive their own
   * pending-prompt views (e.g. flow-plugin's per-flow question queue
   * filtered by component type).
   *
   * Returns the empty array reference for unknown sessions.
   *
   * See change: route-flow-asks-to-upper-slot.
   */
  useSessionInteractiveRequests(sessionId: string): readonly InteractiveUiRequestSnapshot[];
  /**
   * Access one plugin's opaque per-session client state slot
   * (`SessionState.pluginState.get(pluginId)`). `undefined` when the plugin
   * has written nothing for that session.
   *
   * See change: move-subagents-to-plugin (D8).
   */
  useSessionPluginState(pluginId: string, sessionId: string): unknown;
  /** Get plugin config for a specific plugin id. */
  getPluginConfig(pluginId: string): Record<string, unknown>;
  /** Subscribe to plugin config updates. Returns an unsubscribe fn. */
  subscribePluginConfig(
    pluginId: string,
    cb: (config: Record<string, unknown>) => void,
  ): () => void;
  /** Dispatch a message. Returns a Promise for messages the shell handles
   *  asynchronously (e.g. `plugin_config_write` → POST). See change:
   *  fix-plugin-config-write-persistence. */
  send(message: unknown): void | Promise<void>;
  /** Router to open/close content views. */
  pluginRouter: PluginRouter;
  /** WebSocket connection (used internally for subscriptions). */
  ws?: WebSocket | null;
  /**
   * Translate a fully-qualified catalog key in the active language. Wired by
   * the shell from the client i18n runtime. Plugins should prefer the scoped
   * {@link useT} hook, which auto-prefixes `plugin.<id>.`. Falls back to the
   * call-site English when no translation exists (never throws).
   * See change: make-all-ui-text-i18n.
   */
  t?: (key: string, vars?: Record<string, string | number>, fallback?: string) => string;
  /** The active UI language code (e.g. "en", "zh-CN", "hu"). */
  language?: string;
  /**
   * Shows a message in the host's plugin toast tray. Absent = no tray: {@link useShellToast} then returns
   * a no-op. See change: redesign-kb-folder-page-and-stale-resolver.
   */
  showToast?: ShellToast;
  /**
   * Shows one row above the collapsed composer dock of a named session (session-agnostic; the runtime
   * binds the calling plugin's id). Absent = no dock surfacing: {@link useDockSurface} is a no-op.
   * See change: move-canvas-server-chip-to-dock-lane (D1).
   */
  requestSurface?: HostRequestDockSurface;
  /** Host environment-detection hook. Exposed via {@link useClientEnvironment}. */
  useClientEnvironment: () => ClientEnvironment;
  /** Host section-visibility hook. Exposed via {@link usePluginSectionVisibility}, bound to the calling plugin. */
  usePluginSectionVisibility: HostPluginSectionVisibilityHook;
}

const PluginReactContext = createContext<PluginContextValue | null>(null);

// ── Per-plugin context (nested, pushed by slot consumers) ────────────────────

interface CurrentPluginContextValue {
  pluginId: string;
}
const CurrentPluginContext = createContext<CurrentPluginContextValue | null>(null);

// ── Public hooks (called from plugin component code) ─────────────────────────

/**
 * @public — scoped translator for plugin slot contributions. Auto-prefixes the
 * calling plugin's `plugin.<id>.` namespace so plugin code writes
 * `t("launch.title", vars, "Launch")` and it resolves `plugin.<id>.launch.title`
 * in the active language. Degrades to the call-site English fallback when the
 * shell has not wired a translator or the key is missing. Never throws.
 */
export function useT(): (
  key: string,
  vars?: Record<string, string | number>,
  fallback?: string,
) => string {
  const outer = useContext(PluginReactContext);
  const current = useContext(CurrentPluginContext);
  const pluginId = current?.pluginId;
  return (key, vars, fallback) => {
    const scoped = pluginId ? `plugin.${pluginId}.${key}` : key;
    if (outer?.t) return outer.t(scoped, vars, fallback);
    // No shell translator wired: interpolate the fallback locally.
    const template = fallback ?? key;
    if (!vars) return template;
    return template.replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? ""));
  };
}

/**
 * @public — the id of the plugin whose slot contribution is currently
 * rendering, or `null` outside a `CurrentPluginLayer`. Registration APIs stamp
 * plugin identity from HERE rather than from a caller-supplied payload, so a
 * plugin cannot declare itself as another.
 */
export function useCurrentPluginId(): string | null {
  return useContext(CurrentPluginContext)?.pluginId ?? null;
}

/**
 * Unscoped translator for RUNTIME-owned chrome (e.g. `<EmbeddedApp>`'s top bar)
 * — keys are NOT prefixed with `plugin.<id>.`. Same fallback rules as
 * {@link useT}. Internal to the runtime; plugins use `useT`.
 * See change: add-plugin-app-host.
 */
export function useRuntimeT(): (
  key: string,
  vars?: Record<string, string | number>,
  fallback?: string,
) => string {
  const outer = useContext(PluginReactContext);
  return (key, vars, fallback) => {
    if (outer?.t) return outer.t(key, vars, fallback);
    const template = fallback ?? key;
    if (!vars) return template;
    return template.replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? ""));
  };
}

/**
 * @public — returns a function that shows a message in the shell's plugin toast tray (both layouts; the
 * App-level tray is separate). A no-op, never a throw, without a host tray or outside a provider.
 * The returned function is stable while the host's is.
 * See change: redesign-kb-folder-page-and-stale-resolver.
 */
export function useShellToast(): ShellToast {
  return useContext(PluginReactContext)?.showToast ?? noopShellToast;
}

/**
 * @public — reactive: the client's environment (hosting shell + server locality) from the shell's
 * detection. Without a host hook or outside a provider: `{shell:"browser", serverLocality:"unknown"}`,
 * so callers render their less-privileged variant. A UX hint, never a trust boundary.
 * See change: add-electron-local-agent-browser (task 4.00).
 */
export function useClientEnvironment(): ClientEnvironment {
  const hook = useContext(PluginReactContext)?.useClientEnvironment ?? unknownClientEnvironment;
  return hook();
}

/**
 * @public — reactive, read-only: is the CALLING plugin's own section of `kind` (folder `pill`, session-card
 * `badge` or `actionbar`) shown in the folder `cwd`? Resolved by the host's `isPluginSectionVisible`
 * (Focus profile, folder, global, legacy parent). The plugin id is bound here, so another plugin's section
 * cannot be read, and there is no write. Visible without a host hook or outside a contribution.
 * See change: add-ticket-boardui (design D7).
 */
export function usePluginSectionVisibility(kind: PluginSectionKind, cwd: string): PluginSectionVisibility {
  const hook = useContext(PluginReactContext)?.usePluginSectionVisibility ?? unwiredSectionVisibility;
  const pluginId = useCurrentPluginId();
  const answer = hook(pluginId ?? "", kind, cwd);
  return pluginId === null ? SECTION_VISIBLE : answer;
}

/**
 * @public — returns a function that surfaces one row above the collapsed composer dock of the session
 * named by `input.sessionId`, and returns the function that ends it. The row's source is the calling
 * contribution's plugin; input is sanitized (plain text capped at 80/120/24 characters, MDI path-data
 * icon or the host's generic icon, throwing callbacks caught). The host refuses invalid sessions or
 * keys, a plugin muted by a close (10 minutes) and a new key within 30 s of the last one. A no-op,
 * never a throw, without host surfacing or outside a plugin contribution.
 * See change: move-canvas-server-chip-to-dock-lane (D1, D7).
 */
export function useDockSurface(): RequestDockSurface {
  const host = useContext(PluginReactContext)?.requestSurface;
  const pluginId = useCurrentPluginId();
  return useCallback<RequestDockSurface>(
    (input: DockSurfaceInput) => {
      if (!host || !pluginId || !input || typeof input !== "object") return noopDockSurfaceEnd;
      return host(pluginId, sanitizeDockSurfaceInput(pluginId, input));
    },
    [host, pluginId],
  );
}

/** @public — the active UI language code, or "en" when unwired. */
export function useLanguage(): string {
  const outer = useContext(PluginReactContext);
  return outer?.language ?? "en";
}

/** @public — called only from plugin slot contributions */
export function usePluginConfig<T = Record<string, unknown>>(): T {
  const outer = useContext(PluginReactContext);
  const current = useContext(CurrentPluginContext);
  if (!current) {
    throw new Error(
      "usePluginConfig must be called from a plugin slot contribution; " +
        "if you need a plugin's config from outside, use server-side getPluginConfig",
    );
  }
  if (!outer) throw new Error("Slot consumer must be rendered inside <PluginContextProvider>");

  const { pluginId } = current;
  const [config, setConfig] = useState<Record<string, unknown>>(
    () => outer.getPluginConfig(pluginId),
  );

  useEffect(() => {
    return outer.subscribePluginConfig(pluginId, setConfig);
  }, [outer, pluginId]);

  return config as T;
}

/**
 * @public — reactive read of ANY plugin's config by id (not just the
 * contributing plugin). Reads the module-level store directly, so it needs no
 * `PluginContextProvider` / `CurrentPluginLayer` and never throws, unlike
 * {@link usePluginConfig}. The snapshot falls back to the frozen module-level
 * `EMPTY_CONFIG` for an id that has never been set.
 *
 * See change: model-picker-everywhere-favorites (design D3).
 */
export function usePluginConfigOf<T = Record<string, unknown>>(pluginId: string): T {
  const subscribe = useCallback(
    (onStoreChange: () => void) => subscribeConfig(pluginId, onStoreChange),
    [pluginId],
  );
  const getSnapshot = useCallback(
    () => pluginConfigs.get(pluginId) ?? EMPTY_CONFIG,
    [pluginId],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot) as T;
}

/** @public */
export function useAllSessions(): DashboardSession[] {
  const ctx = useContext(PluginReactContext);
  if (!ctx) throw new Error("Slot consumer must be rendered inside <PluginContextProvider>");
  return ctx.useAllSessions();
}

/** @public */
export function useSessionState(sessionId: string): DashboardSession | undefined {
  const ctx = useContext(PluginReactContext);
  if (!ctx) throw new Error("Slot consumer must be rendered inside <PluginContextProvider>");
  return ctx.useSessionState(sessionId);
}

/**
 * @public — reactive: returns the shell's WebSocket connection status.
 * Use this to gate effects that call `usePluginSend` so messages aren't
 * dropped while the connection is still being established.
 *
 * Returns `"disconnected"` when called outside a `<PluginContextProvider>`
 * (soft contract, matches other status-style hooks).
 *
 * See change: fix-flows-plugin-polish (popout cold-open subscribe).
 */
export function useShellConnectionStatus(): "connecting" | "connected" | "disconnected" | "offline" | "auth_required" {
  const ctx = useContext(PluginReactContext);
  if (!ctx) return "disconnected";
  return ctx.useShellConnectionStatus();
}

/**
 * @public — reactive: read the active interactive UI requests for a session.
 * Plugins use this to derive their own pending-prompt views (e.g. the
 * flow-plugin's per-flow question queue filtered by component type).
 *
 * See change: route-flow-asks-to-upper-slot.
 */
export function useSessionInteractiveRequests(
  sessionId: string,
): readonly InteractiveUiRequestSnapshot[] {
  // Soft contract: returns the empty array when called outside a
  // `<PluginContextProvider>` (e.g. in shell unit tests). Plugin slot
  // contributions are always descendants of the provider in production.
  const ctx = useContext(PluginReactContext);
  if (!ctx) return EMPTY_INTERACTIVE_REQUESTS;
  return ctx.useSessionInteractiveRequests(sessionId);
}

/**
 * @public — reactive: read one plugin's opaque per-session state slot
 * (`SessionState.pluginState`). The plugin that owns `pluginId` narrows the
 * value. Returns `undefined` for an unknown session, a plugin with no state,
 * or outside a `<PluginContextProvider>`.
 *
 * See change: move-subagents-to-plugin (D8).
 */
export function useSessionPluginState(pluginId: string, sessionId: string): unknown {
  const ctx = useContext(PluginReactContext);
  if (!ctx) return undefined;
  return ctx.useSessionPluginState(pluginId, sessionId);
}

/**
 * @public — reactive: returns the currently-selected session id (URL
 * `/session/:id`) or `undefined` when no session is selected.
 * See change: fix-pi-flows-end-to-end (Group 5).
 */
export function useSelectedSessionId(): string | undefined {
  const ctx = useContext(PluginReactContext);
  if (!ctx) throw new Error("Slot consumer must be rendered inside <PluginContextProvider>");
  return ctx.useSelectedSessionId();
}

/**
 * Internal hook implementation — wired into `PluginContextValue.useSessionEvents`
 * by `PluginContextProvider`. The implementation lives here as a
 * top-level hook (not a closure inside the provider) so React's hook
 * detection sees a real hook call.
 */
function useSessionEventsHookImpl(sessionId: string): readonly DashboardEvent[] {
  return useSyncExternalStore(
    (cb) => subscribeSessionEvents(sessionId, cb),
    () => getSessionEvents(sessionId),
    () => getSessionEvents(sessionId),
  );
}

/**
 * Public hook — read a session-scoped key/value entry the shell has
 * published into `session-data-store`. Plugins MAY use this to read
 * data the shell already receives but doesn't expose via
 * `DashboardSession` (e.g. `commandsList`).
 *
 * The value reference is stable until `publishSessionData` for the
 * same (sessionId, key) replaces it.
 *
 * @public
 */
export function useSessionData<T>(sessionId: string, key: string): T | undefined {
  return useSyncExternalStore(
    (cb) => subscribeSessionData(sessionId, key, cb),
    () => getSessionData<T>(sessionId, key),
    () => getSessionData<T>(sessionId, key),
  );
}

/**
 * Public hook — read the per-session event stream for plugin-owned
 * state derivation. Plugins SHALL call this from inside a slot
 * contribution (i.e. a descendant of `<PluginContextProvider>`).
 *
 * The returned array is a frozen snapshot; the reference is stable
 * until a new event arrives for the requested session, at which point
 * `useSyncExternalStore` triggers a re-render and returns the
 * extended snapshot.
 *
 * @public
 */
export function useSessionEvents(sessionId: string): readonly DashboardEvent[] {
  const ctx = useContext(PluginReactContext);
  if (!ctx) throw new Error("Slot consumer must be rendered inside <PluginContextProvider>");
  return ctx.useSessionEvents(sessionId);
}

/** @public — namespaced logger for the current plugin contribution */
export function usePluginLogger(): PluginLogger {
  const current = useContext(CurrentPluginContext);
  if (!current) {
    throw new Error("usePluginLogger must be called from a plugin slot contribution");
  }
  return React.useMemo(() => createPluginLogger(current.pluginId), [current.pluginId]);
}

/** @public */
export function usePluginSend(): (message: unknown) => void | Promise<void> {
  const ctx = useContext(PluginReactContext);
  if (!ctx) throw new Error("Slot consumer must be rendered inside <PluginContextProvider>");
  return ctx.send;
}

/**
 * @public — reactive: the shell's live `/ws` socket (`null` between sockets or
 * outside a provider). A new instance appears on every (re)connect or server
 * switch, so a plugin that must act per socket (the browser relay's operator
 * host carrier, which needs the socket's target origin) keys an effect on it.
 * Read-only use: send through `usePluginSend`, not the socket.
 * See change: add-operator-browser-relay.
 */
export function usePluginSocket(): WebSocket | null {
  return useContext(PluginReactContext)?.ws ?? null;
}

/** @public */
export function usePluginRouter(): PluginRouter {
  const ctx = useContext(PluginReactContext);
  if (!ctx) throw new Error("Slot consumer must be rendered inside <PluginContextProvider>");
  return ctx.pluginRouter;
}

/**
 * @public — subscribe to ONE server→browser message type on the shell's
 * dashboard WebSocket. A plugin that owns a global (non-session) surface —
 * e.g. the browser relay's `browser_relay_status` / `browser_relay_frame` —
 * reads those frames here; `usePluginSend` is the write half. The handler is
 * held in a ref so an inline closure does not re-subscribe every render; a
 * malformed frame is ignored. No-op while the shell has no socket (the effect
 * re-runs when `ws` appears).
 */
export function usePluginMessage<T = unknown>(type: string, handler: (msg: T) => void): void {
  const ctx = useContext(PluginReactContext);
  const ws = ctx?.ws ?? null;
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  useEffect(() => {
    if (!ws) return;
    function onMessage(evt: MessageEvent) {
      try {
        const msg = JSON.parse(evt.data as string);
        if (msg?.type === type) handlerRef.current(msg as T);
      } catch {
        /* a malformed frame must not break the socket */
      }
    }
    ws.addEventListener("message", onMessage);
    return () => ws.removeEventListener("message", onMessage);
  }, [ws, type]);
}

// ── Registry accessor ─────────────────────────────────────────────────────────

/** Returns null when outside a PluginContextProvider (graceful degradation). */
export function useSlotRegistryOrNull(): SlotRegistry | null {
  const ctx = useContext(PluginReactContext);
  return ctx ? ctx.registry : null;
}

/** Throws when outside a PluginContextProvider (for test assertions). */
export function useSlotRegistry(): SlotRegistry {
  const ctx = useContext(PluginReactContext);
  if (!ctx) throw new Error("Slot consumer must be rendered inside <PluginContextProvider>");
  return ctx.registry;
}

// ── Provider ─────────────────────────────────────────────────────────────────

export interface PluginContextProviderProps {
  children: ReactNode;
  registry?: SlotRegistry;
  sessions?: DashboardSession[];
  sessionStates?: Map<string, DashboardSession>;
  /**
   * Resolver returning the active interactive UI requests for a session.
   * Wired by the shell from its event-reducer state. When omitted, the
   * provider returns the empty array for every session. Called during render,
   * so it may be a real hook; it must keep its identity, or every context
   * consumer re-renders.
   *
   * See change: route-flow-asks-to-upper-slot.
   */
  useSessionInteractiveRequests?: (sessionId: string) => readonly InteractiveUiRequestSnapshot[];
  /**
   * WebSocket connection status accessor. Wired by the shell from its
   * `useWebSocket().status` value. When omitted, the provider returns
   * `"disconnected"`.
   *
   * See change: fix-flows-plugin-polish (popout cold-open subscribe).
   */
  connectionStatus?: "connecting" | "connected" | "disconnected" | "offline" | "auth_required";
  /**
   * Resolver returning one plugin's per-session state slot. Wired by the shell
   * from its event-reducer state. When omitted, the provider returns
   * `undefined` for every plugin and session. Same rules as
   * `useSessionInteractiveRequests`.
   *
   * See change: move-subagents-to-plugin (D8).
   */
  useSessionPluginState?: (pluginId: string, sessionId: string) => unknown;
  /**
   * Currently-selected session id (from URL `/session/:id`). Plugins
   * read it via `useSelectedSessionId()`. See change:
   * fix-pi-flows-end-to-end (Group 5).
   */
  selectedSessionId?: string;
  send?: (message: unknown) => void | Promise<void>;
  pluginRouter?: PluginRouter;
  ws?: WebSocket | null;
  /**
   * Active-language translator wired by the shell from the client i18n
   * runtime. Exposed to plugins via {@link useT}. See change:
   * make-all-ui-text-i18n.
   */
  t?: (key: string, vars?: Record<string, string | number>, fallback?: string) => string;
  /** Active UI language code. Exposed via {@link useLanguage}. */
  language?: string;
  /** Host plugin-toast tray entry point. Exposed via {@link useShellToast}. */
  showToast?: ShellToast;
  /** Host dock-surface entry point. Exposed via {@link useDockSurface}. */
  requestSurface?: HostRequestDockSurface;
  /**
   * Host environment-detection HOOK (called during render; must be stable). Exposed via
   * {@link useClientEnvironment}. See change: add-electron-local-agent-browser (task 4.00).
   */
  useClientEnvironment?: () => ClientEnvironment;
  /**
   * Host section-visibility HOOK (called during render; must be stable). Exposed via
   * {@link usePluginSectionVisibility}. See change: add-ticket-boardui.
   */
  usePluginSectionVisibility?: HostPluginSectionVisibilityHook;
}

// Per-plugin config store (in-memory, keyed by plugin id)
const pluginConfigs = new Map<string, Record<string, unknown>>();
const configSubscribers = new Map<string, Set<(c: Record<string, unknown>) => void>>();

function getConfig(pluginId: string): Record<string, unknown> {
  return pluginConfigs.get(pluginId) ?? {};
}

function setConfig(pluginId: string, config: Record<string, unknown>): void {
  pluginConfigs.set(pluginId, config);
  const subs = configSubscribers.get(pluginId);
  if (subs) for (const cb of subs) cb(config);
}

function subscribeConfig(
  pluginId: string,
  cb: (config: Record<string, unknown>) => void,
): () => void {
  if (!configSubscribers.has(pluginId)) configSubscribers.set(pluginId, new Set());
  configSubscribers.get(pluginId)!.add(cb);
  return () => configSubscribers.get(pluginId)?.delete(cb);
}

/**
 * Apply an incoming plugin_config_update broadcast.
 * Called by the WebSocket message handler.
 */
export function applyPluginConfigUpdate(update: PluginConfigUpdateMessage): void {
  setConfig(update.id, update.config as Record<string, unknown>);
}

/**
 * Read the current plugin config for a given plugin id, outside the React
 * tree. Used by the WS message handler to merge incremental updates (e.g.
 * `roles_list` + `models_list` both target the built-ins plugin and must
 * not overwrite each other). Plugins SHOULD read their own config via
 * `usePluginConfig<T>()` in components.
 */
export function getPluginConfig(pluginId: string): Record<string, unknown> {
  return getConfig(pluginId);
}

/**
 * Initialize plugin configs from a bulk fetch (e.g. from /api/config) so
 * settings persisted to config.json hydrate on client boot / reload.
 *
 * Uses `setConfig` (not a raw Map set) so subscribers that mounted before this
 * runs are notified — the `/api/config` fetch happens in a post-render effect,
 * by which point `usePluginConfig` consumers have already read the (empty)
 * initial value. See change: fix-plugin-config-write-persistence.
 */
export function initPluginConfigs(pluginsBlock: Record<string, Record<string, unknown>>): void {
  for (const [id, config] of Object.entries(pluginsBlock)) {
    setConfig(id, config);
  }
}

export function PluginContextProvider({
  children,
  registry,
  sessions = EMPTY_SESSIONS,
  selectedSessionId,
  send: sendFn,
  pluginRouter: routerProp,
  useSessionInteractiveRequests: useSessionInteractiveRequestsProp,
  useSessionPluginState: useSessionPluginStateProp,
  connectionStatus,
  ws,
  t: tProp,
  language: languageProp,
  showToast,
  requestSurface,
  useClientEnvironment: useClientEnvironmentProp,
  usePluginSectionVisibility: usePluginSectionVisibilityProp,
}: PluginContextProviderProps) {
  const resolvedRegistry = useMemo(() => registry ?? createSlotRegistry(), [registry]);

  const useAllSessionsFn = useCallback(() => sessions, [sessions]);
  const useSessionStateFn = useCallback(
    (sessionId: string) => sessions.find(s => s.id === sessionId),
    [sessions],
  );
  const useSelectedSessionIdFn = useCallback(() => selectedSessionId, [selectedSessionId]);
  const useSessionInteractiveRequestsFn = useCallback(
    (sessionId: string): readonly InteractiveUiRequestSnapshot[] => {
      if (useSessionInteractiveRequestsProp) return useSessionInteractiveRequestsProp(sessionId);
      return EMPTY_INTERACTIVE_REQUESTS;
    },
    [useSessionInteractiveRequestsProp],
  );
  const useSessionPluginStateFn = useCallback(
    (pluginId: string, sessionId: string): unknown =>
      useSessionPluginStateProp ? useSessionPluginStateProp(pluginId, sessionId) : undefined,
    [useSessionPluginStateProp],
  );
  const useShellConnectionStatusFn = useCallback(
    () => connectionStatus ?? "disconnected",
    [connectionStatus],
  );

  const send = useCallback(
    (message: unknown): void | Promise<void> => {
      return sendFn ? sendFn(message) : undefined;
    },
    [sendFn],
  );

  const pluginRouter = routerProp ?? UNWIRED_ROUTER;
  const useClientEnvironmentFn = useClientEnvironmentProp ?? unknownClientEnvironment;
  const usePluginSectionVisibilityFn = usePluginSectionVisibilityProp ?? unwiredSectionVisibility;

  // Subscribe to plugin_config_update WebSocket messages
  useEffect(() => {
    if (!ws) return;
    function onMessage(evt: MessageEvent) {
      try {
        const msg = JSON.parse(evt.data as string);
        if (msg?.type === "plugin_config_update") {
          applyPluginConfigUpdate(msg as PluginConfigUpdateMessage);
        }
      } catch {
        // ignore parse errors
      }
    }
    ws.addEventListener("message", onMessage);
    return () => ws.removeEventListener("message", onMessage);
  }, [ws]);

  // One object while the inputs are unchanged: a new value re-renders every
  // consumer, even below React.memo. See change: reduce-client-per-event-cost (D3).
  const value = useMemo<PluginContextValue>(() => ({
    registry: resolvedRegistry,
    useAllSessions: useAllSessionsFn,
    useSessionState: useSessionStateFn,
    useSelectedSessionId: useSelectedSessionIdFn,
    useSessionEvents: useSessionEventsHookImpl,
    useSessionInteractiveRequests: useSessionInteractiveRequestsFn,
    useSessionPluginState: useSessionPluginStateFn,
    useShellConnectionStatus: useShellConnectionStatusFn,
    getPluginConfig: getConfig,
    subscribePluginConfig: subscribeConfig,
    send,
    pluginRouter,
    ws,
    t: tProp,
    language: languageProp,
    showToast,
    requestSurface,
    useClientEnvironment: useClientEnvironmentFn,
    usePluginSectionVisibility: usePluginSectionVisibilityFn,
  }), [
    resolvedRegistry,
    useAllSessionsFn,
    useSessionStateFn,
    useSelectedSessionIdFn,
    useSessionInteractiveRequestsFn,
    useSessionPluginStateFn,
    useShellConnectionStatusFn,
    send,
    pluginRouter,
    ws,
    tProp,
    languageProp,
    showToast,
    requestSurface,
    useClientEnvironmentFn,
    usePluginSectionVisibilityFn,
  ]);

  return <PluginReactContext.Provider value={value}>{children}</PluginReactContext.Provider>;
}

// ── Slot consumer wrapper ─────────────────────────────────────────────────────

/**
 * Wraps a single contribution's component in the nested CurrentPluginContext
 * layer so that usePluginConfig<T>() and usePluginLogger() resolve to the
 * correct plugin's namespace.
 */
export function CurrentPluginLayer({
  pluginId,
  children,
}: {
  pluginId: string;
  children: ReactNode;
}) {
  const value = useMemo(() => ({ pluginId }), [pluginId]);
  return (
    <CurrentPluginContext.Provider value={value}>
      {children}
    </CurrentPluginContext.Provider>
  );
}

export type { DockSurfaceAction, DockSurfaceEnd, DockSurfaceInput, HostRequestDockSurface, RequestDockSurface } from "./dock-surface.js";
// Re-export types consumers need
export type { ClaimEntry, SlotId, SlotRegistry };
