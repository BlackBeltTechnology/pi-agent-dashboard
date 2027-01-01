/**
 * One slot consumer component per slot id.
 *
 * Each consumer:
 * 1. Reads the slot registry via PluginContextProvider.
 * 2. Filters claims for its slot id (and any additional prop-based filter).
 * 3. Renders each contribution wrapped in a per-claim SlotErrorBoundary
 *    and a CurrentPluginLayer (so plugin hooks work correctly).
 * 4. Renders nothing when zero claims match.
 */
import type { IntentNode } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/intent-types.js";
import type {
  ComposerDraftSnapshot,
  ComposerKeyEvent,
  ComposerToolbarHandle,
  ProcessGroupSummary,
} from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-props.js";
import type { SlotId } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-types.js";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import React, { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { useLocation, useRoute } from "wouter";
import { IntentRenderer } from "./intent-renderer.js";
import { useSlotIntents } from "./intent-store.js";
import { sendPluginAction } from "./plugin-action-bridge.js";
import { CurrentPluginLayer, useRuntimeT, useSlotRegistryOrNull } from "./plugin-context.js";
import { decodeFolderPath } from "./sdk.js";
import { subscribeSessionEvents } from "./session-events-store.js";
import { FolderSettingsPageProvider } from "./settings-draft-context.js";
import { useShellSessionOrNull } from "./shell-sessions-context.js";
import { useSlotClaimsVersion } from "./slot-claims-invalidation.js";
import { SlotErrorBoundary } from "./slot-error-boundary.js";
import type { FolderDescriptor } from "./slot-registry.js";
import {
  type ClaimEntry,
  type DeclaredCardSection,
  type DeclaredToolCallCategory,
  forActionId,
  forFolder,
  forSession,
  forSessionRendered,
  forToolName,
  type SlotRegistry,
} from "./slot-registry.js";

const noopUnsubscribe = (): void => {};

/**
 * Which claims of `slotId` render for `session`, as a string key (their positions
 * in the slot's claim list; `""` = none). Re-evaluated on a claims-version bump
 * and on every change of the session's events, because `shouldRender` predicates
 * read those events without subscribing. The key is a primitive, so the caller
 * re-renders only when the set of matching claims changes.
 * See change: reduce-client-per-event-cost (D5).
 */
function useSessionClaimsKey(
  slotId: SlotId,
  session: DashboardSession,
  isPluginVisible?: (pluginId: string) => boolean,
): string {
  // Subscribe to the slot-claims invalidation store too: a late
  // `bumpSlotClaimsVersion()` must re-render this wrapper whether or not a
  // registry is present, so gates on idle sessions that never broadcast again
  // still re-evaluate. See change: add-blackhole-session-pipeline.
  useSlotClaimsVersion();
  const registry = useSlotRegistryOrNull();
  // The composer lane calls the gate with no session selected.
  const sessionId = (session as DashboardSession | undefined)?.id;
  const subscribe = useCallback(
    (cb: () => void) => (sessionId ? subscribeSessionEvents(sessionId, cb) : noopUnsubscribe),
    [sessionId],
  );
  const getKey = () => {
    if (!registry) return "";
    const claims = registry.getClaims(slotId);
    return forSessionRendered(claims, session)
      .filter((c) => !isPluginVisible || isPluginVisible(c.pluginId))
      .map((c) => claims.indexOf(c))
      .join(",");
  };
  return useSyncExternalStore(subscribe, getKey, getKey);
}

/**
 * Returns true when at least one plugin claim exists for `slotId` AND matches
 * the given `session` per the slot's session targeting rules AND would
 * actually render visible output (i.e. its `shouldRender(session)` returns
 * `true`, or no `shouldRender` is declared). Lets call sites conditionally
 * render parent containers (e.g. titled subcards) without triggering the
 * slot's own render path twice.
 *
 * Note: this consults `shouldRender` (introduced by change
 * `auto-hide-empty-session-subcards`). Claims whose component conditionally
 * returns `null` should declare `shouldRender` so this hook reports `false`
 * and parent wrappers hide cleanly.
 */
export function useSlotHasClaimsForSession(slotId: SlotId, session: DashboardSession): boolean {
  return useSessionClaimsKey(slotId, session) !== "";
}

/**
 * Session-agnostic presence check: `true` when ANY installed plugin claims
 * `slotId` (no `shouldRender` / session predicate). Gates settings rows that
 * only make sense when a contributing plugin exists.
 * See change: configurable-session-card-sections (design D9).
 */
export function useSlotHasAnyClaims(slotId: SlotId): boolean {
  useSlotClaimsVersion();
  const registry = useSlotRegistryOrNull();
  if (!registry) return false;
  return registry.getClaims(slotId).length > 0;
}

/**
 * Like `useSlotHasClaimsForSession` but honours a host-supplied per-plugin
 * visibility filter, so a parent wrapper (e.g. the STATUS subcard) hides when
 * every contributing plugin is switched off. `isPluginVisible` absent = no
 * filtering. See change: add-focus-mode-and-card-block-toggles.
 */
export function useSlotHasVisibleClaimsForSession(
  slotId: SlotId,
  session: DashboardSession,
  isPluginVisible?: (pluginId: string) => boolean,
): boolean {
  return useSessionClaimsKey(slotId, session, isPluginVisible) !== "";
}

/**
 * Does this session's card have content for a declared card section, i.e. the plugin that
 * declares `sectionId` holds a claim in its slot that renders for the session? Same rule as
 * the declared subcards; the user's section visibility is the caller's. Returned as a
 * function so a list can ask for many sessions. See change: agent-teams-docked-panel.
 */
