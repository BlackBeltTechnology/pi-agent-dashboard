import { SettingsStatusPill } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiArrowLeft, mdiCheckCircle, mdiChevronRight } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, useState } from "react";
import { useI18n } from "../../../lib/i18n/i18n.js";
import { writeSetupMemory } from "../../setup/setup-memory.js";
import { useGetStarted } from "../../setup/useGetStarted.js";
import type { SharedCatalogue } from "../../setup/useSetupState.js";
import type { RailItem, RailModel } from "./rail-model.js";
import { RailBadgePill } from "./SettingsRail.js";

/** Add-on pages shown before "Show all <n>". */
const PHONE_ADDON_PREVIEW = 5;

/** Phone: grouped list (rows ≥ 44 px, group headings kept). Tapping a row opens the page full width. */
export function PhoneSettingsList({ model, dirtyPages, search, searching, onOpen, onBackToApp, savedDefaultModel, catalogue }: {
  model: RailModel;
  dirtyPages: ReadonlySet<string>;
  /** The search box + its results (`RailSearch`); results replace the list while `searching`. */
  search: ReactNode;
  searching: boolean;
  onOpen: (path: string) => void;
  onBackToApp: () => void;
  /** Saved `defaultModel`, so "Get started" follows a save without a reload. */
  savedDefaultModel?: string | null;
  /** The panel's model catalogue, shared with the Get started probe. */
  catalogue?: SharedCatalogue;
}) {
  const { t } = useI18n();
  const getStarted = useGetStarted(savedDefaultModel, catalogue);
  const [showAll, setShowAll] = useState(false);
  const row = (it: RailItem) => (
    <li key={it.key}>
      <button
        type="button"
        data-testid={`phone-settings-row-${it.key}`}
        aria-describedby={it.badge?.kind === "pill" ? `phone-${it.badge.testId}-desc` : undefined}
        onClick={() => onOpen(it.path)}
        className="focus-ring w-full flex items-center gap-3 min-h-[48px] px-3 text-left text-[15px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
      >
        <Icon path={it.icon} size={0.75} aria-hidden className="shrink-0 text-[var(--text-secondary)]" />
        <span className="flex-1 truncate">{it.label}</span>
        {it.fixture && <span className="text-[11px] text-[var(--text-secondary)]">{t("settings.testFixture", undefined, "Test fixture")}</span>}
        {it.badge && <RailBadgePill badge={it.badge} descId={`phone-${it.badge.testId}-desc`} />}
        {dirtyPages.has(it.key) && <span data-testid={`phone-dirty-${it.key}`} aria-label={t("settings.unsavedOnPage", undefined, "Unsaved changes on this page")} className="h-2 w-2 rounded-full bg-[var(--severity-warning-fg)]" />}
        <Icon path={mdiChevronRight} size={0.7} aria-hidden className="shrink-0 text-[var(--text-secondary)]" />
      </button>
    </li>
  );
  const list = (items: RailItem[]) => (
    <ul className="mx-4 divide-y divide-[var(--border-secondary)] overflow-hidden rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)]">{items.map(row)}</ul>
  );
  const heading = "px-4 pb-1 text-[12px] font-semibold uppercase text-[var(--text-secondary)]";
  const addons = model.addons.items;
  const addonRows = showAll || addons.length <= PHONE_ADDON_PREVIEW ? addons : addons.slice(0, PHONE_ADDON_PREVIEW);
  return (
    <div data-testid="settings-phone-list" className="flex flex-1 min-h-0 flex-col">
      <div className="flex items-center gap-3 px-4 pt-3 pb-2">
        <button type="button" onClick={onBackToApp} aria-label={t("common.back", undefined, "Back")} className="focus-ring rounded p-1 text-[var(--text-secondary)]">
          <Icon path={mdiArrowLeft} size={0.8} aria-hidden />
        </button>
        <h1 className="text-xl font-bold text-[var(--text-primary)]">{t("common.settings", undefined, "Settings")}</h1>
      </div>
      <div className={searching ? "min-h-0 flex-1 overflow-y-auto px-4 pb-4" : "px-4 pb-2"}>{search}</div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        {searching ? null : (
          <>
            {getStarted && (
              <ul className="mx-4 mt-3 overflow-hidden rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)]">
                <li>
                  <button
                    type="button"
                    data-testid="phone-settings-row-get-started"
                    onClick={() => {
                      if (getStarted.skipped) writeSetupMemory({ dismissed: false });
                      onOpen(getStarted.path);
                    }}
                    className="focus-ring w-full flex items-center gap-3 min-h-[48px] px-3 text-left text-[15px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <Icon path={mdiCheckCircle} size={0.75} aria-hidden className="shrink-0 text-[var(--severity-info-fg)]" />
                    <span className="flex-1 truncate">{getStarted.skipped ? t("settings.runSetupAgain", undefined, "Run setup again") : t("settings.getStarted", undefined, "Get started")}</span>
                    {!getStarted.skipped && <SettingsStatusPill tone="info">{`${getStarted.done} of ${getStarted.total}`}</SettingsStatusPill>}
                    <Icon path={mdiChevronRight} size={0.7} aria-hidden className="shrink-0 text-[var(--text-secondary)]" />
                  </button>
                </li>
              </ul>
            )}
            {model.groups.map((g) => (
              <section key={g.id} data-testid={`phone-settings-group-${g.id}`} className="mt-3">
                <h2 className={heading}>{g.label}</h2>
                {list(g.items)}
              </section>
            ))}
            <section data-testid="phone-settings-group-addons" className="mt-3">
              <h2 className={heading}>{model.addons.label}</h2>
              <ul className="mx-4 divide-y divide-[var(--border-secondary)] overflow-hidden rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)]">
                {addonRows.map(row)}
                {!showAll && addons.length > PHONE_ADDON_PREVIEW && (
                  <li>
                    <button
                      type="button"
                      data-testid="phone-settings-show-all"
                      onClick={() => setShowAll(true)}
                      className="focus-ring w-full min-h-[48px] px-3 text-left text-[14px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                    >
                      {t("settings.showAllAddons", { count: addons.length }, `Show all ${addons.length}`)}
                    </button>
                  </li>
                )}
              </ul>
            </section>
          </>
        )}
      </div>
    </div>
  );
}

/** Phone page bar: back arrow ("Back to Settings"), group name and page title. */
export function PhonePageBar({ group, title, onBack }: { group: string; title: string; onBack: () => void }): ReactNode {
  const { t } = useI18n();
  return (
    <div data-testid="settings-phone-bar" className="flex items-center gap-2 px-2 py-2 border-b border-[var(--border-primary)] shrink-0">
      <button
        type="button"
        aria-label={t("settings.backToSettings", undefined, "Back to Settings")}
        data-testid="settings-phone-back"
        onClick={onBack}
        className="focus-ring inline-flex size-11 items-center justify-center rounded-md text-[var(--text-secondary)]"
      >
        <Icon path={mdiArrowLeft} size={0.8} aria-hidden />
      </button>
      <div className="min-w-0">
        <div className="text-[11px] font-semibold uppercase text-[var(--text-secondary)]">{group}</div>
        <div className="truncate text-base font-semibold text-[var(--text-primary)]">{title}</div>
      </div>
    </div>
  );
}
