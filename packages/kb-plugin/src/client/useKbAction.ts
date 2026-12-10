/**
 * `useKbAction(cwd)` — the ONE state-varying KB action of a folder, shared by every surface that renders it
 * (the sidebar folder-menu item, the worktree-card sibling control, the Knowledge base page's Index row).
 *
 * Extracted from `FolderKbSection` so the page and the slot derive the same section state and the same
 * Pin folder / Folder missing / Configure sources / Retry / indexing… / Index now / Reindex now action from
 * the ONE shared per-folder stats snapshot (`useKbStats`).
 *
 * Section precedence (design D3, D11): `denied` (sub-state `pinning`) > `missing` > client-side error
 * (`reindexError` / poll `error`) > optimistic `pending` (renders as `indexing`) > the stats-only
 * {@link deriveKbRowState}. Zero configured sources overrides the action with `configure`, never a reindex
 * that can only 409 (not even `error`'s Retry).
 *
 * See change: kb-denied-folder-pin-state; fix-kb-card-refresh-and-shared-stats;
 * redesign-kb-folder-page-and-stale-resolver (design D2, D3).
 */
import { usePluginSend, useShellConnectionStatus, useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiDatabaseRefreshOutline, mdiPinOutline } from "@mdi/js";
import { useCallback } from "react";
import { useLocation } from "wouter";
import type { KbStats } from "../shared/kb-plugin-types.js";
import { kbSettingsUrl } from "./kb-api.js";
import { useKbStats } from "./useKbStats.js";

type RowState = "missing" | "error" | "indexing" | "no-sources" | "not-indexed" | "stale" | "populated";

/** Ordered stats-only derivation (design §5, D11). `denied`/`pinning` and the client-side error channels are
 *  layered on top by {@link deriveSectionState}. An absent `folderMissing` / `sourceCount` (older server)
 *  never yields `missing` / `no-sources`. */
export function deriveKbRowState(stats: KbStats | null): RowState | "loading" {
  if (!stats) return "loading";
  if (stats.folderMissing === true) return "missing";
  if (stats.jobStatus === "error") return "error";
  if (stats.indexing) return "indexing";
  if (stats.sourceCount === 0 && stats.chunks === 0) return "no-sources";
  if (!stats.indexed) return "not-indexed";
  if (stats.staleCount > 0) return "stale";
  return "populated";
}

export type KbSectionState = RowState | "loading" | "denied" | "pinning";
type T = ReturnType<typeof useT>;

function deriveSectionState(i: {
  denied: boolean;
  pinPending: boolean;
  clientError: string | null;
  pending: boolean;
  stats: KbStats | null;
}): KbSectionState {
  if (i.denied) return i.pinPending ? "pinning" : "denied";
  if (i.stats?.folderMissing === true) return "missing";
  if (i.clientError != null) return "error";
  if (i.pending) return "indexing";
  return deriveKbRowState(i.stats);
}

/** The ONE KB action, by kind. */
export type KbActionKind = "pin" | "missing" | "configure" | "retry" | "busy" | "index" | "reindex";

function actionKindFor(state: KbSectionState, busy: boolean, sourceCount: number | undefined): KbActionKind {
  if (state === "denied" || state === "pinning") return "pin";
  if (state === "missing") return "missing";
  if (!busy && sourceCount === 0) return "configure";
  if (state === "error") return "retry";
  if (state === "indexing") return "busy";
  if (state === "not-indexed") return "index";
  return "reindex";
}

const ACTION_LABEL: Record<KbActionKind, (t: T) => string> = {
  pin: (t) => t("pinFolder", undefined, "Pin folder"),
  missing: (t) => t("folderMissingAction", undefined, "Folder missing"),
  configure: (t) => t("configureSources", undefined, "Configure sources"),
  retry: (t) => t("retry", undefined, "Retry"),
  busy: (t) => t("labelIndexingShort", undefined, "indexing\u2026"),
  index: (t) => t("indexNow", undefined, "Index now"),
  reindex: (t) => t("titleReindexNow", undefined, "Reindex now"),
};