export function useCardSectionHasContent(): (sectionId: string, session: DashboardSession) => boolean {
  const version = useSlotClaimsVersion();
  const registry = useSlotRegistryOrNull();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` is the trigger, claims are read from the registry
  return useCallback(
    (sectionId, session) =>
      registry?.getCardSections().some((s) => s.id === sectionId && forSessionRendered(registry.getClaims(s.slot as SlotId), session).some((c) => c.pluginId === s.pluginId)) ?? false,
    [registry, version],
  );
}

/**
 * Sorted, de-duplicated ids of plugins claiming `slotId` (session-agnostic).
 * Drives the generated per-plugin rows in the card-sections settings.
 * See change: add-focus-mode-and-card-block-toggles (design D3).
 */
export function useSlotPluginIds(slotId: SlotId): string[] {
  useSlotClaimsVersion();
  const registry = useSlotRegistryOrNull();
  if (!registry) return [];
  return [...new Set(registry.getClaims(slotId).map((c) => c.pluginId))].sort();
}

/**
 * Session-card sections the loaded plugins declare in their manifest
 * `cardSections` (enabled plugins only). Drives the generated section rows in
 * the card-sections settings and the claim-gated subcards on the session card.
 * See change: externalize-flows-and-subagents (C2).
 */
export function useDeclaredCardSections(): DeclaredCardSection[] {
  const version = useSlotClaimsVersion();
  const registry = useSlotRegistryOrNull();
  return useMemo(() => (registry ? registry.getCardSections() : []), [registry, version]);
}

/**
 * `toolCalls` display categories the loaded plugins declare in their manifest
 * `toolCallCategories` (enabled plugins only). See change: externalize-flows-and-subagents (C3).
 */
export function useDeclaredToolCallCategories(): DeclaredToolCallCategory[] {
  const version = useSlotClaimsVersion();
  const registry = useSlotRegistryOrNull();
  return useMemo(() => (registry ? registry.getToolCallCategories() : []), [registry, version]);
}

/**
 * Renders the claims ONE plugin holds in a card-section slot (the declared
 * `cardSections[].slot`), with the session as props. The section gate
 * (visibility, wrapper) lives in the host; this only mounts the plugin's claims.
 */
export function PluginCardSectionSlot({ slot, pluginId, session }: { slot: SlotId; pluginId: string; session: DashboardSession }) {
  useSlotClaimsVersion();
  const registry = useSlotRegistryOrNull();
  const intents = useSlotIntents(slot, session.id);
  const claims = registry
    ? forSessionRendered(registry.getClaims(slot), session).filter((c) => c.pluginId === pluginId)
    : [];
  if (!claims.length && intents.size === 0) return null;
  return (
    <>
      {claims.map((c) => renderClaim(c as Parameters<typeof renderClaim>[0], slot, { session }))}
      {Array.from(intents.entries())
        .filter(([pid]) => pid === pluginId)
        .map(([pid, intent]) => renderIntent(pid, slot, intent, session.id))}
    </>
  );
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function renderClaim(
  claim: { pluginId: string; Component?: React.ComponentType<Record<string, unknown>> },
  slotId: string,
  props: Record<string, unknown>,
  fallback: React.ReactNode = null,
  // Optional error panel for a claim that throws or fails to load (default:
  // the boundary renders null). See change: fix-ui-status-indicators (D3).
  errorFallback?: React.ReactNode,
) {
  if (!claim.Component) return null;
  const Comp = claim.Component;
  // Suspense sits INSIDE the error boundary: a lazy claim (manifest
  // `module`) suspends while its chunk loads and a failed load is contained
  // to this claim. Eager components never suspend. See change: lazy-plugin-claim-modules.
  return (
    <SlotErrorBoundary key={`${claim.pluginId}:${slotId}`} pluginId={claim.pluginId} slotId={slotId} fallback={errorFallback}>
      <React.Suspense fallback={fallback}>
        <CurrentPluginLayer pluginId={claim.pluginId}>
          <Comp {...props} />
        </CurrentPluginLayer>
      </React.Suspense>
    </SlotErrorBoundary>
  );
}

/**
 * Render an entry from the IntentStore. Wraps in a SlotErrorBoundary +
 * CurrentPluginLayer so plugin-hook semantics match legacy refs claims.
 *
 * See change: adopt-server-driven-intent-rendering.
 */
function renderIntent(
  pluginId: string,
  slotId: SlotId,
  intent: IntentNode,
  sessionId: string | null,
) {
  return (
    <SlotErrorBoundary key={`intent:${pluginId}:${slotId}`} pluginId={pluginId} slotId={slotId}>
      <CurrentPluginLayer pluginId={pluginId}>
        <IntentRenderer
          intent={intent}
          pluginId={pluginId}
          send={(action, payload) => sendPluginAction(pluginId, sessionId, action, payload)}
        />
      </CurrentPluginLayer>
    </SlotErrorBoundary>
  );
}

// ── Slot consumers ────────────────────────────────────────────────────────────

/**
 * Optional host marker for a plugin's cell: wraps the cell in an `empty:hidden` box carrying
 * `data-card-part=<id>` (the settings preview outlines it). Absent = no wrapper, today's markup.
 * See change: settings-fixes-r2 (design D6).
 */
type CardPartOf = (pluginId: string) => string | undefined;
function markPart(cardPart: CardPartOf | undefined, pluginId: string, key: string, node: React.ReactNode): React.ReactNode {
  const part = cardPart?.(pluginId);
  return part ? (
    <div key={key} data-card-part={part} className="empty:hidden">
      {node}
    </div>
  ) : (
    node
  );
}

export function SidebarFolderSectionSlot({
  folder,
  isPluginVisible,
  cardPart,
}: {
  folder: FolderDescriptor;
  /** Host per-plugin visibility filter; absent = render all. */
  isPluginVisible?: (pluginId: string) => boolean;
  /** Marks each plugin cell with a `data-card-part` id (settings preview outline). */
  cardPart?: CardPartOf;
}) {
  // Re-evaluate folder predicates on a claims-version bump (async folder signals,
  // e.g. the project cache). BEFORE the registry-null guard: stable hook order.
  // See change: add-project-scoped-apps.
  useSlotClaimsVersion();
  const registry = useSlotRegistryOrNull();
  if (!registry) return null;
  const claims = forFolder(registry.getClaims("sidebar-folder-section"), folder).filter(
    (c) => !isPluginVisible || isPluginVisible(c.pluginId),
  );
  if (!claims.length) return null;
  return (
    <>
      {claims.map(c =>
        markPart(cardPart, c.pluginId, `part:${c.pluginId}`, renderClaim(c as Parameters<typeof renderClaim>[0], "sidebar-folder-section", { folder })),
      )}
    </>
  );
}

/**
 * `worktree-card-section` — folder-scoped block rendered INSIDE a worktree
 * session card, scoped to the worktree's own `cwd` (not the parent repo it
 * collapses under). The KB plugin claims this slot with `FolderKbSection` so a
 * worktree — which groups under its `gitWorktree.mainPath` and therefore never
 * gets its own sidebar folder card — still surfaces its own KB row.
 * See change: kb-row-on-worktree-session-card.
 */
export function WorktreeCardSectionSlot({ folder }: { folder: FolderDescriptor }) {
  useSlotClaimsVersion(); // see SidebarFolderSectionSlot — change: add-project-scoped-apps
  const registry = useSlotRegistryOrNull();
  if (!registry) return null;
  const claims = forFolder(registry.getClaims("worktree-card-section"), folder);
  if (!claims.length) return null;
  return (
    <>
      {claims.map(c =>
        renderClaim(c as Parameters<typeof renderClaim>[0], "worktree-card-section", { folder, placement: "card" }),
      )}
    </>
  );
}

export function SessionCardBadgeSlot({
  session,
  isPluginVisible,
  cardPart,
}: {
  session: DashboardSession;
  /** Host per-plugin visibility filter (legacy claims + intents); absent = render all. */
  isPluginVisible?: (pluginId: string) => boolean;
  /** Marks each plugin cell with a `data-card-part` id (settings preview outline). */
  cardPart?: CardPartOf;
}) {
  useSlotClaimsVersion();
  const registry = useSlotRegistryOrNull();
  const allIntents = useSlotIntents("session-card-badge", session.id);
  const intents = isPluginVisible
    ? new Map(Array.from(allIntents).filter(([id]) => isPluginVisible(id)))
    : allIntents;
  const legacyClaims = (registry
    ? forSessionRendered(registry.getClaims("session-card-badge"), session)
    : []
  ).filter((c) => !isPluginVisible || isPluginVisible(c.pluginId));
  if (!legacyClaims.length && intents.size === 0) return null;
  return (
    <>
      {legacyClaims.map((c) =>
        markPart(cardPart, c.pluginId, `part:${c.pluginId}`, renderClaim(c as Parameters<typeof renderClaim>[0], "session-card-badge", { session })),
      )}
      {Array.from(intents.entries()).map(([pluginId, intent]) =>
        markPart(cardPart, pluginId, `part:intent:${pluginId}`, renderIntent(pluginId, "session-card-badge", intent, session.id)),
      )}
    </>
  );
}

export function SessionCardActionBarSlot({
  session,
  isPluginVisible,
  wrapPlugin,
}: {
  session: DashboardSession;
  /** Host per-plugin visibility filter (legacy claims + intents); absent = render all. */
  isPluginVisible?: (pluginId: string) => boolean;
  /**
   * Host wrapper applied around each plugin's output (legacy claim or intent).
   * The session actions menu uses it to give every plugin a labelled group. The
   * claim itself stays mounted whatever the wrapper renders.
   */
  wrapPlugin?: (pluginId: string, node: React.ReactNode) => React.ReactNode;
}) {
  useSlotClaimsVersion();
  const registry = useSlotRegistryOrNull();
  const allIntents = useSlotIntents("session-card-action-bar", session.id);
  const intents = isPluginVisible
    ? new Map(Array.from(allIntents).filter(([id]) => isPluginVisible(id)))
    : allIntents;
  const legacyClaims = (registry
    ? forSessionRendered(registry.getClaims("session-card-action-bar"), session)
    : []
  ).filter((c) => !isPluginVisible || isPluginVisible(c.pluginId));
  if (!legacyClaims.length && intents.size === 0) return null;
  const wrap = (pluginId: string, key: string, node: React.ReactNode) =>
    wrapPlugin ? <React.Fragment key={key}>{wrapPlugin(pluginId, node)}</React.Fragment> : node;
  return (
    <>
      {legacyClaims.map((c) =>
        wrap(
          c.pluginId,
          `claim:${c.pluginId}`,
          renderClaim(c as Parameters<typeof renderClaim>[0], "session-card-action-bar", { session }),
        ),
      )}
      {Array.from(intents.entries()).map(([pluginId, intent]) =>
        wrap(pluginId, `intent:${pluginId}`, renderIntent(pluginId, "session-card-action-bar", intent, session.id)),
      )}
    </>
  );
}

export function SessionCardMemorySlot({ session }: { session: DashboardSession }) {
  useSlotClaimsVersion();
  const registry = useSlotRegistryOrNull();
  const intents = useSlotIntents("session-card-memory", session.id);
  const legacyClaims = registry
    ? forSessionRendered(registry.getClaims("session-card-memory"), session)
    : [];
  if (!legacyClaims.length && intents.size === 0) return null;
  return (
    <>
      {legacyClaims.map((c) =>
        renderClaim(c as Parameters<typeof renderClaim>[0], "session-card-memory", { session }),
      )}
      {Array.from(intents.entries()).map(([pluginId, intent]) =>
        renderIntent(pluginId, "session-card-memory", intent, session.id),
      )}
    </>
  );
}

export function SessionCardFlowsSlot({ session }: { session: DashboardSession }) {
  useSlotClaimsVersion();
  const registry = useSlotRegistryOrNull();
  const intents = useSlotIntents("session-card-flows", session.id);
  const legacyClaims = registry
    ? forSessionRendered(registry.getClaims("session-card-flows"), session)
    : [];
  if (!legacyClaims.length && intents.size === 0) return null;
  return (
    <>
      {legacyClaims.map((c) =>
        renderClaim(c as Parameters<typeof renderClaim>[0], "session-card-flows", { session }),
      )}
      {Array.from(intents.entries()).map(([pluginId, intent]) =>
        renderIntent(pluginId, "session-card-flows", intent, session.id),
      )}
    </>
  );
}

export function WorkspaceActionBarSlot({ session }: { session: DashboardSession }) {
  useSlotClaimsVersion();
  const registry = useSlotRegistryOrNull();
  const intents = useSlotIntents("workspace-action-bar", session.id);
  const legacyClaims = registry
    ? forSessionRendered(registry.getClaims("workspace-action-bar"), session)
    : [];
  if (!legacyClaims.length && intents.size === 0) return null;
  return (
    <>
      {legacyClaims.map((c) =>
        renderClaim(c as Parameters<typeof renderClaim>[0], "workspace-action-bar", { session }),
      )}
      {Array.from(intents.entries()).map(([pluginId, intent]) =>
        renderIntent(pluginId, "workspace-action-bar", intent, session.id),
      )}
    </>
  );
}

/**
 * `composer-panel` — rendered below the chat composer input. Passes slot
 * components a READ-ONLY composer context `{ draft, language? }` (the current
 * input value). The slot component owns its own debounce/side-effects (e.g. a
 * grammar check); core does not debounce or interpret the draft. Renders
 * nothing when no plugin claims the slot, so the composer is unchanged from
 * before the slot existed. See change: make-grammar-fully-plugin-contained.
 */
export function ComposerPanelSlot({
  draft,
  language,
  sessionId,
  sessionStatus,
  onApplyText,
}: {
  draft: string;
  language?: string;
  sessionId?: string;
  sessionStatus?: string;
  onApplyText: (text: string) => void;
}) {
  useSlotClaimsVersion(); // re-read claims after a runtime plugin registers (bump) — before any registry-null return
  const registry = useSlotRegistryOrNull();
  if (!registry) return null;
  const claims = registry.getClaims("composer-panel");
  if (!claims.length) return null;
  return (
    <>
      {claims.map((c) =>
        renderClaim(c as Parameters<typeof renderClaim>[0], "composer-panel", {
          draft,
          language,
          sessionId,
          sessionStatus,
          onApplyText,
        }),
      )}
    </>
  );
}

/** What the composer offers a toolbar action; the slot bounds and isolates it per claim. */
export type ComposerToolbarHost = Omit<ComposerToolbarHandle, "onKey">;

/** Asks the mounted claims about a key; true = consumed. */
export type ComposerKeyDispatch = (event: ComposerKeyEvent) => boolean;

type KeyHandler = (event: ComposerKeyEvent) => boolean;

/** One mounted claim: owns its handle, which dies with it (unmount or composer switch). */
function ComposerToolbarActionInstance({
  Comp,
  claimKey,
  host,
  handlers,
  ...props
}: {
  Comp: React.ComponentType<Record<string, unknown>>;
  claimKey: string;
  host: ComposerToolbarHost;
  handlers: Map<string, KeyHandler>;
  composerKey: string;
  sessionId?: string;
  sessionStatus?: string;
  draft: string;
  aboveComposer: HTMLElement | null;
}) {
  const alive = React.useRef(true);
  // Layout effect: before the claim's own effects (StrictMode runs them twice), and inert before a new composer paints.
  React.useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      handlers.delete(claimKey);
    };
  }, [claimKey, handlers]);
  const composer = useMemo<ComposerToolbarHandle>(
    () => ({
      insertAtCursor: (text) => alive.current && host.insertAtCursor(text),
      snapshot: () => (alive.current ? host.snapshot() : { text: "", caret: null }),
      restore: (snapshot: ComposerDraftSnapshot) => {
        if (alive.current) host.restore(snapshot);
      },
      submit: () => {
        if (alive.current) host.submit();
      },
      onKey: (handler) => {
        if (!alive.current) return noopUnsubscribe;
        handlers.set(claimKey, handler);
        return () => {
          if (handlers.get(claimKey) === handler) handlers.delete(claimKey);
        };
      },
    }),
    [claimKey, handlers, host],
  );
  return <Comp {...props} composer={composer} />;
}

/**
 * `composer-toolbar-action` — controls directly before the composer's send/stop
 * cluster. Keyed by `composerKey`, so a session switch remounts every claim and
 * the old handle turns inert. `host` must be referentially stable. `keyDispatch`
 * receives the function that offers a key to the claims in slot order. The
 * wrapper keeps the 44 px target and folds away when a claim renders nothing.
 * See change: add-dictation-plugin.
 */
export function ComposerToolbarActionSlot({
  composerKey,
  sessionId,
  sessionStatus,
  draft,
  host,
  aboveComposer,
  keyDispatch,
}: {
  composerKey: string;
  sessionId?: string;
  sessionStatus?: string;
  draft: string;
  host: ComposerToolbarHost;
  aboveComposer: HTMLElement | null;
  keyDispatch: React.MutableRefObject<ComposerKeyDispatch | null>;
}) {
  useSlotClaimsVersion();
  const registry = useSlotRegistryOrNull();
  const claims = registry?.getClaims("composer-toolbar-action") ?? [];
  const claimKeys = claims.map((c, i) => `${c.pluginId}:${i}:${composerKey}`);
  const [handlers] = useState(() => new Map<string, KeyHandler>());
  const order = React.useRef(claimKeys);
  order.current = claimKeys;
  React.useEffect(() => {
    const dispatch: ComposerKeyDispatch = (event) =>
      order.current.some((key) => {
        try {
          return handlers.get(key)?.(event) === true;
        } catch (err) {
          console.error(`[slot composer-toolbar-action] key handler of ${key} threw`, err);
          return false;
        }
      });
    keyDispatch.current = dispatch;
    return () => {
      if (keyDispatch.current === dispatch) keyDispatch.current = null;
    };
  }, [handlers, keyDispatch]);
  return (
    <>
      {claims.map((c, i) => {
        const Comp = c.Component as React.ComponentType<Record<string, unknown>> | undefined;
        if (!Comp) return null;
        return (
          <span
            key={claimKeys[i]}
            role="group"
            aria-label={c.ariaLabel}
            data-testid="composer-toolbar-action"
            className="flex-none inline-flex empty:hidden [&>button]:min-h-[44px] [&>button]:min-w-[44px]"
          >
            <SlotErrorBoundary pluginId={c.pluginId} slotId="composer-toolbar-action">
              <React.Suspense fallback={null}>
                <CurrentPluginLayer pluginId={c.pluginId}>
                  <ComposerToolbarActionInstance
                    Comp={Comp}
                    claimKey={claimKeys[i]}
                    host={host}
                    handlers={handlers}
                    composerKey={composerKey}
                    sessionId={sessionId}
                    sessionStatus={sessionStatus}
                    draft={draft}
                    aboveComposer={aboveComposer}
                  />
                </CurrentPluginLayer>
              </React.Suspense>
            </SlotErrorBoundary>
          </span>
        );
      })}
    </>
  );
}

export function ContentViewSlot({
  session,
  routeParams,
  onClose,
}: {
  session: DashboardSession;
  routeParams: Record<string, string>;
  onClose: () => void;
}) {
  const registry = useSlotRegistryOrNull();
  // Subscribe to the slot-claims invalidation store: a plugin's explicit
  // navigation into a one-active view (e.g. blackhole's detail drill-in)
  // flips its predicate in module state — the bump is what re-renders this
  // slot so the predicate is re-evaluated without any session broadcast.
  // See change: add-blackhole-session-pipeline.
  useSlotClaimsVersion();
  if (!registry) return null;
  // Multiple plugins may claim `content-view` (multiplicity:
  // "one-active"). Each claim's optional `predicate` decides whether
  // it wants to render right now; predicates close over the plugin's
  // own UI-state store. The first claim (priority order) whose
  // predicate returns true wins. If no predicate is true, this slot
  // renders null so the shell's `?? sessionDetail` fallback shows the
  // default chat view. See change: pluginize-flows-via-registry
  // (design.md Decision 3 RECONSIDERED).
  const intents = useSlotIntents("content-view", session.id);
  const legacyClaims = registry
    ? forSession(registry.getClaims("content-view"), session)
    : [];
  // one-active: intents take precedence over legacy when both present.
  if (intents.size > 0) {
    const [pluginId, intent] = Array.from(intents.entries())[0];
    return renderIntent(pluginId, "content-view", intent, session.id) as React.ReactElement;
  }
  if (!legacyClaims.length) return null;
  const claim = legacyClaims[0];
  return renderClaim(claim as Parameters<typeof renderClaim>[0], "content-view", {
    session,
    routeParams,
    onClose,
  }, <ContentClaimSkeleton />);
}

export function ContentHeaderStickySlot({ session }: { session: DashboardSession }) {
  useSlotClaimsVersion();
  const registry = useSlotRegistryOrNull();
  const intents = useSlotIntents("content-header-sticky", session.id);
  const legacyClaims = registry
    ? forSessionRendered(registry.getClaims("content-header-sticky"), session)
    : [];
  if (!legacyClaims.length && intents.size === 0) return null;
  return (
    <>
      {legacyClaims.map((c) =>
        renderClaim(c as Parameters<typeof renderClaim>[0], "content-header-sticky", { session }),
      )}
      {Array.from(intents.entries()).map(([pluginId, intent]) =>
        renderIntent(pluginId, "content-header-sticky", intent, session.id),
      )}
    </>
  );
}

export function ContentInlineFooterSlot({ session }: { session: DashboardSession }) {
  useSlotClaimsVersion();
  const registry = useSlotRegistryOrNull();
  const intents = useSlotIntents("content-inline-footer", session.id);
  const legacyClaims = registry
    ? forSessionRendered(registry.getClaims("content-inline-footer"), session)
    : [];
  if (!legacyClaims.length && intents.size === 0) return null;
  return (
    <>
      {legacyClaims.map((c) =>
        renderClaim(c as Parameters<typeof renderClaim>[0], "content-inline-footer", { session }),
      )}
      {Array.from(intents.entries()).map(([pluginId, intent]) =>
        renderIntent(pluginId, "content-inline-footer", intent, session.id),
      )}
    </>
  );
}

/**
 * `composer-context-group` — labelled context groups rendered INSIDE the chat
 * composer's `ComposerSessionActions` strip, after the Git group and before the
 * Status group. Passes slot components `{ session }`. Unlike the Status group,
 * contributions are read-only context and are NOT wrapped in a streaming
 * `<fieldset disabled>`.
 *
 * Each contribution owns its label and its emptiness: a component returning
 * `null` leaves no divider/label behind. Pair with the exported
 * `ComposerContextGroup` primitive for the strip's visual vocabulary.
 * See change: move-quota-to-context-strip.
 */
export function ComposerContextGroupSlot({ session }: { session: DashboardSession }) {
  useSlotClaimsVersion();
  const registry = useSlotRegistryOrNull();
  const intents = useSlotIntents("composer-context-group", session.id);
  const legacyClaims = registry
    ? forSessionRendered(registry.getClaims("composer-context-group"), session)
    : [];
  if (!legacyClaims.length && intents.size === 0) return null;
  return (
    <>
      {legacyClaims.map((c) =>
        renderClaim(c as Parameters<typeof renderClaim>[0], "composer-context-group", { session }),
      )}
      {Array.from(intents.entries()).map(([pluginId, intent]) =>
        renderIntent(pluginId, "composer-context-group", intent, session.id),
      )}
    </>
  );
}

/**
 * One mounted `composer-dock-process-group` claim. Sits INSIDE the per-claim
 * `SlotErrorBoundary`, so a throwing contribution unmounts this wrapper too and
 * its summary entry is dropped. Only the `"summary"` instance reports; the
 * `"rows"` instance gets a no-op `reportSummary`, so a claim is never counted
 * twice. The entry is dropped on unmount, so a contribution needs no cleanup.
 */
function DockProcessGroupInstance({
  Comp,
  claimKey,
  session,
  mode,
  onReport,
}: {
  Comp: React.ComponentType<Record<string, unknown>>;
  claimKey: string;
  session: DashboardSession;
  mode: "summary" | "rows";
  onReport?: (claimKey: string, summary: ProcessGroupSummary | null) => void;
}) {
  const onReportRef = React.useRef(onReport);
  onReportRef.current = onReport;
  const reportSummary = useCallback(
    (summary: ProcessGroupSummary | null) => {
      if (mode === "summary") onReportRef.current?.(claimKey, summary);
    },
    [claimKey, mode],
  );
  React.useEffect(
    () => () => {
      if (mode === "summary") onReportRef.current?.(claimKey, null);
    },
    [claimKey, mode],
  );
  return <Comp session={session} mode={mode} reportSummary={reportSummary} />;
}

/**
 * `composer-dock-process-group` consumer: mounts every applicable claim in the
 * given `mode` (session-scoped, priority-ordered, `shouldRender`-aware, each in
 * its own error boundary). `"summary"` instances render `null` and report
 * `{ count, noun } | null` through `onReport(claimKey, …)`; `"rows"` instances
 * render their `ComposerDockRow`s. `wrapClaim` lets the host frame each claim's
 * rows (e.g. a group heading). See change: add-composer-dock (D4).
 */
export function ComposerDockProcessGroupSlot({
  session,
  mode,
  onReport,
  wrapClaim,
}: {
  session: DashboardSession;
  mode: "summary" | "rows";
  onReport?: (claimKey: string, summary: ProcessGroupSummary | null) => void;
  wrapClaim?: (claimKey: string, node: React.ReactNode) => React.ReactNode;
}) {
  useSlotClaimsVersion();
  const registry = useSlotRegistryOrNull();
  if (!registry) return null;
  const claims = forSessionRendered(registry.getClaims("composer-dock-process-group"), session);
  if (!claims.length) return null;
  const perPlugin = new Map<string, number>();
  return (
    <>
      {claims.map((c) => {
        const Comp = c.Component as React.ComponentType<Record<string, unknown>> | undefined;
        if (!Comp) return null;
        const index = perPlugin.get(c.pluginId) ?? 0;
        perPlugin.set(c.pluginId, index + 1);
        const claimKey = `${c.pluginId}:${index}`;
        // Keyed by session too: a session switch remounts the claim, which drops the
        // old session's summary (unmount) before the new one reports.
        const nodeKey = `${claimKey}:${session.id}`;
        const node = (
          <SlotErrorBoundary key={nodeKey} pluginId={c.pluginId} slotId="composer-dock-process-group">
            <React.Suspense fallback={null}>
              <CurrentPluginLayer pluginId={c.pluginId}>
                <DockProcessGroupInstance
                  Comp={Comp}
                  claimKey={claimKey}
                  session={session}
                  mode={mode}
                  onReport={onReport}
                />
              </CurrentPluginLayer>
            </React.Suspense>
          </SlotErrorBoundary>
        );
        return wrapClaim ? <React.Fragment key={nodeKey}>{wrapClaim(claimKey, node)}</React.Fragment> : node;
      })}
    </>
  );
}

/**
 * One labelled group container for the composer context strip — shared by the
 * host groups (OpenSpec / Git / Status) and every `composer-context-group`
 * plugin, so all groups read the same.
 *
 * Renders `<div data-group role="group" aria-labelledby>`: a leading label
 * `<span id>` plus the children inside the content element. The content element is always rendered by the primitive (tag via
 * `contentAs`, e.g. the Status `<fieldset disabled>`) and carries
 * `data-group-content`, so the client's
 * `[data-group]:has(> [data-group-content]:empty)` rule hides an empty group.
 *
 * Variants:
 * - `actions`: solid outline, tertiary fill, label segment on the surface
 *   colour, hairlines between direct child segments.
 * - `info`: dashed outline, no fill — read-only readouts (e.g. Quota).
 *
 * Label test id: `labelTestId ?? (testId ? `${testId}-label` : undefined)` —
 * never `"undefined-label"`. The group moves to the next strip line as a unit;
 * a group wider than the strip wraps INSIDE its content, the label staying
 * beside the first item. No `role="toolbar"` (no roving arrow keys).
 * See change: redesign-composer-session-strip (D1).
 */
export function ToolbarGroup({
  label,
  variant = "actions",
  testId,
  labelTestId,
  contentAs = "div",
  contentProps,
  className,
  children,
}: {
  label: React.ReactNode;
  variant?: "actions" | "info";
  testId?: string;
  labelTestId?: string;
  /** Content element tag. `fieldset` lets the host disable a whole group. */
  contentAs?: "div" | "fieldset";
  /** Extra props for the content element (e.g. `disabled`, `data-testid`). */
  contentProps?: { disabled?: boolean; "data-testid"?: string };
  className?: string;
  children?: React.ReactNode;
}) {
  const labelId = React.useId();
  const isActions = variant === "actions";
  const Content = contentAs;
  return (
    <div
      data-group={variant}
      data-testid={testId}
      role="group"
      aria-labelledby={labelId}
      className={`toolbar-group inline-flex items-stretch min-w-0 flex-[0_1_auto] rounded-lg border min-h-7 ${
        isActions
          ? "border-[var(--border-secondary)] bg-[var(--bg-tertiary)]"
          : "border-dashed border-[var(--border-secondary)] bg-transparent"
      }${className ? ` ${className}` : ""}`}
    >
      <span
        id={labelId}
        data-testid={labelTestId ?? (testId ? `${testId}-label` : undefined)}
        // Text pinned to the FIRST row (26 px = min-h-7 minus borders), so a
        // group wrapping onto several rows keeps its label beside its first item.
        className={`toolbar-group-label flex-shrink-0 inline-flex items-start leading-[26px] px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] rounded-l-lg ${
          isActions ? "bg-[var(--bg-surface)] border-r border-[var(--border-secondary)]" : ""
        }`}
      >
        {label}
      </span>
      <Content
        {...contentProps}
        data-group-content=""
        className={`toolbar-group-content m-0 min-w-0 border-0 p-0 px-0.5 flex flex-wrap items-center gap-y-0.5 [&>button]:min-h-6 [&>button]:min-w-6 [&>a]:min-h-6 ${
          isActions ? "[&>*+*]:border-l [&>*+*]:border-[var(--border-subtle)]" : "gap-x-1"
        }`}
      >
        {children}
      </Content>
    </div>
  );
}

/**
 * Visual primitive for a `composer-context-group` contribution. Same signature
 * as before; now delegates to `ToolbarGroup` with the read-only `info`
 * variant, so plugin groups become named `role="group"` regions that match
 * the host groups. Plugins need no code change.
 * See change: redesign-composer-session-strip (D1).
 */
export function ComposerContextGroup({
  label,
  children,
  testId,
}: {
  label: React.ReactNode;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <ToolbarGroup label={label} variant="info" testId={testId}>
      {children}
    </ToolbarGroup>
  );
}

export function AnchoredPopoverSlot({
  anchorEl,
  onDismiss,
}: {
  anchorEl: HTMLElement;
  onDismiss: () => void;
}) {
  useSlotClaimsVersion(); // re-read claims after a runtime plugin registers (bump) — before any registry-null return
  const registry = useSlotRegistryOrNull();
  if (!registry) return null;
  const claims = registry.getClaims("anchored-popover");
  if (!claims.length) return null;
  // one-at-a-time: render the first claim only
  const claim = claims[0];
  return renderClaim(claim as Parameters<typeof renderClaim>[0], "anchored-popover", {
    anchorEl,
    onDismiss,
  });
}

export function CommandRouteSlot({
  command,
  session,
  routeParams,
  onClose,
}: {
  command: string;
  session: DashboardSession;
  routeParams: Record<string, string>;
  onClose: () => void;
}) {
  useSlotClaimsVersion(); // re-read claims after a runtime plugin registers (bump) — before any registry-null return
  const registry = useSlotRegistryOrNull();
  if (!registry) return null;
  const allClaims = registry.getClaims("command-route");
  const claims = allClaims.filter(c => c.command === command);
  if (!claims.length) return null;
  const claim = claims[0];
  return renderClaim(claim as Parameters<typeof renderClaim>[0], "command-route", {
    session,
    routeParams,
    onClose,
  });
}

/**
 * Inert since `plugin-settings-pages`.
 *
 * `settings-section` contributions render exclusively on their owning plugin's
 * page (`/settings/plugins/<id>`) via `SettingsSectionByPluginSlot`. Two live
 * render paths was the bug this change removes, so this consumer emits nothing
 * for any `tab`. Kept as an exported no-op only so an out-of-tree import does
 * not hard-fail at module load. See change: plugin-settings-pages (design D3).
 */
export function SettingsSectionSlot(_props: { tab?: string }): null {
  return null;
}

/**
 * Render every `settings-section` contribution that belongs to a single plugin
 * id, irrespective of the claim's `tab` field. This is the ONLY render path for
 * the slot: the host mounts it inside `PluginSettingsPage`'s chrome.
 *
 * Consumes BOTH forms, per the canonical dual-source contract:
 * - refs claims, ordered by the registry comparator (ascending `priority`,
 *   tie-broken by `pluginId.localeCompare`);
 * - intent broadcasts (which carry no priority), rendered after every claim in
 *   store order.
 *
 * Intents are filtered against the enabled set here because the registry's own
 * filter covers claims only — without this, a plugin disabled while its page is
 * open would keep an intent-rendered body mounted (design D6, D7, D8).
 *
 * See change: add-plugin-activation-ui, plugin-settings-pages.
 */
export function SettingsSectionByPluginSlot({ pluginId }: { pluginId: string }) {
  useSlotClaimsVersion(); // re-read claims after a runtime plugin registers (bump) — before any registry-null return
  const registry = useSlotRegistryOrNull();
  const allIntents = useSlotIntents("settings-section", null);
  const claims = registry
    ? registry.getClaims("settings-section").filter((c) => c.pluginId === pluginId)
    : [];
  const enabled = registry ? registry.isPluginEnabled(pluginId) : false;
  const intent = enabled ? allIntents.get(pluginId) : undefined;
  if (!claims.length && !intent) return null;
  return (
    <>
      {claims.map((c) =>
        renderClaim(c as Parameters<typeof renderClaim>[0], "settings-section", {}),
      )}
      {intent ? renderIntent(pluginId, "settings-section", intent, null) : null}
    </>
  );
}

/**
 * Optional payload fields a `tool-renderer` plugin may consume, mirroring the
 * built-in `ToolRendererProps`. Required core (`toolName`/`toolInput`/
 * `sessionId`) stays separate so existing claims keep compiling.
 * See change: wire-tool-renderer-slot.
 */
interface ToolRendererExtraProps {
  status?: "running" | "complete" | "error";
  result?: string;
  toolDetails?: Record<string, unknown>;
  images?: unknown[];
  context?: unknown;
  startedAt?: number;
}

export function ToolRendererSlot({
  toolName,
  toolInput,
  sessionId,
  FallbackComponent,
  ...extra
}: {
  toolName: string;
  toolInput: Record<string, unknown>;
  sessionId: string;
  FallbackComponent?: React.ComponentType<{
    toolName: string;
    toolInput: Record<string, unknown>;
    sessionId: string;
  } & ToolRendererExtraProps>;
} & ToolRendererExtraProps) {
  useSlotClaimsVersion(); // re-read claims after a runtime plugin registers (bump) — before any registry-null return
  const registry = useSlotRegistryOrNull();
  if (!registry) return null;
  const claims = forToolName(registry.getClaims("tool-renderer"), toolName);
  if (!claims.length) {
    return FallbackComponent ? (
      <FallbackComponent toolName={toolName} toolInput={toolInput} sessionId={sessionId} {...extra} />
    ) : null;
  }
  const claim = claims[0];
  return renderClaim(claim as Parameters<typeof renderClaim>[0], "tool-renderer", {
    toolName,
    toolInput,
    sessionId,
    ...extra,
  });
}

/**
 * Plugin-scoped slot the automation plugin owns for per-action payload editors
 * (other plugins claim it with `config.actionId`). See change:
 * decouple-automation-plugin-core-hooks.
 */
const AUTOMATION_ACTION_EDITOR_SLOT = "plugin:automation:action-editor" as const;

/**
 * Render the first `plugin:automation:action-editor` claim whose `config.actionId`
 * matches `actionId`. Used by the inline automation editor to host a plugin-
 * contributed payload editor (e.g. flows-plugin's input-wiring form) for a
 * specific action id, additively below the generic `ActionPayloadForm`.
 *
 * Renders nothing when no claim targets the action id (the dialog then shows
 * only the generic form). The contributed component receives the current
 * `payload`, an `onChange(payload)` callback, and the run `cwd`.
 *
 * See change: wire-flow-inputs-in-automation.
 */
export function AutomationActionEditorSlot({
  actionId,
  payload,
  onChange,
  cwd,
}: {
  actionId: string;
  payload: Record<string, unknown>;
  onChange: (payload: Record<string, unknown>) => void;
  cwd?: string;
}) {
  useSlotClaimsVersion(); // re-read claims after a runtime plugin registers (bump) — before any registry-null return
  const registry = useSlotRegistryOrNull();
  if (!registry) return null;
  const claims = forActionId(registry.getClaims(AUTOMATION_ACTION_EDITOR_SLOT), actionId);
  if (!claims.length) return null;
  const claim = claims[0];
  return renderClaim(claim as Parameters<typeof renderClaim>[0], AUTOMATION_ACTION_EDITOR_SLOT, {
    payload,
    onChange,
    cwd,
  });
}

/**
 * `resource-page-section` — plugin sections above the resource grid on the
 * folder + global resource pages. A claim with `resourceType` renders only on
 * that page; one without renders on every resource page. Priority-ordered by
 * the registry; each claim isolated by `SlotErrorBoundary`. `cwd` is passed
 * only on the folder surface. Renders nothing when unclaimed.
 * See change: add-skill-atlas-screen.
 */
export function ResourcePageSectionSlot({
  resourceType,
  scope,
  cwd,
}: {
  resourceType: "skill" | "agent" | "extension" | "prompt" | "theme";
  scope: "folder" | "global";
  cwd?: string;
}) {
  useSlotClaimsVersion();
  const registry = useSlotRegistryOrNull();
  if (!registry) return null;
  const claims = registry
    .getClaims("resource-page-section")
    .filter((c) => !c.resourceType || c.resourceType === resourceType);
  if (!claims.length) return null;
  const props = scope === "folder" && cwd ? { resourceType, scope, cwd } : { resourceType, scope: "global" as const };
  return (
    <>
      {claims.map((c) =>
        renderClaim(c as Parameters<typeof renderClaim>[0], "resource-page-section", props),
      )}
    </>
  );
}

/**
 * `folder-settings-page` claims of the enabled plugins, A–Z by label (then plugin id) — the Folder
 * settings rail group "Add-on settings". Re-evaluates on a claims-version bump.
 * See change: redesign-kb-folder-page-and-stale-resolver.
 */
export function useFolderSettingsPages(): ClaimEntry[] {
  const version = useSlotClaimsVersion();
  const registry = useSlotRegistryOrNull();
  return useMemo(
    () =>
      registry
        ? [...registry.getClaims("folder-settings-page")].sort(
            (a, b) => (a.label ?? "").localeCompare(b.label ?? "") || a.pluginId.localeCompare(b.pluginId),
          )
        : [],
    [registry, version],
  );
}

/**
 * `folder-settings-page` — the page body of ONE plugin's claim, inside the host frame's
 * `FolderSettingsPageProvider` (draft sources file under `addon/<pluginId>`). Renders nothing when the
 * plugin has no (enabled) claim; the component receives `{ cwd }` and is isolated by `SlotErrorBoundary`.
 * See change: redesign-kb-folder-page-and-stale-resolver.
 */
export function FolderSettingsPageSlot({ pluginId, cwd }: { pluginId: string; cwd: string }) {
  useSlotClaimsVersion();
  const registry = useSlotRegistryOrNull();
  const claim = registry?.getClaims("folder-settings-page").find((c) => c.pluginId === pluginId);
  if (!claim) return null;
  return (
    <FolderSettingsPageProvider pluginId={pluginId}>
      {renderClaim(claim as Parameters<typeof renderClaim>[0], "folder-settings-page", { cwd })}
    </FolderSettingsPageProvider>
  );
}

/** The rail badge (`badgeComponent`, props `{ cwd }`) of one plugin's `folder-settings-page` claim; null without one. */
export function FolderSettingsPageBadgeSlot({ pluginId, cwd }: { pluginId: string; cwd: string }) {
  useSlotClaimsVersion();
  const registry = useSlotRegistryOrNull();
  const claim = registry?.getClaims("folder-settings-page").find((c) => c.pluginId === pluginId);
  if (!claim?.BadgeComponent) return null;
  const Badge = claim.BadgeComponent;
  return (
    <SlotErrorBoundary key={`${pluginId}:folder-settings-page:badge`} pluginId={pluginId} slotId="folder-settings-page">
      <CurrentPluginLayer pluginId={pluginId}>
        <Badge cwd={cwd} />
      </CurrentPluginLayer>
    </SlotErrorBoundary>
  );
}

/**
 * `shell-headless` — always-mounted, zero-UI claims (plugin-wide hooks such as
 * message subscriptions). Mounted once by the shell; renders no wrapper element
 * and no intents. Re-evaluates on a claims-version bump so enabling/disabling a
 * plugin at runtime mounts/unmounts its claim. Each claim is isolated by
 * `SlotErrorBoundary`. See change: fix-empty-status-subcard.
 */
export function ShellHeadlessSlot() {
  useSlotClaimsVersion(); // BEFORE the registry-null guard: stable hook order
  const registry = useSlotRegistryOrNull();
  if (!registry) return null;
  const claims = registry.getClaims("shell-headless");
  if (!claims.length) return null;
  return (
    <>
      {claims.map((c) => renderClaim(c as Parameters<typeof renderClaim>[0], "shell-headless", {}))}
    </>
  );
}

/**
 * `app-bar-status` — machine-wide plugin chips in the sidebar app bar. Registry
 * claims only (intents are scoped to a session or folder; this slot has neither),
 * ordered by priority then plugin id. Renders no wrapper element, so nothing is
 * left behind when every claim renders null. See change: add-app-bar-status-slot.
 */
export function AppBarStatusSlot() {
  useSlotClaimsVersion(); // BEFORE the registry-null guard: stable hook order
  const registry = useSlotRegistryOrNull();
  if (!registry) return null;
  return (
    <>
      {registry.getClaims("app-bar-status").map((c) => renderClaim(c as Parameters<typeof renderClaim>[0], "app-bar-status", {}))}
    </>
  );
}

/**
 * Returns `true` when at least one `plugin:automation:action-editor` claim targets
 * `actionId`. Lets the dialog decide render/submit paths without mounting the
 * editor. See change: wire-flow-inputs-in-automation.
 */
export function useHasAutomationActionEditor(actionId: string): boolean {
  useSlotClaimsVersion(); // re-read claims after a runtime plugin registers (bump) — before any registry-null return
  const registry = useSlotRegistryOrNull();
  if (!registry) return false;
  return forActionId(registry.getClaims(AUTOMATION_ACTION_EDITOR_SLOT), actionId).length > 0;
}

// ── shell-overlay-route ───────────────────────────────────────────────────────
//
// Plugin-owned full-screen URL routes mounted at the top of the shell’s
// dispatch chain (desktop + mobile). Each claim ships a wouter path via
// `config.path` and a React component. The first matching claim wins.
//
// See change: add-flow-agent-popout.

interface ShellOverlayRouteClaim {
  pluginId: string;
  /** First-class path field (preferred). See change: fix-flows-plugin-polish. */
  path?: string;
  /** First-class session-param field (preferred). Defaults to "sid". */
  sessionParam?: string;
  /** Back-action depth (1 = detail, 2 = overlay). See change: fix-plugin-and-scoped-back-navigation. */
  depth?: 1 | 2;
  /** Back-action parent path pattern for depth-2 routes. See change: fix-plugin-and-scoped-back-navigation. */
  parentPath?: string;
  /** Container selection: route-backed dialog (default) or full-viewport page.
   *  First-class only — unlike `path`/`sessionParam` there are no legacy
   *  manifests carrying it under `config`. See change: add-route-backed-overlay-dialogs. */
  presentation?: "page" | "dialog" | "content";
  /** Legacy fallback: some older manifests put `path` / `sessionParam` under `config`. */
  config?: Record<string, unknown>;
  Component?: React.ComponentType<Record<string, unknown>>;
}

function overlayPath(c: ShellOverlayRouteClaim): string | null {
  if (typeof c.path === "string") return c.path;
  const p = c.config?.path;
  return typeof p === "string" ? p : null;
}

function overlaySessionParam(c: ShellOverlayRouteClaim): string {
  if (typeof c.sessionParam === "string" && c.sessionParam.length > 0) return c.sessionParam;
  const sp = c.config?.sessionParam;
  return typeof sp === "string" && sp.length > 0 ? sp : "sid";
}

/**
 * Render the first `shell-overlay-route` claim whose path matches the
 * current URL. Returns `null` when no claim matches.
 *
 * Mounted by App.tsx at the top of the desktop overlay switch and inside
 * `MobileShell.detailPanel`. The shell falls through to its own rendering
 * when this returns null.
 */

export function ShellOverlayRouteSlot({
  onBack,
  registry: registryProp,
}: {
  onBack: () => void;
  /** Optional registry override. Same fallback rules as `useShellOverlayRouteMatched`: when omitted, falls back to `useSlotRegistryOrNull()`. */
  registry?: SlotRegistry | null;
  /**
   * Container for claims whose effective `presentation` is `"dialog"`.
   * When omitted, every claim renders in the page container — so a host that
   * has not opted in behaves exactly as it did before this change.
   */
}) {
  useSlotClaimsVersion(); // re-read claims after a runtime plugin registers (bump) — before any registry-null return
  const ctxRegistry = useSlotRegistryOrNull();
  const effective = registryProp ?? ctxRegistry;
  const claims = (effective?.getClaims("shell-overlay-route") ?? []) as ShellOverlayRouteClaim[];
  // Each ShellOverlayRouteProbe is a separate component — one useRoute call
  // per claim. The first probe whose route matches reports up via
  // `onMatched`. We render at most one match (first-wins).
  return (
    <ShellOverlayRouteSwitch claims={claims} onBack={onBack} />
  );
}

/**
 * Companion hook: returns `true` when any registered `shell-overlay-route`
 * claim’s path matches the current URL. Replaces hand-wired `||`-chains
 * of `useRoute` flags in the shell.
 */
/**
 * Synchronous match against `shell-overlay-route` claims.
 *
 * **Important**: this hook is callable from inside `App.tsx` BEFORE the
 * `<PluginContextProvider>` is mounted (App is the parent of the provider).
 * It therefore accepts the registry as an optional argument; when not
 * provided it falls back to `useSlotRegistryOrNull()` (works only when
 * called from inside the provider).
 *
 * The shell typically passes `_pluginRegistry` (the module-level
 * SlotRegistry created in `App.tsx`) so the hook resolves even when
 * called outside the provider tree.
 *
 * See change: fix-flows-plugin-polish (hook-outside-provider fix).
 */
export function useShellOverlayRouteMatched(registry?: SlotRegistry | null): boolean {
  useSlotClaimsVersion(); // re-read claims after a runtime plugin registers (bump) — before any registry-null return
  const ctxRegistry = useSlotRegistryOrNull();
  const effective = registry ?? ctxRegistry;
  const claims = (effective?.getClaims("shell-overlay-route") ?? []) as ShellOverlayRouteClaim[];
  const [location] = useLocation();
  let matched = false;
  for (const c of claims) {
    const path = overlayPath(c);
    if (!path) continue;
    if (matchWouterPattern(path, location)) {
      matched = true;
      break;
    }
  }
  return matched;
}

/**
 * Effective `presentation` of the matched `shell-overlay-route` claim, or
 * `null` when none matches.
 *
 * The shell needs this in `App.tsx`'s body — BEFORE it renders — to pick the
 * mobile layout: a `"page"` claim renders full-viewport OUTSIDE the
 * `MobileShell` detail panel, while a `"dialog"` claim renders inside it at its
 * declared depth (D3a). Same registry-argument rules as
 * `useShellOverlayRouteMatched`.
 *
 * **Known caveat (D2a):** this shares `matchWouterPattern` with
 * `useShellOverlayRouteMatched`, which supports `:param` but not wouter's regex
 * segments, whereas the in-slot probes use the real `useRoute`. For a claim
 * using a regex segment the two could disagree, giving page layout with a
 * dialog container or vice versa. No bundled claim uses one today; fixing the
 * divergence means routing both through the router's own parser and is
 * deliberately out of this change's scope.
 *
 * See change: add-route-backed-overlay-dialogs.
 */
export function useShellOverlayRoutePresentation(
  registry?: SlotRegistry | null,
): "page" | "dialog" | "content" | null {
  useSlotClaimsVersion(); // re-read claims after a runtime plugin registers (bump) — before any registry-null return
  const ctxRegistry = useSlotRegistryOrNull();
  const effective = registry ?? ctxRegistry;
  const claims = (effective?.getClaims("shell-overlay-route") ?? []) as ShellOverlayRouteClaim[];
  const [location] = useLocation();
  for (const c of claims) {
    const path = overlayPath(c);
    if (!path) continue;
    if (matchWouterPattern(path, location)) return c.presentation ?? "dialog";
  }
  return null;
}

/**
 * Declared `depth` of the matched `shell-overlay-route` claim, or `null` when
 * no claim matches or the matched claim declares none. The shell passes it to
 * `getMobileDepth` for `presentation: "content"` claims, whose declared depth
 * overrides the overlay depth 2. Same registry-argument rules and the same
 * shared matcher as `useShellOverlayRoutePresentation`.
 *
 * See change: add-plugin-app-host.
 */
export function useShellOverlayRouteDepth(registry?: SlotRegistry | null): 1 | 2 | null {
  useSlotClaimsVersion(); // re-read claims after a runtime plugin registers (bump) — before any registry-null return
  const ctxRegistry = useSlotRegistryOrNull();
  const effective = registry ?? ctxRegistry;
  const claims = (effective?.getClaims("shell-overlay-route") ?? []) as ShellOverlayRouteClaim[];
  const [location] = useLocation();
  for (const c of claims) {
    const path = overlayPath(c);
    if (!path) continue;
    if (matchWouterPattern(path, location)) return c.depth ?? null;
  }
  return null;
}

// ── Internal helpers (one useRoute call per claim via per-claim component) ───

/**
 * Mini wouter-pattern matcher for `useShellOverlayRouteMatched`. Supports
 * the same `:param` syntax wouter uses (no regex parts). Returns true on
 * exact match.
 */
function matchWouterPattern(pattern: string, location: string): boolean {
  return matchWouterPatternWithParams(pattern, location) !== null;
}

/**
 * Same as `matchWouterPattern` but returns the captured `:param` values
 * as `{param: decoded-value}` on match, `null` on miss. Used for the
 * synchronous first-render path so the slot consumer doesn't have to
 * wait for `<ShellOverlayRouteProbe>`'s useEffect to fire.
 *
 * The ONE shared matcher for the matched hook, the presentation hook and the
 * sync params path. A pattern ending in the literal optional wildcard `/*?`
 * matches its base and any deeper path; the rest is exposed (raw, like
 * wouter's `useRoute`) as `params["*"]`, normalised to `""` at the base.
 * See change: add-plugin-app-host.
 */
