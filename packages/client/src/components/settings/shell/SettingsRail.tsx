import { mdiAlertCircleOutline, mdiChevronDown, mdiChevronRight } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useI18n } from "../../../lib/i18n/i18n.js";
import { RailSearchBox } from "./RailSearchBox.js";
import { matchPages, type RailBadge, type RailItem, type RailModel } from "./rail-model.js";

/**
 * Settings rail recipe (`settings-panel` "Settings rail meets contrast and marks state without
 * colour alone"): 36 px items (44 px below `sm`), secondary text when idle, and for the current
 * item a tertiary fill, semibold primary text and an accent bar on the leading edge.
 * See change: align-ui-contract-recipes (design D7).
 */
export const RAIL_ITEM = "relative min-h-[36px] max-sm:min-h-[44px] whitespace-nowrap transition-colors cursor-pointer";
const RAIL_BAR =
  "before:absolute before:content-[''] before:rounded-full before:bg-[var(--accent-primary)] before:inset-x-2 before:bottom-0 before:h-[3px] md:before:inset-x-auto md:before:left-0 md:before:top-1.5 md:before:bottom-1.5 md:before:h-auto md:before:w-[3px]";
export const RAIL_ACTIVE = `bg-[var(--bg-tertiary)] text-[var(--text-primary)] font-semibold ${RAIL_BAR}`;
export const RAIL_IDLE = "text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)]";
export const RAIL_DIRTY_DOT = "ml-auto w-1.5 h-1.5 rounded-full bg-[var(--severity-warning-fg)] shrink-0";
const GROUP_LABEL = "px-3 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]";
const ADDON_TOGGLE = `focus-ring w-full flex items-center gap-1 px-3 mt-2 rounded-md text-xs ${RAIL_ITEM} ${RAIL_IDLE} disabled:cursor-default`;

/** Warning pill: the sign + a count only. Excluded from the button name; announced as its description. */
export function RailBadgePill({ badge, descId }: { badge: RailBadge; descId: string }) {
  // Services keep their shape marker (icon + screen-reader count); Add-ons get the `⚠ n` pill.
  if (badge.kind === "icon") {
    return (
      <span data-testid={badge.testId} className="ml-auto flex items-center">
        <Icon path={mdiAlertCircleOutline} size={0.7} className="shrink-0 text-[var(--severity-error-fg)]" aria-hidden="true" />
        <span className="sr-only">{badge.sr}</span>
      </span>
    );
  }
  return (
    <>
      <span
        data-testid={badge.testId}
        aria-hidden="true"
        className="ml-auto text-[11px] leading-none px-1.5 py-0.5 rounded-full bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)] border border-[var(--severity-warning-border)]"
      >
        {badge.text}
      </span>
      <span id={descId} aria-hidden="true" className="sr-only">{badge.sr}</span>
    </>
  );
}

