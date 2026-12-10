/**
 * Panel-level draft store of the global Session cards page. Mounted by `SettingsPanel` (alive while
 * Settings is open) so edits survive tab and page switches; registers two Save-bar sources,
 * `session-cards-normal` (per-row global visibility) and `session-cards-focus` (the Focus profile), both
 * filed under the `session-cards` page. Folder settings mounts no provider: `useSessionCardsDraft()` is
 * `null` there and the page keeps its instant writes.
 *
 * Commit sends only what still differs from live state, then waits (5 s) for the server snapshot that
 * confirms it; no difference resolves at once (a Retry after a write that landed). A missed confirmation
 * throws, so the Save bar shows its error and the draft stays.
 * See change: settings-fixes-r2 (design D1, D3, D4).
 */
import { useSettingsDraftSource } from "@blackbelt-technology/dashboard-plugin-runtime";
import { type CardSectionPrefs, type FocusProfile, type FolderListMode, getGlobalValue } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import { useOfferedCardSections } from "../../../lib/session/card-section-meta.js";
import { useCardSectionActions, useCardSectionPrefs, useFocusActions, useFocusState } from "../../../lib/state/CardSectionsContext.js";
import {
  applyFocusOps,
  applyNormalDraft,
  copyFromNormal,
  type FocusEnv,
  type FocusOp,
  focusDirty,
  focusListMode,
  focusMatches,
  focusRowValue,
  type NormalDraft,
  pruneNormalDraft,
  toggleNormal,
} from "./session-cards-draft.js";

const CONFIRM_TIMEOUT_MS = 5000;
const PAGE = "session-cards";

export interface SessionCardsDraft {
  /** A transport is wired and the socket is live. */
  canWrite: boolean;
  /** Live global map with the Normal draft applied. */
  normalGlobal: Record<string, boolean>;
  setNormalVisible(id: string, next: boolean): void;
  /** Working Focus profile (`undefined` = built-in). */
  focusProfile: FocusProfile | undefined;
  focusRow(id: string): { visible: boolean; follows: boolean };
  focusListMode: FolderListMode;
  setFocusRow(id: string, visible: boolean): void;
  setFocusListMode(mode: FolderListMode): void;
  copyFromNormal(): void;
  resetFocus(): void;
}

const DraftCtx = createContext<SessionCardsDraft | null>(null);

/** The draft store, or `null` outside the Settings panel (Folder settings): rows then write at once. */
export function useSessionCardsDraft(): SessionCardsDraft | null {
  return useContext(DraftCtx);
}

interface Waiter {
  pred: () => boolean;
  resolve: () => void;
  timer: ReturnType<typeof setTimeout>;
}