function matchWouterPatternWithParams(
  pattern: string,
  location: string,
): Record<string, string> | null {
  const wildcard = pattern.endsWith("/*?");
  const base = wildcard ? pattern.slice(0, -3) : pattern;
  const patternParts = base.split("/").filter(Boolean);
  const locParts = location.split("/").filter(Boolean);
  if (wildcard ? locParts.length < patternParts.length : patternParts.length !== locParts.length) {
    return null;
  }
  const params: Record<string, string> = {};
  for (let i = 0; i < patternParts.length; i++) {
    const p = patternParts[i]!;
    const l = locParts[i]!;
    if (p.startsWith(":")) {
      try {
        params[p.slice(1)] = decodeURIComponent(l);
      } catch {
        params[p.slice(1)] = l;
      }
      continue;
    }
    if (p !== l) return null;
  }
  if (wildcard) params["*"] = locParts.slice(patternParts.length).join("/");
  return params;
}

/** Normalise wouter probe params for an optional trailing wildcard: an absent
 *  capture (`undefined`) becomes `""`, matching the shared matcher. */
function normaliseWildcardParams(
  path: string | null,
  params: Record<string, string> | null | undefined,
): Record<string, string> {
  const out = { ...(params ?? {}) };
  if (path?.endsWith("/*?") && out["*"] === undefined) out["*"] = "";
  return out;
}

