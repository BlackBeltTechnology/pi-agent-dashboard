import { NumberField, SelectField, SettingsNotice, TextField, ToggleField } from "@blackbelt-technology/dashboard-plugin-runtime";
import { SettingsDraftProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { mdiArrowLeft } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useI18n } from "../../lib/i18n/i18n.js";
import { PopoverBoundaryProvider } from "../../lib/state/PopoverBoundaryContext.js";
import { LockoutScreen } from "../connectivity/LockoutScreen.js";
import { AddonsQueueStrip } from "../packages/AddonsQueueStrip.js";
import { NotificationDock } from "../primitives/NotificationStackHost.js";
import { PageHeader, SCROLL_FADE_STYLE } from "./kit/index.js";
import { PluginSettingsPage } from "./PluginSettingsPage.js";
import { SETTINGS_PAGE_COMPONENTS } from "./pages/page-components.js";
import { PageActionsSlot, SettingsPageProvider } from "./pages/page-context.js";
import { findSettingsPage, groupOfPage } from "./pages/registry.js";
import { SessionCardsDraftProvider } from "./pages/SessionCardsDraftProvider.js";
import { changedSearchKeys } from "./search/changed-keys.js";
import { SearchGuardDialog } from "./search/SearchGuardDialog.js";
import { settingsSearchPages } from "./search/search-pages.js";
import { embeddedSearchEntries, pluginSearchEntries, SEARCH_ENTRIES } from "./search/settings-index-data.js";
import { type SearchHit, searchSettings } from "./search/settings-search.js";
import { type PendingJump, useFieldJump } from "./search/use-field-jump.js";
import { type SettingsPanelProps, useSettingsController } from "./settings-controller.js";
import { PageSkeleton } from "./shell/PageSkeleton.js";
import { PhonePageBar, PhoneSettingsList } from "./shell/PhoneSettingsList.js";
import { RailSearch } from "./shell/RailSearchBox.js";
import { buildRailModel } from "./shell/rail-model.js";
import { SaveBar, type SaveBarPageEntry } from "./shell/SaveBar.js";
import { SettingsRail } from "./shell/SettingsRail.js";
import { UnsavedChangesDialog } from "./shell/UnsavedChangesDialog.js";
import { useIsPhone } from "./shell/useIsPhone.js";

// Pure helpers that tests (and other modules) still import from here.
export { CONFIG_FIELD_PAGE, computeConfigPartial } from "./settings-config.js";
export { addTrustedEntry, removeTrustedEntry, shouldShowLegacyHint } from "./TrustedNetworksSection.js";
// The field family lives in the runtime so plugin settings share one contract.
// Re-exported so existing `./SettingsPanel.js` imports keep working.
// See change: retro-ux-plugin-settings-forms (design D2).
export { NumberField, SelectField, TextField, ToggleField };

/**
 * The settings shell: overlay header (back, title, breadcrumb), the rail (search box + groups),
 * the open page, and the Save bar. Every page is a module under `pages/`; the ONE draft store
 * lives in `useSettingsController` and is shared with pages through `useSettingsPage()`. The
 * shell renders before `GET /api/config` answers (skeleton rows, error + Retry); a single instance
 * stays mounted across page changes so unsaved edits persist until Save.
 * See change: redesign-settings-ux-and-onboarding (tasks 8.2, 8.6, 8.7, 8.8).
 */
