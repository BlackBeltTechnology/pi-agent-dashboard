/**
 * Settings › Workspace › Session cards, and Folder settings › Session cards (same module; the folder
 * wraps it in `FolderScopeProvider`). Plain names in five groups, a live preview of the REAL folder
 * card, and changes that apply at once over WS (no Save bar). Global rows are switches that show
 * which folders differ ("Differs in N folders"); folder rows are Global / Show / Hide radios with
 * Inherited / Set in this folder chips, a "Group sessions by" row and "Reset to global". Effects are
 * global only.
 * See change: redesign-settings-ux-and-onboarding (tasks 12.2, 16.1; mock 2026-12-01-settings-session-cards).
 */

import { SettingsStatusPill } from "@blackbelt-technology/dashboard-plugin-runtime";
import { cardSectionFolderKey, countFolderOverrides, getFolderOverride, resolveCardSectionVisible } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import type { GroupByMode } from "@blackbelt-technology/pi-dashboard-shared/session-group-by.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useMediaQuery } from "../../../hooks/useMediaQuery.js";
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import { type CardSectionMeta, useOfferedCardSections } from "../../../lib/session/card-section-meta.js";
import { inferPlatform, pathKey } from "../../../lib/session/session-grouping.js";
import { explicitGroupBy } from "../../../lib/session/session-lanes.js";
import { useCardSectionActions, useCardSectionPrefs } from "../../../lib/state/CardSectionsContext.js";
import { groupByModeLabel } from "../../session/GroupByChip.js";
import { FocusNotice } from "../FocusNotice.js";
import { Advanced, BTN, DiffersChip, type DiffersEntry, Row, Section, Segmented, Switch } from "../kit/index.js";
import { folderLeafName, useFolderScope } from "./folder-scope.js";
import { SessionCardsPreview } from "./SessionCardsPreview.js";
import { CARD_GROUP_ORDER, CARD_GROUP_TITLES, cardPageGroup, cardRowText } from "./session-cards-model.js";

const TEXT_BTN = "focus-ring inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--accent-primary)] hover:underline";

type Tri = "inherit" | "show" | "hide";

export function SessionCardsPage() {
  const folder = useFolderScope();
  const cwd = folder?.cwd;
  const prefs = useCardSectionPrefs();
  const actions = useCardSectionActions();
  const [, navigate] = useLocation();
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

  // Hovering or focusing a row outlines its part in the preview.
  const [hl, setHl] = useState<string | null>(null);
  const wide = useMediaQuery("(min-width: 1024px)");
  const [previewOpen, setPreviewOpen] = useState(true);

  const row = (m: CardSectionMeta) => (
    <div key={m.id} className="contents" onMouseEnter={() => setHl(m.id)} onMouseLeave={() => setHl(null)} onFocus={() => setHl(m.id)} onBlur={() => setHl(null)}>
      {folderKey && cwd && !m.globalOnly
        ? <FolderCardRow m={m} cwd={cwd} folderKey={folderKey} />
        : <GlobalCardRow m={m} entries={m.globalOnly ? [] : differs(m)} />}
    </div>
  );

  return (
    <div data-testid="cards-page">
      <div data-testid="cards-layout" className="lg:grid lg:grid-cols-[minmax(0,1fr)_372px] lg:items-start lg:gap-6">
      <div data-testid="cards-preview-col" className="mb-4 lg:order-2 lg:sticky lg:top-0 lg:mb-0">
        <div className="lg:[zoom:0.78]">
          <SessionCardsPreview
            folderKey={folderKey}
            label={folder ? `As in ${folder.name}` : "Global"}
            highlight={hl}
            collapsible={wide ? undefined : { open: previewOpen, onToggle: () => setPreviewOpen((o) => !o) }}
          />
        </div>
      </div>
      <div className="min-w-0 lg:order-1">
      {folder && cwd && (
        <div className="mb-3 flex items-center gap-3 text-[12px] text-[var(--text-secondary)]" data-testid="cards-override-summary">
          <span className="flex-1">
            {overrideCount === 0 ? "Nothing set in this folder." : `${overrideCount} row${overrideCount === 1 ? "" : "s"} set in this folder.`}
          </span>
          <button type="button" className={BTN} disabled={overrideCount === 0 || !actions.canWrite} data-testid="cards-reset" onClick={() => actions.resetFolder(cwd)}>
            Reset to global
          </button>
        </div>
      )}
      {folder && <FolderGroupBy />}
      <div data-testid="card-sections-settings">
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
      {!folder && (
        <Advanced label="Advanced">
          <FocusNotice />
          <p className="text-[13px] text-[var(--text-secondary)]" data-testid="cards-focus-note">
            Focus mode (a minimal sidebar) can override these rows while it is on. Edit its profile in Sessions › Session list.
          </p>
        </Advanced>
      )}
    </div>
  );
}

/** One folder row: Global / Show / Hide radios + origin chip. */
function FolderCardRow({ m, cwd, folderKey }: { m: CardSectionMeta; cwd: string; folderKey: string }) {
  const prefs = useCardSectionPrefs();
  const actions = useCardSectionActions();
  const { label, desc, was } = cardRowText(m);
  const override = getFolderOverride(prefs, folderKey, m.id);
  // What "Global" means for THIS row: the value with only this id's folder override removed.
  const folderMap = { ...(prefs.folders?.[folderKey] ?? {}) };
  delete folderMap[m.id];
  const globalVisible = resolveCardSectionVisible({ global: prefs.global, folders: { [folderKey]: folderMap } }, folderKey, m.id);
  const value: Tri = override === null ? "inherit" : override ? "show" : "hide";
  const [, navigate] = useLocation();
  return (
    <Row
      label={label}
      testId={`card-row-${m.id}`}
      keyName={m.id}
      status={
        <span data-testid={`card-origin-${m.id}`}>
          {override !== null
            ? <SettingsStatusPill tone="info">{i18nT("settings.sessionCardsPage.setInThisFolder", undefined, "Set in this folder")}</SettingsStatusPill>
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
      <Segmented
        label={label}
        value={value}
        onChange={(v) => {
          if (v !== value) actions.setVisibility(cwd, m.id, v === "inherit" ? null : v === "show");
        }}
        options={[{ value: "inherit", label: "Global" }, { value: "show", label: "Show" }, { value: "hide", label: "Hide" }]}
      />
    </Row>
  );
}

/** One global row: a switch, plus "Differs in N folders" when some folders set it differently. */
function GlobalCardRow({ m, entries }: { m: CardSectionMeta; entries: DiffersEntry[] }) {
  const prefs = useCardSectionPrefs();
  const actions = useCardSectionActions();
  const [, navigate] = useLocation();
  const { label, desc, was } = cardRowText(m);
  const visible = resolveCardSectionVisible({ global: prefs.global }, undefined, m.id);
  return (
    <Row
      label={label}
      testId={`card-row-${m.id}`}
      keyName={m.id}
      help={<>{desc}{was ? ` Was "${was}".` : ""}</>}
      status={entries.length > 0 && countFolderOverrides(prefs, m.id) > 0
        ? <DiffersChip entries={entries} page="session-cards" onOpen={(url) => navigate(url)} />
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