/**
 * Owns the "which claim is matched" state. Renders one probe per claim;
 * each probe reports its own match state up. The first reported match
 * wins; later matches are ignored.
 */
function ShellOverlayRouteSwitch({
  claims,
  onBack,
}: {
  claims: ShellOverlayRouteClaim[];
  onBack: () => void;
}) {
  // Compute the first-match synchronously so the first render already has
  // the right claim mounted (no empty flicker). Probes still update the
  // state on subsequent renders when the URL changes.
  const [location] = useLocation();
  const initialMatch = (() => {
    for (let i = 0; i < claims.length; i++) {
      const path = overlayPath(claims[i]!);
      if (!path) continue;
      const params = matchWouterPatternWithParams(path, location);
      if (params) return { index: i, params };
    }
    return null;
  })();
  const [matchedClaimIndex, setMatchedClaimIndex] = useState<number | null>(
    initialMatch?.index ?? null,
  );
  const [matchedParams, setMatchedParams] = useState<Record<string, string>>(
    initialMatch?.params ?? {},
  );
  if (typeof import.meta !== "undefined" && (import.meta as { env?: { DEV?: boolean } }).env?.DEV) {
    // eslint-disable-next-line no-console
    console.debug(
      "[shell-overlay-route] switch render",
      {
        location,
        claimCount: claims.length,
        claimPaths: claims.map((c) => overlayPath(c)),
        initialMatchIndex: initialMatch?.index ?? null,
        currentMatchedIndex: matchedClaimIndex,
      },
    );
  }

  const reportMatch = useCallback(
    (index: number, params: Record<string, string>) => {
      setMatchedClaimIndex((prev) => {
        // First-wins, but smallest index wins on simultaneous reports.
        if (prev === null || index < prev) {
          setMatchedParams(params);
          return index;
        }
        return prev;
      });
    },
    [],
  );
  const reportUnmatch = useCallback((index: number) => {
    setMatchedClaimIndex((prev) => (prev === index ? null : prev));
  }, []);

  const probes = claims.map((c, i) => (
    <ShellOverlayRouteProbe
      key={`${c.pluginId}:${i}`}
      claimIndex={i}
      path={overlayPath(c)}
      onMatch={reportMatch}
      onUnmatch={reportUnmatch}
    />
  ));

  // Params are re-derived from the CURRENT location through the shared matcher
  // (decoded, `*` normalised), so navigation inside the same claim — a new
  // `/*?` sub-route or `:param` value — reaches the component. The probe only
  // reports a claim-index CHANGE. See change: add-plugin-app-host.
  const matchedPath = matchedClaimIndex !== null ? overlayPath(claims[matchedClaimIndex]!) : null;
  const liveParams = React.useMemo(
    () => (matchedPath ? matchWouterPatternWithParams(matchedPath, location) : null),
    [matchedPath, location],
  );

  if (matchedClaimIndex === null) return <>{probes}</>;
  const claim = claims[matchedClaimIndex]!;

  // The height-propagation wrapper is part of the claim's contract, so it is
  // identical under BOTH containers — a claim that sizes itself against a flex
  // parent renders the same either way (task 4.2).
  const body = (
    <div className="flex-1 min-h-0 relative">
      <ShellOverlayRouteRender
        claim={claim}
        params={liveParams ?? matchedParams}
        onBack={onBack}
      />
    </div>
  );

  // The slot renders the claim body only. `presentation` is consumed by the
  // HOST via `useShellOverlayRoutePresentation`, which lifts a dialog claim out
  // of the content region entirely — the underlay has to cover the viewport, so
  // it cannot be wrapped from in here. An earlier draft injected a container
  // through this component; that seam could not position the underlay and was
  // removed. See design D2a.
  return (
    <>
      {probes}
      {body}
    </>
  );
}

