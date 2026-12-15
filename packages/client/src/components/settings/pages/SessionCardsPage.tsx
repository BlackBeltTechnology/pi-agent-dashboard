/**
 * Settings › Workspace › Session cards, and Folder settings › Session cards (same module; the folder
 * wraps it in `FolderScopeProvider`). Plain names in five groups, a live preview of the REAL folder
 * card, and changes that apply at once over WS (no Save bar). Global rows are switches that show
 * which folders differ ("Differs in N folders"); folder rows are the same switches showing the effective value with
 * Inherited / Overridden chips, "Use global" per row, a "Group sessions by" row and "Reset all to global" (confirms). Effects are
 * global only.
 * See change: redesign-settings-ux-and-onboarding (tasks 12.2, 16.1; mock 2026-12-01-settings-session-cards).
 */

import { SettingsStatusPill } from "@blackbelt-technology/dashboard-plugin-runtime";
import { cardSectionFolderKey, countFolderOverrides, getFolderOverride, resolveCardSectionVisible } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import type { GroupByMode } from "@blackbelt-technology/pi-dashboard-shared/session-group-by.js";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import { type CardSectionMeta, useOfferedCardSections } from "../../../lib/session/card-section-meta.js";
import { inferPlatform, pathKey } from "../../../lib/session/session-grouping.js";
import { explicitGroupBy } from "../../../lib/session/session-lanes.js";
import { useCardSectionActions, useCardSectionPrefs, useFocusState } from "../../../lib/state/CardSectionsContext.js";
import { groupByModeLabel } from "../../session/GroupByChip.js";
import { FocusNotice } from "../FocusNotice.js";
import { BTN, ConfirmDialog, DiffersChip, type DiffersEntry, Row, Section, Segmented, Switch } from "../kit/index.js";
import { folderLeafName, useFolderScope } from "./folder-scope.js";
import { useOptionalSettingsPage } from "./page-context.js";
import { previewPrefsForTab, type SessionCardsDraft, useSessionCardsDraft } from "./SessionCardsDraftProvider.js";
import { previewPrefsForFolder, SessionCardsPreview } from "./SessionCardsPreview.js";
import { CARD_GROUP_ORDER, CARD_GROUP_TITLES, cardPageGroup, cardRowText } from "./session-cards-model.js";

const TEXT_BTN = "focus-ring inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--accent-primary)] hover:underline";

/** The visibility row (`card-row-<id>`) an element sits in, as its section id; null outside any row. */
function rowIdOf(el: Element | null): string | null {
  const id = el?.closest('[data-testid^="card-row-"], [data-testid^="focus-row-"]')?.getAttribute("data-testid");
  return id ? id.replace(/^(card|focus)-row-/, "") : null;
}

/**
 * Container tiers of the page's own content width. The JS constants must match the LITERAL Tailwind classes
 * below (`@[780px]:` / `@[1000px]:`); Tailwind only emits classes whose text it scans, so they are never built from these.
 * See change: fix-session-cards-layout-width (design D1).
 */
export const CARDS_MEDIUM_PX = 780;
export const CARDS_WIDE_PX = 1000;