export function SettingsPanel(props: SettingsPanelProps) {
  const c = useSettingsController(props);
  // The Get started probe reads this panel's catalogue instead of fetching its own.
  const catalogue = useMemo(() => ({ models: c.catalogueModels, loading: c.catalogueLoading }), [c.catalogueModels, c.catalogueLoading]);
  const { t } = useI18n();
  const isPhone = useIsPhone();
  const [query, setQuery] = useState("");
  // The element pages portal their primary action into (right of the page title).
  const [actionsEl, setActionsEl] = useState<HTMLDivElement | null>(null);
  // Phone: a bare `/settings` shows the grouped list; a deep link shows its page. Fixed at mount.
  const [phoneList, setPhoneList] = useState(() => !c.routePage);

  const rail = useMemo(
    () =>
      buildRailModel({
        t,
        addonPages: c.pluginNavChildren,
        promotedModelPages: c.promotedModelPages,
        addonIssueCount: c.addonIssueCount,
        servicesNeedingAttention: c.servicesNeedingAttention,
        defaultModelMissing: !!c.original && !c.original.defaultModel,
      }),
    [t, c.pluginNavChildren, c.promotedModelPages, c.addonIssueCount, c.servicesNeedingAttention, c.original],
  );

  // The header pill is a pure render of the existing restart signals (no state of its own).
  const restartPill = c.restartPendingForBindHost || c.saveOutcome.kind === "restart" || c.pluginToggle.restartRequired;

  const showPluginPage = c.activeTab === "plugins" && !!c.activePluginRow && c.activePluginHasSettings;
  /** Exactly one rail item is current: a page id, `plugins/<id>`, or Add-ons for a missing add-on. */
  const activeKey = showPluginPage ? `plugins/${c.activePluginId}` : c.activeTab === "plugins" ? "add-ons" : c.activeTab;
  const pageDef = showPluginPage ? undefined : findSettingsPage(activeKey);
  const promo = showPluginPage && c.activePluginId ? c.promotions.get(c.activePluginId) : undefined;
  const groupLabel = promo
    ? rail.groups.find((g) => g.id === "models")?.label ?? "Models"
    : showPluginPage
      ? rail.addons.label
      : rail.groups.find((g) => g.id === (pageDef ? groupOfPage(pageDef.id)?.id : undefined))?.label ?? "";
  const pageTitle = promo
    ? promo.label
    : showPluginPage
      ? c.activePluginRow?.displayName ?? ""
      : pageDef
        ? t(pageDef.labelKey, undefined, pageDef.label)
        : "";

  // Save Bar attribution: every dirty page, named and navigable.
  const dirtyPageEntries: SaveBarPageEntry[] = useMemo(
    () =>
      Array.from(c.dirtyPages).map((page) => {
        if (page.startsWith("plugins/")) {
          const id = page.slice("plugins/".length);
          // A promoted page is named by its placement: `<Group> › <nav.label>`.
          const p = c.promotions.get(id);
          if (p) return { page, label: `${rail.groups.find((g) => g.id === "models")?.label ?? p.group} › ${p.label}`, to: `/settings/${page}` };
          const name = c.pluginRows.find((r) => r.id === id)?.displayName ?? id;
          return { page, label: `${rail.addons.label} › ${name}`, to: `/settings/${page}` };
        }
        const def = findSettingsPage(page);
        return { page, label: def ? t(def.labelKey, undefined, def.label) : page, to: `/settings/${page}` };
      }),
    [c.dirtyPages, c.promotions, c.pluginRows, rail, t],
  );

  const openPage = useCallback(
    (path: string) => {
      setQuery("");
      c.requestRailNavigate(path);
      setPhoneList(false);
    },
    [c.requestRailNavigate],
  );

  // Search: one index (static fields + the rail's pages, add-on pages included at runtime). Picking a
  // result navigates exactly like a rail click (only a dirty add-on page raises the guard), then the
  // field jump scrolls to the field, opens its Advanced block and pulses it.
  const searchPages = useMemo(() => settingsSearchPages(rail, t("settings.getStarted", undefined, "Get started")), [rail, t]);
  const changedKeys = useMemo(() => changedSearchKeys(c.config, c.original), [c.config, c.original]);
  const searching = query.trim() !== "";
  // Static field index + one entry per embedded plugin section (settings-plugin-page-placement-seam D4).
  // Plus the entries loaded, enabled plugins declared in their manifest (settings-hotfix D2); an embedded
  // plugin's entries land on its host page.
  const searchEntries = useMemo(() => {
    const hostOf = new Map<string, string>();
    for (const [page, sections] of c.placements.embed) for (const s of sections) hostOf.set(s.pluginId, page);
    return [...SEARCH_ENTRIES, ...embeddedSearchEntries(c.placements.embed), ...pluginSearchEntries(c.pluginRows, (id) => hostOf.get(id) ?? `plugins/${id}`)];
  }, [c.placements, c.pluginRows]);
  const hits = useMemo(
    () => (searching ? searchSettings(query, searchPages, { changedKeys }, searchEntries) : []),
    [searching, query, searchPages, changedKeys, searchEntries],
  );
  const [jump, setJump] = useState<PendingJump | null>(null);
  const clearJump = useCallback(() => setJump(null), []);
  useFieldJump(jump, activeKey, clearJump);
  const [, navigate] = useLocation();
  const [guard, setGuard] = useState<{ hit: SearchHit; page: string; label: string } | null>(null);
  const goToHit = useCallback(
    (h: SearchHit, direct: boolean) => {
      setJump(h.field ? { pageKey: h.pageKey, field: h.field } : null);
      if (!direct) return openPage(h.path);
      setQuery("");
      navigate(h.path);
      setPhoneList(false);
    },
    [openPage, navigate],
  );
  // A result that would leave an open page with unsaved changes asks first (Stay / Discard / Save and go).
  const pickHit = useCallback(
    (h: SearchHit) => {
      if (c.dirtyPages.has(activeKey) && h.pageKey !== activeKey) setGuard({ hit: h, page: activeKey, label: pageTitle });
      else goToHit(h, false);
    },
    [c.dirtyPages, activeKey, pageTitle, goToHit],
  );
  const guardSave = async () => {
    if (guard && (await c.handleSave())) {
      goToHit(guard.hit, true);
      setGuard(null);
    }
  };
  const searchBox = (phone: boolean) => <RailSearch query={query} onQueryChange={setQuery} hits={hits} onPick={pickHit} phone={phone} />;

  const saveBar = (
    <SaveBar
      isDirty={c.isDirty}
      unsavedCount={c.unsavedCount}
      outcome={c.saveOutcome}
      saving={c.saving}
      restarting={c.restarting}
      invalidReasons={c.invalidReasons}
      pages={dirtyPageEntries}
      saveLabel={c.saveLabel}
      onSave={() => void c.handleSave()}
      onDiscard={c.handleDiscard}
      onRestart={() => { c.setMessage(null); c.restart.run(); }}
      onNavigate={(to) => { c.requestRailNavigate(to); setPhoneList(false); }}
    />
  );

  const Page = pageDef ? SETTINGS_PAGE_COMPONENTS[pageDef.id] : null;
  let body: ReactNode = null;
  if (showPluginPage && c.activePluginRow) {
    body = (
      <PluginSettingsPage
        row={c.activePluginRow}
        toggle={c.pluginToggle}
        onLeaveGuard={c.pluginDisableGuard}
        onNavigate={c.requestRailNavigate}
        promotion={promo}
      />
    );
  } else if (Page && pageDef) {
    if (pageDef.needsConfig && !c.config) {
      body = c.lockout ? (
        <LockoutScreen />
      ) : c.loadError ? (
        <SettingsNotice tone="error" testId="settings-load-error" onRetry={c.reloadConfig} retryLabel={t("settings.retry", undefined, "Retry")}>
          {t("settings.failedLoad", undefined, "Failed to load settings")}
        </SettingsNotice>
      ) : (
        <PageSkeleton />
      );
    } else {
      body = <Page />;
    }
  }

  const content = (
    <div data-testid="settings-content" className="flex-1 min-h-0 min-w-0 flex flex-col">
      {/* The settings pages scroll in `settingsPaneRef`: that pane is what clips a popover opened
          inside it (e.g. the Default model selector), so it provides itself as the popover
          boundary. A full-bleed page (the editor split) renders directly and attaches the ref to
          its own scroll pane if it hosts a popover. See change: fix-popover-pane-bounded-height. */}
      <PopoverBoundaryProvider value={c.settingsPaneRef}>
        <PageActionsSlot.Provider value={actionsEl}>
          {pageDef?.fullBleed ? (
            body
          ) : (
            <div ref={c.settingsPaneRef} style={isPhone ? undefined : SCROLL_FADE_STYLE} className="flex-1 min-h-0 overflow-y-auto settings-scroll">
              {/* Desktop column widens with the viewport-sized window; phone keeps 760 so 761–767 px phones
                  are unchanged. See change: settings-window-viewport-size. */}
              <div className={`w-full ${isPhone ? "max-w-[760px]" : "max-w-[880px]"} px-8 pt-5 pb-14 [overflow-wrap:anywhere]`}>
                {pageDef && (
                  <PageHeader
                    title={pageTitle}
                    description={pageDef.description}
                    descriptionHelp={pageDef.descriptionHelp && t(pageDef.descriptionHelp.key, undefined, pageDef.descriptionHelp.text)}
                    actionsRef={setActionsEl}
                  />
                )}
                {body}
              </div>
            </div>
          )}
        </PageActionsSlot.Provider>
      </PopoverBoundaryProvider>
      {saveBar}
      {/* Bottom of the column: page, Save Bar, Add-ons strip, docked banner lines (flex children: nothing overlaps).
          See change: addons-queue-strip-and-result-banners (D6, D7). */}
      {activeKey === "add-ons" && <AddonsQueueStrip />}
      <NotificationDock />
    </div>
  );

  const message = c.message && (
    <div
      className={`px-4 py-2 text-sm shrink-0 ${
        c.message.type === "success" ? "bg-green-600/20 text-green-400" : c.message.type === "warn" ? "bg-amber-600/20 text-amber-400" : "bg-red-600/20 text-red-400"
      }`}
    >
      {c.message.text}
    </div>
  );

  return (
    <SettingsDraftProvider registry={c.draftRegistry}>
      <SessionCardsDraftProvider>
      <SettingsPageProvider value={c}>
        {/* `min-h-0`, not `h-full`: the flush Dialog panel is a max-h-capped flex column with no
            definite height, so `h-full` resolves to `auto` and this root grows to content (clipping,
            no scroller). Shared with the MobileShell detail panel.
            See change: fix-flush-dialog-scroll-and-close-collision. */}
        <div
          className="flex-1 flex flex-col min-w-0 min-h-0"
          // The surface the Browse search pin paints: the window panel is --bg-secondary, a phone page --bg-primary.
          style={{ ["--settings-surface" as string]: isPhone ? "var(--bg-primary)" : "var(--bg-secondary)" }}
        >
          {isPhone && phoneList ? (
            <>
              {message}
              <PhoneSettingsList
                model={rail}
                dirtyPages={c.dirtyPages}
                search={searchBox(true)}
                searching={searching}
                onOpen={openPage}
                onBackToApp={c.requestBack}
                savedDefaultModel={c.original ? c.original.defaultModel : undefined}
                catalogue={catalogue}
              />
              {saveBar}
              <NotificationDock />
            </>
          ) : (
            <>
              {isPhone ? (
                <PhonePageBar group={groupLabel} title={pageTitle} onBack={() => setPhoneList(true)} />
              ) : (
                <div data-testid="settings-header" className="flex items-center gap-3 px-4 py-3 border-b border-[var(--border-primary)] shrink-0">
                  <button
                    type="button"
                    onClick={() => c.requestBack()}
                    className="focus-ring rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
                    title={t("common.back", undefined, "Back")}
                    aria-label={t("common.back", undefined, "Back")}
                  >
                    <Icon path={mdiArrowLeft} size={0.8} />
                  </button>
                  <div className="flex items-baseline gap-1.5">
                    <h1 className="text-lg font-bold text-[var(--text-primary)]">{t("common.settings", undefined, "Settings")}</h1>
                    {groupLabel && (
                      <nav aria-label={t("settings.breadcrumb", undefined, "Breadcrumb")} data-testid="settings-breadcrumb" className="flex items-baseline gap-1.5 text-[13px] text-[var(--text-secondary)]">
                        <span aria-hidden>›</span>
                        {groupLabel}
                        <span aria-hidden>›</span>
                        <span className="text-[var(--text-primary)] font-semibold">{pageTitle}</span>
                      </nav>
                    )}
                  </div>
                  <span className="ml-auto flex items-center">
                    {restartPill && (
                      <span
                        data-testid="settings-restart-pill"
                        role="status"
                        className="inline-flex items-center gap-2 rounded-full border border-amber-400/40 bg-amber-400/15 py-0.5 pl-3 pr-1 text-[12px] font-medium text-amber-400"
                      >
                        {t("settings.restartPill", undefined, "Dashboard restart needed")}
                        <button
                          type="button"
                          onClick={() => { c.setMessage(null); c.restart.run(); }}
                          disabled={c.restarting}
                          className="focus-ring rounded-full bg-[var(--accent-solid)] px-2.5 py-0.5 text-[12px] font-semibold text-white disabled:opacity-60"
                        >
                          {t("settings.restartNow", undefined, "Restart now")}
                        </button>
                      </span>
                    )}
                  </span>
                  {dirtyPageEntries.length > 0 && (
                    <span
                      data-testid="settings-dirty-page-count"
                      title={t("settings.unsavedPageCount", undefined, `${dirtyPageEntries.length} page(s) with unsaved changes`)}
                      className="px-1.5 py-0.5 rounded text-[11px] font-medium bg-amber-400/20 text-amber-400 border border-amber-400/40"
                    >
                      {dirtyPageEntries.length}
                    </span>
                  )}
                </div>
              )}
              {message}
              <div className="flex-1 flex flex-col md:flex-row min-h-0">
                {!isPhone && (
                  <SettingsRail
                    model={rail}
                    activeKey={activeKey}
                    dirtyPages={c.dirtyPages}
                    search={searchBox(false)}
                    searching={searching}
                    onNavigate={openPage}
                    addonsOpen={c.pluginsExpanded}
                    addonsForcedOpen={c.pluginsForcedOpen}
                    onToggleAddons={() => c.setPluginsExpandedPref(!c.pluginsExpanded)}
                    savedDefaultModel={c.original ? c.original.defaultModel : undefined}
                    catalogue={catalogue}
                  />
                )}
                {content}
              </div>
            </>
          )}
        </div>

        {guard && (
          <SearchGuardDialog
            page={guard.label}
            count={c.pageChangeCount(guard.page)}
            saving={c.saving}
            onStay={() => setGuard(null)}
            onDiscard={() => {
              c.discardPage(guard.page);
              goToHit(guard.hit, true);
              setGuard(null);
            }}
            onSave={() => void guardSave()}
          />
        )}

        {c.pendingNav !== null && (
          <UnsavedChangesDialog
            saving={c.saving}
            onSave={c.confirmSaveLeave}
            onDiscard={c.confirmDiscardLeave}
            onCancel={() => {
              // Cancelled navigation: drop the carried scroll intent with the pending destination,
              // so a later chip navigation can't inherit it.
              c.pendingScrollTargetRef.current = null;
              c.setPendingNav(null);
            }}
          />
        )}

        {/* Disable-while-dirty: resolves BEFORE the toggle fires, so the rail never drops the nav
            child out from under a dirty source (design OQ3). */}
        {c.disableGuard !== null && (
          <UnsavedChangesDialog
            saving={c.saving}
            onSave={async () => {
              const ok = await c.handleSave();
              c.setDisableGuard(null);
              c.disableGuard?.(ok);
            }}
            onDiscard={() => {
              c.handleDiscard();
              c.setDisableGuard(null);
              c.disableGuard?.(true);
            }}
            onCancel={() => {
              c.setDisableGuard(null);
              c.disableGuard?.(false);
            }}
          />
        )}
      </SettingsPageProvider>
      </SessionCardsDraftProvider>
    </SettingsDraftProvider>
  );
}