function ShellOverlayRouteProbe({
  claimIndex,
  path,
  onMatch,
  onUnmatch,
}: {
  claimIndex: number;
  path: string | null;
  onMatch: (index: number, params: Record<string, string>) => void;
  onUnmatch: (index: number) => void;
}) {
  // useRoute is called exactly once per probe component instance — hook
  // order is stable per probe across renders.
  const [matched, params] = useRoute(path ?? "/__shell_overlay_no_match__");
  React.useEffect(() => {
    if (matched) onMatch(claimIndex, normaliseWildcardParams(path, params as Record<string, string>));
    else onUnmatch(claimIndex);
  }, [matched, params, path, claimIndex, onMatch, onUnmatch]);
  return null;
}

function ShellOverlayRouteRender({
  claim,
  params,
  onBack,
}: {
  claim: ShellOverlayRouteClaim;
  params: Record<string, string>;
  onBack: () => void;
}) {
  const sessionParam = overlaySessionParam(claim);
  const sessionId = params[sessionParam];
  const session = useShellSessionOrNull(sessionId ?? "");
  // Decoded folder next to the deprecated `params.encodedCwd`, so a claim never
  // re-implements the folder codec. See change: decouple-plugins-from-core (D6).
  const cwd = params.encodedCwd ? (decodeFolderPath(params.encodedCwd) ?? undefined) : undefined;
  // `renderClaim` carries the Suspense boundary. The skeleton keeps the
  // top-bar shape while a lazy claim chunk loads — a "content" claim usually
  // exports a `React.lazy` route component (add-plugin-app-host D8); a
  // manifest-`module` claim suspends the same way (lazy-plugin-claim-modules).
  // A failed / missing claim is never a blank overlay: show a visible panel
  // (naming the plugin, with Back) instead of `null`. The loading state keeps
  // the skeleton. See change: fix-ui-status-indicators (D3).
  const errorPanel = <OverlayClaimError pluginId={claim.pluginId} onBack={onBack} />;
  const rendered = claim.Component
    ? renderClaim(
        claim as Parameters<typeof renderClaim>[0],
        "shell-overlay-route",
        { params, cwd, session, onBack },
        <ContentClaimSkeleton />,
        errorPanel,
      )
    : errorPanel;
  return <div className="absolute inset-0 flex flex-col overflow-hidden">{rendered}</div>;
}

/** Visible failure for an overlay claim that has no component, failed to load or threw. */
function OverlayClaimError({ pluginId, onBack }: { pluginId: string; onBack: () => void }) {
  const t = useRuntimeT();
  return (
    <div className="flex flex-col h-full" data-testid="overlay-claim-error" role="alert">
      <div className="shrink-0 flex items-center gap-3 px-3 py-2 border-b border-[var(--border-secondary)]">
        <button
          type="button"
          data-testid="overlay-claim-error-back"
          onClick={onBack}
          className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          {t("common.back22", undefined, "← Back")}
        </button>
      </div>
      <div className="p-4 text-sm text-[var(--text-secondary)]">
        {t("overlayClaim.failed", { plugin: pluginId }, "This panel could not be loaded ({plugin}). Reload the page to try again.")}
      </div>
    </div>
  );
}

function ContentClaimSkeleton() {
  return (
    <div className="flex flex-col h-full" data-testid="content-claim-loading" aria-busy="true">
      <div className="h-12 shrink-0 border-b border-[var(--border-secondary)]" />
      <div className="flex-1" />
    </div>
  );
}