export function SessionCardsPage() {
  const folder = useFolderScope();
  const cwd = folder?.cwd;
  const prefs = useCardSectionPrefs();
  const actions = useCardSectionActions();
  const [location, navigate] = useLocation();
  const search = useSearch();
  const draft = useSessionCardsDraft();
  const offered = useOfferedCardSections();
  const folderKey = cwd ? cardSectionFolderKey(cwd) : undefined;
  const rows = offered.filter((m) => !(cwd && m.globalOnly));
  const groups = CARD_GROUP_ORDER.filter((g) => rows.some((m) => cardPageGroup(m) === g) || g === "lines");
  const overrideCount = folderKey ? Object.keys(prefs.folders?.[folderKey] ?? {}).length : 0;

  const differs = (m: CardSectionMeta): DiffersEntry[] =>
    Object.entries(prefs.folders ?? {})
      .filter(([, map]) => typeof map?.[m.id] === "boolean")
      .map(([key, map]) => ({ cwd: key, name: folderLeafName(key), value: map[m.id] ? "On" : "Off" }))
      .sort((a, b) => a.name.localeCompare(b.name));

  // Hovering or focusing a row outlines its part in the preview: outline = hovered row ?? focused row.
  // Pointer state comes from the Row element itself; focus from focusin/focusout on the rows container,
  // resynced from the real DOM focus after every snapshot so a focus that left without a blur cannot stick.
  // See change: settings-fixes-r2 (design D6b).
  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const hl = hovered ?? focused;
  const rowsRef = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `prefs` is the trigger (every snapshot), not a read value
  useEffect(() => {
    setFocused(rowIdOf(rowsRef.current?.contains(document.activeElement) ? document.activeElement : null));
  }, [prefs]);
  const pageRef = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  // Layout follows the page's own width (it lives in two hosts), read before first paint, then observed.
  // Also publishes the `.settings-scroll` height as `--cards-scroll-h` to cap the sticky preview.
  useLayoutEffect(() => {
    const el = pageRef.current;
    if (!el) return;
    const scroller = el.closest<HTMLElement>(".settings-scroll");
    let frame = 0;
    let width = el.getBoundingClientRect().width;
    const evaluate = () => {
      frame = 0;
      if (width <= 0) return;
      setWide(width >= CARDS_MEDIUM_PX);
    };
    const writeHeight = () => {
      el.style.setProperty("--cards-scroll-h", scroller ? `${scroller.clientHeight}px` : "70dvh");
    };
    evaluate();
    writeHeight();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === el) width = entry.contentRect.width;
        else writeHeight();
      }
      if (frame === 0) frame = requestAnimationFrame(evaluate);
    });
    observer.observe(el);
    if (scroller) observer.observe(scroller);
    return () => {
      observer.disconnect();
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, []);
  const [confirmReset, setConfirmReset] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(true);
  // Tabs exist only on the global page inside the Settings panel (the draft store); Folder settings ignores `view`.
  const tab: "normal" | "focus" = !folder && draft && new URLSearchParams(search).get("view") === "focus" ? "focus" : "normal";
  const selectTab = (next: "normal" | "focus") => {
    const params = new URLSearchParams(search);
    if (next === "focus") params.set("view", "focus");
    else params.delete("view");
    const qs = params.toString();
    navigate(qs ? `${location}?${qs}` : location, { replace: true });
  };
  const previewPrefs = useMemo(
    () => (folderKey ? previewPrefsForFolder(prefs, folderKey) : draft ? previewPrefsForTab(prefs, draft, tab) : { ...prefs, folders: {} }),
    [prefs, folderKey, draft, tab],
  );

  const onHover = (id: string) => (over: boolean) => setHovered((h) => (over ? id : h === id ? null : h));
  const row = (m: CardSectionMeta) =>
    tab === "focus" && draft
      ? <FocusCardRow key={m.id} m={m} draft={draft} onHover={onHover(m.id)} />
      : folderKey && cwd && !m.globalOnly
      ? <FolderCardRow key={m.id} m={m} cwd={cwd} folderKey={folderKey} onHover={onHover(m.id)} />
      : <GlobalCardRow key={m.id} m={m} entries={m.globalOnly ? [] : differs(m)} draft={draft} onHover={onHover(m.id)} />;

  return (
    <div data-testid="cards-page" ref={pageRef} className="@container w-full">
      <div data-testid="cards-layout" className="@[780px]:grid @[780px]:grid-cols-[minmax(0,1fr)_372px] @[1000px]:grid-cols-[minmax(0,1fr)_480px] @[780px]:items-start @[780px]:gap-6">
      <div data-testid="cards-preview-col" className="mb-4 @[780px]:order-2 @[780px]:sticky @[780px]:top-0 @[780px]:mb-0 @[780px]:bg-[var(--bg-primary)] @[780px]:z-10 @[780px]:self-start @[780px]:overflow-y-auto @[780px]:max-h-[var(--cards-scroll-h)]">
        <div className="@[780px]:[zoom:0.78] @[1000px]:[zoom:1]">
          <SessionCardsPreview
            prefs={previewPrefs}
            label={folder ? `As in ${folder.name}` : tab === "focus" ? "Focus mode" : "Global"}
            highlight={hl}
            collapsible={wide ? undefined : { open: previewOpen, onToggle: () => setPreviewOpen((o) => !o) }}
          />
        </div>
      </div>
      <div className="min-w-0 @[780px]:order-1">
      {!folder && draft && (
        <div role="tablist" aria-label={i18nT("sessionCards.viewTabs", undefined, "Session cards view")} data-testid="cards-tabs" className="mb-4 inline-flex rounded-lg border border-[var(--border-secondary)] p-0.5">
          {(["normal", "focus"] as const).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              data-testid={`cards-tab-${id}`}
              onClick={() => selectTab(id)}
              className={`focus-ring rounded-md px-3 py-1 text-[13px] font-semibold ${tab === id ? "bg-[var(--accent-solid)] text-white" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}
            >
              {id === "normal" ? "Normal" : "Focus mode"}
            </button>
          ))}
        </div>
      )}
      {tab === "focus" && draft && <FocusPanel draft={draft} />}
      {tab === "normal" && <FocusNotice onEditProfile={!folder && draft ? () => selectTab("focus") : undefined} />}
      {folder && cwd && (
        <div className="mb-3 flex items-center gap-3 text-[12px] text-[var(--text-secondary)]" data-testid="cards-override-summary">
          <span className="flex-1">
            {overrideCount === 0 ? "Nothing set in this folder." : `${overrideCount} row${overrideCount === 1 ? "" : "s"} set in this folder.`}
          </span>
          <button type="button" className={BTN} disabled={overrideCount === 0 || !actions.canWrite} data-testid="cards-reset" onClick={() => setConfirmReset(true)}>
            {i18nT("settings.sessionCardsPage.resetAll", undefined, "Reset all to global")}
          </button>
        </div>
      )}
      {confirmReset && cwd && (
        <ConfirmDialog
          title={i18nT("settings.sessionCardsPage.resetConfirmTitle", { count: overrideCount }, `Reset ${overrideCount} row${overrideCount === 1 ? "" : "s"} to global?`)}
          body={i18nT("settings.sessionCardsPage.resetConfirmBody", undefined, "This folder will follow the global Session cards settings again.")}
          confirmLabel={i18nT("settings.sessionCardsPage.resetAll", undefined, "Reset all to global")}
          danger={false}
          onCancel={() => setConfirmReset(false)}
          onConfirm={() => { setConfirmReset(false); actions.resetFolder(cwd); }}
        />
      )}
      {folder && <FolderGroupBy />}
      <div
        ref={rowsRef}
        data-testid="card-sections-settings"
        onFocus={(e) => setFocused(rowIdOf(e.target as HTMLElement))}
        onBlur={(e) => setFocused(rowIdOf(e.relatedTarget as HTMLElement | null))}
      >
      {groups.map((g) => (
        <Section key={g} title={CARD_GROUP_TITLES[g].title} help={CARD_GROUP_TITLES[g].lead} testId={`cards-group-${g}`}>
          {rows.filter((m) => cardPageGroup(m) === g).map(row)}
          {g === "lines" && (
            <Row label="Context usage bar" testId="card-row-context-bar" keyName="contextUsageBar" help="Set once for the whole chat, in Chat › Message elements.">
              <button type="button" className={TEXT_BTN} data-testid="card-context-bar-link" onClick={() => navigate("/settings/chat")}>
                Open Chat
              </button>
            </Row>
          )}
        </Section>
      ))}
      </div>
      </div>
      </div>
    </div>
  );
}

/** Focus tab header: whether Focus is on, the list mode, `Copy from Normal` and `Reset to default`. */
function FocusPanel({ draft }: { draft: SessionCardsDraft }) {
  const focus = useFocusState();
  const label = i18nT("focus.folderListMode", undefined, "Folder list");
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3 text-[12px] text-[var(--text-secondary)]" data-testid="cards-focus-panel">
        <span className="min-w-[200px] flex-1" data-testid="cards-focus-status">
          {focus.enabled
            ? i18nT("focus.statusOn", undefined, "Focus mode is on: the sidebar shows this profile now.")
            : i18nT("focus.statusOff", undefined, "Focus mode is off: this profile applies when you turn it on.")}
        </span>
        <button type="button" className={BTN} disabled={!draft.canWrite} data-testid="focus-copy-normal" onClick={draft.copyFromNormal}>
          {i18nT("focus.copyFromNormal", undefined, "Copy from Normal")}
        </button>
        <button type="button" className={BTN} disabled={!draft.canWrite} data-testid="focus-reset" onClick={draft.resetFocus}>
          {i18nT("focus.reset", undefined, "Reset to default")}
        </button>
      </div>
      <Section title={i18nT("focus.sidebarTitle", undefined, "Folder list")} help={i18nT("focus.sidebarLead", undefined, "How folders are listed while Focus mode is on.")} testId="cards-group-focus-list">
        <Row label={label} testId="focus-row-folderListMode" keyName="folderListMode" help={i18nT("focus.folderListModeHelp", undefined, "Classic lists every folder open. Accordion keeps one folder open and the rest compact.")}>
          <Segmented
            label={label}
            value={draft.focusListMode}
            disabled={!draft.canWrite}
            onChange={(v) => v !== draft.focusListMode && draft.setFocusListMode(v as "classic" | "accordion")}
            options={[{ value: "classic", label: "Classic" }, { value: "accordion", label: "Accordion" }]}
          />
        </Row>
      </Section>
    </>
  );
}

/** One Focus row: on/off switch (on = Show, off = Hide; same as Normal) for this part while Focus is on; "Follows Normal" when the profile leaves it unset. */
function FocusCardRow({ m, draft, onHover }: { m: CardSectionMeta; draft: SessionCardsDraft; onHover: (over: boolean) => void }) {
  const { label, desc, was } = cardRowText(m);
  const { visible, follows } = draft.focusRow(m.id);
  return (
    <Row
      label={label}
      testId={`focus-row-${m.id}`}
      onHover={onHover}
      keyName={m.id}
      help={<>{desc}{was ? ` Was "${was}".` : ""} Applies while Focus mode is on.</>}
      status={follows ? <SettingsStatusPill tone="neutral" testId={`focus-follows-${m.id}`}>{i18nT("focus.followsNormal", undefined, "Follows Normal")}</SettingsStatusPill> : undefined}
    >
      <Switch
        label={label}
        checked={visible}
        disabled={!draft.canWrite}
        onChange={(next) => next !== visible && draft.setFocusRow(m.id, next)}
      />
    </Row>
  );
}

/** One folder row: Global / Show / Hide radios + origin chip. */
function FolderCardRow({ m, cwd, folderKey, onHover }: { m: CardSectionMeta; cwd: string; folderKey: string; onHover: (over: boolean) => void }) {
  const prefs = useCardSectionPrefs();
  const actions = useCardSectionActions();
  const { label, desc, was } = cardRowText(m);
  const override = getFolderOverride(prefs, folderKey, m.id);
  // What "Global" means for THIS row: the value with only this id's folder override removed.
  const folderMap = { ...(prefs.folders?.[folderKey] ?? {}) };
  delete folderMap[m.id];
  const globalVisible = resolveCardSectionVisible({ global: prefs.global, folders: { [folderKey]: folderMap } }, folderKey, m.id);
  const visible = resolveCardSectionVisible(prefs, folderKey, m.id);
  const [, navigate] = useLocation();
  return (
    <Row
      label={label}
      testId={`card-row-${m.id}`}
      onHover={onHover}
      keyName={m.id}
      status={
        <span data-testid={`card-origin-${m.id}`}>
          {override !== null
            ? <SettingsStatusPill tone="info">{i18nT("settings.sessionCardsPage.overridden", undefined, "Overridden")}</SettingsStatusPill>
            : <SettingsStatusPill tone="neutral">{i18nT("settings.sessionCardsPage.inherited", undefined, "Inherited")}</SettingsStatusPill>}
        </span>
      }
      help={<>{desc}{was ? ` Was "${was}".` : ""} Global is currently {globalVisible ? "Show" : "Hide"}.</>}
    >
      {m.id === "openspec" && (
        <button type="button" className={TEXT_BTN} data-testid="card-openspec-link" onClick={() => navigate("/settings/openspec")}>
          Manage OpenSpec opt-outs
        </button>
      )}
      {override !== null && (
        <button type="button" className={TEXT_BTN} data-testid={`card-use-global-${m.id}`} disabled={!actions.canWrite} onClick={() => actions.setVisibility(cwd, m.id, null)}>
          {i18nT("settings.sessionCardsPage.useGlobal", undefined, "Use global")}
        </button>
      )}
      <Switch
        label={label}
        checked={visible}
        disabled={!actions.canWrite}
        onChange={(next) => next !== visible && actions.setVisibility(cwd, m.id, next)}
      />
    </Row>
  );
}

/** One global row: a switch, plus "Differs in N folders" when some folders set it differently. */
function GlobalCardRow({ m, entries, draft, onHover }: { m: CardSectionMeta; entries: DiffersEntry[]; draft: SessionCardsDraft | null; onHover: (over: boolean) => void }) {
  const prefs = useCardSectionPrefs();
  const actions = useCardSectionActions();
  const [, navigate] = useLocation();
  const shell = useOptionalSettingsPage();
  const { label, desc, was } = cardRowText(m);
  const visible = resolveCardSectionVisible({ global: draft ? draft.normalGlobal : prefs.global }, undefined, m.id);
  return (
    <Row
      label={label}
      testId={`card-row-${m.id}`}
      onHover={onHover}
      keyName={m.id}
      help={<>{desc}{was ? ` Was "${was}".` : ""}</>}
      status={entries.length > 0 && countFolderOverrides(prefs, m.id) > 0
        ? <DiffersChip entries={entries} page="session-cards" onOpen={(url) => (shell ? shell.requestGuardedNavigate(url) : navigate(url))} />
        : undefined}
    >
      {m.id === "openspec" && (
        <button type="button" className={TEXT_BTN} data-testid="card-openspec-link" onClick={() => navigate("/settings/openspec")}>
          Manage OpenSpec opt-outs
        </button>
      )}
      <Switch
        label={label}
        checked={visible}
        disabled={!actions.canWrite}
        onChange={(next) => {
          // Inside Settings the switch buffers into the draft (saved with the Save bar); the preview follows it.
          if (draft) return draft.setNormalVisible(m.id, next);
          if (!next) return actions.setVisibility(undefined, m.id, false);
          // ON = inherit, unless inheriting would still resolve hidden (legacy parent off): then explicit `true`.
          const inherited = resolveCardSectionVisible({ global: { ...prefs.global, [m.id]: undefined as never } }, undefined, m.id);
          actions.setVisibility(undefined, m.id, inherited ? null : true);
        }}
      />
    </Row>
  );
}

/** "Group sessions by" for this folder: None · Status · Location · Use default (<mode>); applies at once. */
function FolderGroupBy() {
  const folder = useFolderScope();
  const platform = useMemo(() => inferPlatform([folder?.cwd]), [folder?.cwd]);
  const search = useSearch();
  const rowRef = useRef<HTMLDivElement>(null);
  const wantFocus = new URLSearchParams(search).get("focus") === "group-by";
  // The group-by indicator on the folder card opens this page with `?focus=group-by`: land on the selected choice.
  useEffect(() => {
    if (wantFocus) rowRef.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus();
  }, [wantFocus]);
  if (!folder?.onSetFolderGroupBy) return null;
  const { cwd, groupByPrefs, onSetFolderGroupBy } = folder;
  const explicit = groupByPrefs ? explicitGroupBy(cwd, groupByPrefs, platform) : undefined;
  const def: GroupByMode = groupByPrefs?.defaultGroupBy ?? "none";
  const value = explicit ?? "default";
  const path = pathKey(cwd, platform);
  const modes: GroupByMode[] = ["none", "status", "location"];
  // The mock and the global Sessions page both call this mode "Folder" (DefaultGroupingField).
  const modeLabel = (m: GroupByMode) =>
    m === "location" ? i18nT("settings.groupByFolder", undefined, "Folder") : groupByModeLabel(m);
  return (
    <Section title={i18nT("settings.sessionCardsPage.sessionList", undefined, "Session list")} help={i18nT("settings.sessionCardsPage.howThisFolderSSessions", undefined, "How this folder's sessions are grouped in the list. Use default follows the global grouping.")} testId="cards-group-sessions">
      <div ref={rowRef}>
      <Row
        label="Group sessions by"
        testId="folder-group-by"
        keyName="defaultGroupBy"
        status={explicit === undefined
          ? <SettingsStatusPill tone="neutral">{i18nT("settings.sessionCardsPage.inherited", undefined, "Inherited")}</SettingsStatusPill>
          : <SettingsStatusPill tone="info">{i18nT("settings.sessionCardsPage.setInThisFolder", undefined, "Set in this folder")}</SettingsStatusPill>}
      >
        <Segmented
          label="Group sessions by"
          value={value}
          onChange={(v) => onSetFolderGroupBy(path, v === "default" ? null : (v as GroupByMode))}
          options={[
            ...modes.map((m) => ({ value: m, label: modeLabel(m) })),
            { value: "default", label: `Use default (${modeLabel(def)})` },
          ]}
        />
      </Row>
      </div>
    </Section>
  );
}
