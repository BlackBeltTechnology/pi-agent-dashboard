/**
 * CardSectionsContext — the server-authoritative session-card section
 * visibility snapshot (`card_sections_updated`, kept in App state by
 * `useMessageHandler`) plus the send/toast sinks the legend menu and the
 * settings pages write through.
 *
 * Absent provider / empty snapshot → every section visible (today's cards).
 * See change: configurable-session-card-sections (design D5, D8).
 */
import type { PluginSectionVisibility } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { BrowserToServerMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import {
  type CardSectionPrefs,
  cardSectionFolderKey,
  type FocusProfile,
  type FolderListMode,
  folderKeyForSession,
  getFolderOverride,
  getGlobalValue,
  isPluginSectionFocusDecided,
  isPluginSectionVisible,
  type PluginSectionKind,
  resolveCardSectionVisible,
} from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import type React from "react";
import { createContext, useContext, useMemo } from "react";
import type { ToastAction, ToastVariant } from "../../components/primitives/Toast.js";
import { t as i18nT } from "../i18n/i18n.js";

export interface CardSectionsContextValue {
  prefs: CardSectionPrefs;
  /** `false` until the server's first snapshot arrived; absent = loaded. */
  loaded?: boolean;
  send?: (msg: BrowserToServerMessage) => void;
  /** Live socket present. `false` during a reconnect gap disables writes; absent = assume connected. */
  connected?: boolean;
  showToast?: (text: string, variant?: ToastVariant, opts?: { action?: ToastAction }) => void;
  /** Configured (Focus-off) folder list mode; absent = `classic`. */
  folderListMode?: FolderListMode;
  /** Plugin id → display name for per-plugin settings rows (falls back to the id). */
  pluginNames?: Record<string, string>;
}

const EMPTY: CardSectionsContextValue = { prefs: {} };
const CardSectionsContext = createContext<CardSectionsContextValue>(EMPTY);

export function CardSectionsProvider({
  value,
  children,
}: {
  value: CardSectionsContextValue;
  children: React.ReactNode;
}) {
  return <CardSectionsContext.Provider value={value}>{children}</CardSectionsContext.Provider>;
}

export function useCardSectionPrefs(): CardSectionPrefs {
  return useContext(CardSectionsContext).prefs;
}

/** Resolved visibility of one section on this session's card (worktree → main folder). */
export function useCardSectionVisible(
  session: Pick<DashboardSession, "cwd" | "gitWorktree">,
  id: string,
): boolean {
  const { prefs } = useContext(CardSectionsContext);
  return resolveCardSectionVisible(prefs, folderKeyForSession(session), id);
}

/**
 * Visibility of a group of sections that gate ONE block (e.g. plugin-declared sections bound to
 * the same slot): visible when `ids` is empty or any member resolves visible.
 */
export function useAnyCardSectionVisible(
  session: Pick<DashboardSession, "cwd" | "gitWorktree">,
  ids: readonly string[],
): boolean {
  const { prefs } = useContext(CardSectionsContext);
  if (ids.length === 0) return true;
  const folderKey = folderKeyForSession(session);
  return ids.some((id) => resolveCardSectionVisible(prefs, folderKey, id));
}

export interface CardSectionActions {
  /** True when a transport is wired AND the socket is live; gates the legend menu + settings controls. */
  canWrite: boolean;
  /** `path` undefined → global default; `null` → inherit. */
  setVisibility(path: string | undefined, section: string, visible: boolean | null): void;
  resetFolder(path: string): void;
  /** Hide in one folder, with an Undo toast restoring the previous override. */
  hideInFolder(path: string, section: string, label: string): void;
  /** Hide globally, with an Undo toast restoring the previous global value. */
  hideEverywhere(section: string, label: string): void;
}

export function useCardSectionActions(): CardSectionActions {
  const { prefs, send, connected, showToast } = useContext(CardSectionsContext);
  return useMemo(() => {
    const setVisibility = (path: string | undefined, section: string, visible: boolean | null) => {
      send?.(
        path === undefined
          ? { type: "set_card_section_visibility", section, visible }
          : { type: "set_card_section_visibility", path, section, visible },
      );
    };
    const withUndo = (text: string, undo: () => void) => {
      showToast?.(text, "info", {
        action: { label: i18nT("common.undo", undefined, "Undo"), onClick: undo },
      });
    };
    return {
      canWrite: send !== undefined && connected !== false,
      setVisibility,
      resetFolder: (path) => send?.({ type: "reset_folder_card_sections", path }),
      hideInFolder: (path, section, label) => {
        // Capture BEFORE the write so Undo restores exactly the prior state.
        const prev = getFolderOverride(prefs, folderKeyForSession({ cwd: path }), section);
        setVisibility(path, section, false);
        withUndo(
          i18nT("cardSections.hiddenInFolder", { section: label }, "{section} hidden in this folder"),
          () => setVisibility(path, section, prev),
        );
      },
      hideEverywhere: (section, label) => {
        const prev = getGlobalValue(prefs, section);
        setVisibility(undefined, section, false);
        withUndo(
          i18nT("cardSections.hiddenEverywhere", { section: label }, "{section} hidden in all folders"),
          () => setVisibility(undefined, section, prev),
        );
      },
    };
  }, [prefs, send, connected, showToast]);
}

/**
 * Per-plugin visibility predicate for a slot kind in one folder. Plugins whose
 * derived section id is invalid (`null`) stay visible. The returned function is
 * stable while prefs/folder are unchanged.
 * See change: add-focus-mode-and-card-block-toggles (design D3).
 */
export function usePluginSectionFilter(kind: PluginSectionKind, folderKey: string | undefined): (pluginId: string) => boolean {
  const { prefs } = useContext(CardSectionsContext);
  return useMemo(
    () => (pluginId: string) => isPluginSectionVisible(prefs, folderKey, kind, pluginId),
    [prefs, kind, folderKey],
  );
}

/**
 * Host side of the runtime's read-only `usePluginSectionVisibility` (the runtime binds the plugin id).
 * See change: add-ticket-boardui (design D7).
 */
export function useHostPluginSectionVisibility(pluginId: string, kind: PluginSectionKind, cwd: string): PluginSectionVisibility {
  const { prefs, loaded } = useContext(CardSectionsContext);
  return useMemo(
    () => ({
      visible: isPluginSectionVisible(prefs, cardSectionFolderKey(cwd), kind, pluginId),
      ...(isPluginSectionFocusDecided(prefs, kind, pluginId) ? { reason: "focus" as const } : {}),
      ready: loaded !== false,
    }),
    [prefs, loaded, cwd, kind, pluginId],
  );
}

/** The app toast sink (absent outside the app shell). */
export function useCardToast(): CardSectionsContextValue["showToast"] {
  return useContext(CardSectionsContext).showToast;
}

export function usePluginNames(): Record<string, string> | undefined {
  return useContext(CardSectionsContext).pluginNames;
}

export interface FocusInfo {
  enabled: boolean;
  /** `custom` once a profile is stored; otherwise the built-in profile applies. */
  custom: boolean;
  profile: FocusProfile | undefined;
  /** The configured (Settings) folder list mode — what a profile without one falls back to. */
  configuredListMode: FolderListMode;
}

export function useFocusState(): FocusInfo {
  const { prefs, folderListMode } = useContext(CardSectionsContext);
  return {
    enabled: prefs.focus?.enabled === true,
    custom: prefs.focus?.profile !== undefined,
    profile: prefs.focus?.profile,
    configuredListMode: folderListMode ?? "classic",
  };
}

export interface FocusActions {
  canWrite: boolean;
  setEnabled(enabled: boolean): void;
  /** Write the whole profile (`null` = back to the built-in). */
  setProfile(profile: FocusProfile | null): void;
}

export function useFocusActions(): FocusActions {
  const { send, connected } = useContext(CardSectionsContext);
  return useMemo(
    () => ({
      canWrite: send !== undefined && connected !== false,
      setEnabled: (enabled) => send?.({ type: "set_focus_mode", enabled }),
      setProfile: (profile) => send?.({ type: "set_focus_profile", profile }),
    }),
    [send, connected],
  );
}