export function SettingsRail({ model, activeKey, dirtyPages, query, onQueryChange, onNavigate, addonsOpen, addonsForcedOpen, onToggleAddons }: {
  model: RailModel;
  /** The one active item (`pageId` or `plugins/<id>`); never more than one. */
  activeKey: string;
  dirtyPages: ReadonlySet<string>;
  query: string;
  onQueryChange: (q: string) => void;
  onNavigate: (path: string) => void;
  addonsOpen: boolean;
  addonsForcedOpen: boolean;
  onToggleAddons: () => void;
}) {
  const { t } = useI18n();
  const hits = query.trim() ? matchPages(model, query) : null;
  const addonDirty = model.addons.items.some((i) => dirtyPages.has(i.key));

  const itemButton = (item: RailItem, extraClass = "") => {
    const active = activeKey === item.key;
    const badgeId = item.badge?.kind === "pill" ? `${item.badge.testId}-desc` : undefined;
    const isPlugin = !!item.pluginId;
    return (
      <button
        key={item.key}
        type="button"
        onClick={() => onNavigate(item.path)}
        aria-current={active ? "page" : undefined}
        aria-describedby={badgeId}
        data-testid={item.pluginId ? (model.addons.items.includes(item) ? `nav-plugin-${item.pluginId}` : `nav-promoted-${item.pluginId}`) : `nav-${item.key}`}
        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-sm ${RAIL_ITEM} ${active ? RAIL_ACTIVE : RAIL_IDLE} ${extraClass}`}
      >
        {isPlugin && item.health ? (
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${item.health.cls}`}
            data-testid={`nav-plugin-status-${item.pluginId}`}
            role="img"
            aria-label={item.health.label}
            title={item.health.label}
          />
        ) : (
          <Icon path={item.icon} size={0.65} aria-hidden className="shrink-0" />
        )}
        <span className="truncate">{item.label}</span>
        {item.off && (
          <span className="text-xs text-[var(--text-secondary)]" data-testid={`nav-promoted-off-${item.pluginId}`}>
            {t("settings.promotedOff", undefined, "off")}
          </span>
        )}
        {item.fixture && (
          <span className="text-[11px] text-[var(--text-secondary)]">{t("settings.testFixture", undefined, "Test fixture")}</span>
        )}
        {item.badge && <RailBadgePill badge={item.badge} descId={`${item.badge.testId}-desc`} />}
        {dirtyPages.has(item.key) && (
          <span
            data-testid={`nav-dirty-${item.key}`}
            title={t("settings.unsavedOnPage", undefined, "Unsaved changes on this page")}
            className={RAIL_DIRTY_DOT}
          />
        )}
      </button>
    );
  };

  return (
    <nav
      data-testid="settings-nav-rail"
      aria-label={t("common.settings", undefined, "Settings")}
      className="shrink-0 w-56 flex flex-col gap-2 overflow-y-auto border-r border-[var(--border-primary)] p-2"
    >
      <RailSearchBox query={query} onQueryChange={onQueryChange} />
      {hits ? (
        <div data-testid="settings-search-results" className="flex flex-col gap-0.5">
          <div aria-live="polite" className="px-2 pb-1 text-[12px] text-[var(--text-secondary)]">
            {hits.length ? t("settings.searchResults", { count: hits.length }, `${hits.length} result${hits.length === 1 ? "" : "s"}`) : t("settings.searchNone", { query: query.trim() }, `No settings match “${query.trim()}”`)}
          </div>
          {hits.map((h) => itemButton(h))}
        </div>
      ) : (
        <div className="flex flex-col gap-0.5">
          {model.groups.map((group) => (
            <div key={group.id} data-testid={`settings-nav-group-${group.id}`}>
              <div className={GROUP_LABEL} data-testid={`settings-nav-group-label-${group.id}`}>{group.label}</div>
              {group.items.map((item) => itemButton(item))}
            </div>
          ))}
          <div data-testid="settings-nav-group-addons">
            <button
              type="button"
              data-testid="nav-plugins-toggle"
              aria-expanded={addonsOpen}
              aria-controls="settings-nav-plugins-children"
              disabled={addonsForcedOpen}
              onClick={onToggleAddons}
              className={ADDON_TOGGLE}
            >
              <Icon path={addonsOpen ? mdiChevronDown : mdiChevronRight} size={0.5} aria-hidden />
              <span data-testid="settings-nav-group-label-addons" className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">{model.addons.label}</span>
              <span className="flex-1" />
              {!addonsOpen && addonDirty && (
                <span data-testid="nav-dirty-addon-group" title={t("settings.unsavedOnPage", undefined, "Unsaved changes on this page")} className="h-1.5 w-1.5 rounded-full bg-[var(--severity-warning-fg)]" />
              )}
              <span className="normal-case tracking-normal font-semibold">{model.addons.items.length}</span>
            </button>
            <div id="settings-nav-plugins-children">{addonsOpen && model.addons.items.map((item) => itemButton(item))}</div>
          </div>
        </div>
      )}
    </nav>
  );
}