export function SessionCardsDraftProvider({ children }: { children: ReactNode }) {
  const live = useCardSectionPrefs();
  const focus = useFocusState();
  const focusActions = useFocusActions();
  const sectionActions = useCardSectionActions();
  const offered = useOfferedCardSections();
  const idsKey = offered.map((m) => m.id).join("\n");
  const ids = useMemo(() => (idsKey ? idsKey.split("\n") : []), [idsKey]);

  const [rawNormal, setRawNormal] = useState<NormalDraft>(() => new Map());
  const [ops, setOps] = useState<readonly FocusOp[]>([]);

  const normal = useMemo(() => pruneNormalDraft(rawNormal, live), [rawNormal, live]);
  // Confirmed / remote values leave the stored draft too, so it cannot revive a stale entry later.
  useEffect(() => {
    if (normal !== rawNormal) setRawNormal(normal);
  }, [normal, rawNormal]);

  const normalGlobal = useMemo(() => applyNormalDraft(live.global, normal), [live.global, normal]);
  const env: FocusEnv = useMemo(() => ({ ids, normalGlobal, configuredListMode: focus.configuredListMode }), [ids, normalGlobal, focus.configuredListMode]);
  const target = useMemo(() => applyFocusOps(focus.profile, ops, env), [focus.profile, ops, env]);
  const normalDirty = normal.size > 0;
  const focusIsDirty = focusDirty(target, focus.profile, env);

  // Latest values for commit closures and the confirmation waiters.
  const latest = useRef({ live, normal, target, env, canWrite: sectionActions.canWrite, focusProfile: focus.profile });
  latest.current = { live, normal, target, env, canWrite: sectionActions.canWrite, focusProfile: focus.profile };
  const waiters = useRef(new Set<Waiter>());
  // biome-ignore lint/correctness/useExhaustiveDependencies: every snapshot is the trigger; the predicates read `latest`
  useEffect(() => {
    for (const w of [...waiters.current]) {
      if (w.pred()) {
        waiters.current.delete(w);
        clearTimeout(w.timer);
        w.resolve();
      }
    }
  }, [live, focus.profile]);

  // Unmount drops every pending waiter and its timer: no stray rejection after the page is gone.
  useEffect(() => {
    const pending = waiters.current;
    return () => {
      for (const w of pending) clearTimeout(w.timer);
      pending.clear();
    };
  }, []);

  const confirm = useCallback(
    (pred: () => boolean) =>
      new Promise<void>((resolve, reject) => {
        const waiter: Waiter = {
          pred,
          resolve,
          timer: setTimeout(() => {
            if (waiters.current.delete(waiter)) {
              reject(new Error(i18nT("settings.sessionCardsNotConfirmed", undefined, "the server did not confirm the change")));
            }
          }, CONFIRM_TIMEOUT_MS),
        };
        waiters.current.add(waiter);
      }),
    [],
  );
  const requireWritable = () => {
    if (!latest.current.canWrite) throw new Error(i18nT("settings.sessionCardsOffline", undefined, "not connected"));
  };

  const setVisibility = sectionActions.setVisibility;
  const setProfile = focusActions.setProfile;

  useSettingsDraftSource({
    id: "session-cards-normal",
    page: PAGE,
    isDirty: normalDirty,
    reset: () => setRawNormal(new Map()),
    commit: async () => {
      const { live: now, normal: draft } = latest.current;
      const diff = [...draft].filter(([id, v]) => getGlobalValue(now, id) !== v);
      if (diff.length === 0) return;
      requireWritable();
      for (const [id, v] of diff) setVisibility(undefined, id, v);
      await confirm(() => diff.every(([id, v]) => getGlobalValue(latest.current.live, id) === v));
    },
  });
  useSettingsDraftSource({
    id: "session-cards-focus",
    page: PAGE,
    isDirty: focusIsDirty,
    reset: () => setOps([]),
    commit: async () => {
      const { target: want, env: e, focusProfile } = latest.current;
      if (!focusDirty(want, focusProfile, e) || focusMatches(want, focusProfile, e)) {
        setOps([]);
        return;
      }
      requireWritable();
      setProfile(want ?? null);
      await confirm(() => focusMatches(want, latest.current.focusProfile, latest.current.env));
      setOps([]);
    },
  });

  const value = useMemo<SessionCardsDraft>(
    () => ({
      canWrite: sectionActions.canWrite,
      normalGlobal,
      setNormalVisible: (id, next) => setRawNormal((d) => toggleNormal(pruneNormalDraft(d, latest.current.live), latest.current.live, id, next)),
      focusProfile: target,
      focusRow: (id) => focusRowValue(target, id, env),
      focusListMode: focusListMode(target, env),
      setFocusRow: (id, visible) => setOps((o) => [...o, { kind: "set", id, value: visible }]),
      setFocusListMode: (mode) => setOps((o) => [...o, { kind: "listMode", mode }]),
      copyFromNormal: () => setOps((o) => [...o, { kind: "replace", profile: copyFromNormal(latest.current.env) }]),
      resetFocus: () => setOps((o) => [...o, { kind: "reset" }]),
    }),
    [sectionActions.canWrite, normalGlobal, target, env],
  );

  return <DraftCtx.Provider value={value}>{children}</DraftCtx.Provider>;
}

/** Prefs the preview draws for the Normal / Focus tab: live prefs, drafts applied, folder overrides ignored. */
export function previewPrefsForTab(real: CardSectionPrefs, draft: SessionCardsDraft, tab: "normal" | "focus"): CardSectionPrefs {
  const base: CardSectionPrefs = { ...real, folders: {}, global: draft.normalGlobal };
  return tab === "normal" ? { ...base, focus: undefined } : { ...base, focus: { enabled: true, profile: draft.focusProfile } };
}