/** Presentation of the ONE action. Pin is gated on the connection (a send before `connected` is dropped);
 *  `busy` is the reindex double-submit window. */
function actionView(
  kind: KbActionKind,
  i: { stale: boolean; staleCount: number; busy: boolean; pinPending: boolean; connected: boolean },
  t: T,
): { label: string; badge: string | undefined; disabled: boolean; icon: string; offline: boolean } {
  const pin = kind === "pin";
  const offline = pin && !i.connected;
  let badge: string | undefined;
  if (offline) badge = t("labelOffline", undefined, "offline");
  else if (i.stale) badge = t("labelStale", { count: i.staleCount }, `${i.staleCount} stale`);
  return {
    label: ACTION_LABEL[kind](t),
    badge,
    disabled: pin ? i.pinPending || !i.connected : kind === "missing" || i.busy,
    icon: pin ? mdiPinOutline : mdiDatabaseRefreshOutline,
    offline,
  };
}

export interface KbAction {
  stats: KbStats | null;
  /** Full section state (precedence above). */
  state: KbSectionState;
  /** Folder-wide client error (`reindexError ?? poll error`), already folded into `state`. */
  clientError: string | null;
  /** Pending OR polled indexing: the disabled window of the action. */
  busy: boolean;
  /** Stats still loading for the first time (initial or revalidate fetch in flight). */
  loading: boolean;
  pinPending: boolean;
  kind: KbActionKind;
  label: string;
  /** `N stale` / `offline` context for the folder-menu item. */
  badge: string | undefined;
  disabled: boolean;
  icon: string;
  /** Pin while the shell socket is down. */
  offline: boolean;
  /** `caution` only for the actions that (re)build or retry the index. */
  tone: "caution" | undefined;
  /** Run the action (no-op while disabled). */
  run: () => void;
  refetch: () => void;
  /** Surface-specific reindex failure/outage text (`kb-settings-error` precedence). */
  reindexError: string | null;
  statsError: string | null;
}

/**
 * @param opts.onConfigure what "Configure sources" does on this surface (default: open the folder's
 *   Knowledge base page; the page itself opens its Add source dialog instead).
 */
export function useKbAction(cwd: string | null | undefined, opts: { onConfigure?: () => void } = {}): KbAction {
  const t = useT();
  const [, navigate] = useLocation();
  const { stats, loading, reindex, refetch, reindexError, error, pending, denied, pinPending, beginPinWait } = useKbStats(cwd);
  const send = usePluginSend();
  const connected = useShellConnectionStatus() === "connected";

  const clientError = reindexError ?? error ?? null;
  const state = deriveSectionState({ denied, pinPending, clientError, pending, stats });
  // `busy` (pending OR polled indexing) is the disabled window, so the optimistic pending span keeps the
  // double-submit guard.
  const busy = pending || stats?.indexing === true;
  const kind = actionKindFor(state, busy, stats?.sourceCount);
  const view = actionView(kind, { stale: state === "stale", staleCount: stats?.staleCount ?? 0, busy, pinPending, connected }, t);

  const { onConfigure } = opts;
  // Pin: fire-and-forget WS verb (dropped unless connected, hence the gate), then a bounded wait for the
  // `pinned_dirs_updated` refetch (design D4, D5).
  const run = useCallback(() => {
    if (view.disabled || !cwd) return;
    if (kind === "pin") {
      void Promise.resolve(send({ type: "pin_directory", path: cwd })).catch(() => {});
      beginPinWait();
    } else if (kind === "configure") {
      if (onConfigure) onConfigure();
      else navigate(kbSettingsUrl(cwd));
    } else reindex();
  }, [view.disabled, cwd, kind, send, beginPinWait, navigate, reindex, onConfigure]);

  return {
    stats,
    state,
    clientError,
    busy,
    loading,
    pinPending,
    kind,
    ...view,
    tone: kind === "index" || kind === "reindex" || kind === "retry" ? "caution" : undefined,
    run,
    refetch,
    reindexError,
    statsError: error,
  };
}
