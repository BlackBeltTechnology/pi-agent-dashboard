/**
 * Settings ▸ Plugins ▸ <plugin> — one addressable page per plugin.
 *
 * The host owns the chrome unconditionally: identity, status pill, enable
 * toggle, metadata chips, error and missing-requirement banners. The plugin
 * supplies only the body, through `SettingsSectionByPluginSlot`. There is no
 * opt-out prop — a plugin component that renders `null` still yields a full
 * header (design D1).
 *
 * A disabled plugin renders chrome + a disabled notice + a re-enable
 * affordance, and NO body: the slot registry's enabled-set filter drops its
 * claims and the consumer drops its intents, so its React component is never
 * mounted (design D6).
 *
 * Chrome shows only fields `GET /api/plugins` actually returns — `PluginRow`
 * carries no `version`, `description`, `source`, or `icon`, so none are
 * rendered (design D1).
 *
 * A PROMOTED page (see `resolveSettingsPromotions`) gets a COMPACT host chrome
 * instead: `nav.label` title, `nav.description` lede, a "Provided by the <X>
 * plugin" provenance line carrying the toggle, a header pill ONLY when not
 * healthy, and id / dependsOn / dependents / slots behind a `<details>`
 * disclosure. Still host-owned — the plugin cannot opt out (design D5).
 *
 * Wave 2 (retro-ux-plugin-settings-wave-2, design D5): breadcrumb back link
 * above the card, `role="switch"` "Enabled" control, status pill ONLY when
 * unhealthy (words: Off / Not loaded / Failed to load / Needs setup / Status
 * unknown / Not available), `SettingsNotice` severity banners, `grid gap-3` body wrapper, and
 * slot claims shown only behind the per-browser "Show plugin internals"
 * Developer preference.
 *
 * See change: plugin-settings-pages, promote-model-roles-settings,
 * retro-ux-plugin-settings-wave-2.
 */

import { SettingsNotice, SettingsStatusPill } from "@blackbelt-technology/dashboard-plugin-runtime";
import {
  PluginSettingsPageProvider,
  SettingsSectionByPluginSlot,
} from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { useState } from "react";
import type { PluginToggle } from "../../hooks/usePluginToggle.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import type { PluginRow } from "../../lib/package/plugins-api.js";
import { platformLabel } from "../../lib/plugin-platform-label.js";
import type { SettingsPromotion } from "../../lib/settings-promotions.js";
import { useShowPluginInternals } from "../../lib/state/plugin-internals-pref.js";
import { CopyableErrorBlock, MissingRequirementsBlock } from "../packages/plugin-row-parts.js";
import { Advanced, BTN_PRIMARY, PageHeader, Row, Switch } from "./kit/index.js";

/** Small secondary button recipe for notice actions (`ui-contract.md`). */
const NOTICE_BTN =
  "focus-ring inline-flex min-h-[32px] items-center rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 text-[12px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-60";

/**
 * Shown in place of a plugin page when the id in the URL names no installed
 * plugin, or an installed plugin with no `settings-section` contribution.
 * Rendered above the activation index by `SettingsPanel` (design D2).
 */
export function PluginNotFoundNotice({ pluginId }: { pluginId: string }) {
  return (
    <SettingsNotice tone="warning" testId="plugin-not-found-notice">
      {i18nT("packages.noSettingsPageFor", undefined, "No settings page for")}{" "}
      <code className="px-1 py-0.5 rounded bg-[var(--bg-tertiary)] text-[var(--text-primary)]">{pluginId}</code>
    </SettingsNotice>
  );
}

/** Unicode control (Cc) + format (Cf) characters: stripped from displayName at render. */
const CONTROL_OR_FORMAT = /[\p{Cc}\p{Cf}]/gu;

/**
 * Header pill: rendered only when the plugin is NOT healthy (a healthy, enabled,
 * loaded plugin with every requirement met shows none). Explicit health check —
 * the activation-index `StatusPill` alone reads "enabled" despite unmet
 * requirements. Precedence: unknown → unsupported OS → error → off → not loaded → needs setup.
 * See change: promote-model-roles-settings (design D5), retro-ux-plugin-settings-wave-2 (A3).
 */
function PluginHealthPill({ row }: { row: PluginRow }) {
  const st = row.status;
  let pill: { tone: "neutral" | "warning" | "error"; word: string } | null = null;
  if (!st) pill = { tone: "neutral", word: i18nT("packages.pillStatusUnknown", undefined, "Status unknown") };
  else if (st.unsupportedPlatform) {
    pill = { tone: "neutral", word: i18nT("packages.pillNotAvailable", undefined, "Not available") };
  } else if (st.error) pill = { tone: "error", word: i18nT("packages.pillFailedToLoad", undefined, "Failed to load") };
  else if (!st.enabled) pill = { tone: "neutral", word: i18nT("packages.pillOff", undefined, "Off") };
  else if (!st.loaded) pill = { tone: "warning", word: i18nT("packages.pillNotLoaded", undefined, "Not loaded") };
  else if ((st.missingRequirements?.length ?? 0) > 0) {
    pill = { tone: "warning", word: i18nT("packages.pillNeedsSetup", undefined, "Needs setup") };
  }
  if (!pill) return null;
  return (
    <span data-testid="plugin-page-pill">
      <SettingsStatusPill tone={pill.tone}>{pill.word}</SettingsStatusPill>
    </span>
  );
}

/** Error / load-failure / missing-requirement banners inside the chrome card. */
function ChromeBanners({ row, toggleError }: { row: PluginRow; toggleError: string | undefined }) {
  const statusError = row.status?.error;
  return (
    <>
    {toggleError && (
      <div className="px-3 pb-2.5">
        <CopyableErrorBlock text={toggleError} testId={`plugin-toggle-error-${row.id}`} />
      </div>
    )}
    {statusError && (
      <div className="px-3 pb-2.5">
        {/* A load error is diagnostic output: one sentence + the full copyable text. */}
        <SettingsNotice tone="error" testId={`plugin-page-load-error-${row.id}`}>
          <p className="font-semibold">
            {i18nT("packages.pluginFailedToLoad", undefined, "This plugin failed to load.")}
          </p>
          <div className="mt-1.5">
            <CopyableErrorBlock text={statusError} testId={`plugin-status-error-${row.id}`} />
          </div>
        </SettingsNotice>
      </div>
    )}
    </>
  );
}

/**
 * Needs-setup pattern (add-on settings, pattern 2): ONE line saying what is missing and ONE primary action; the
 * add-on's fields stay out of the page until the requirement is met (audit F15: 20-40 fields for something that is
 * not installed). The action reveals the requirement block with its own Install / Open actions.
 * See change: redesign-settings-ux-and-onboarding (task 15.1).
 */
function NeedsSetupCard({ row, name }: { row: PluginRow; name: string }) {
  const [open, setOpen] = useState(false);
  const missing = row.status?.missingRequirements ?? [];
  return (
    <div className="space-y-3">
      <div data-testid="needs-setup" className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-4">
        <div className="min-w-[200px] flex-1">
          <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--text-primary)]">
            {i18nT("packages.notSetUpYet", undefined, "Not set up yet")}
            <SettingsStatusPill tone="neutral">{i18nT("packages.pillNeedsSetup", undefined, "Needs setup")}</SettingsStatusPill>
          </div>
          <div className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
            {i18nT("packages.needsSetupReason", { what: missing.join(", ") }, `Needs ${missing.join(", ")}.`)}
          </div>
        </div>
        <button type="button" className={BTN_PRIMARY} data-testid="setup-btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {i18nT("packages.setUpName", { name }, `Set up ${name}`)}
        </button>
      </div>
      {open && (
        <div data-testid="plugin-page-missing-requirements">
          <MissingRequirementsBlock row={row} />
        </div>
      )}
      <section className="rounded-lg border border-[var(--border-secondary)] px-3 py-2.5 text-[13px] text-[var(--text-secondary)]" data-testid="collapsed-fields">
        {i18nT("packages.settingsAfterSetup", undefined, "Settings appear after setup.")}
      </section>
    </div>
  );
}

/**
 * Real "installed and running" signal: the add-on declares something to install (a pi extension or a binary), every
 * such requirement is met, and the add-on is loaded without error. Add-ons with nothing to install show no notice.
 */
function isInstalledAndRunning(row: PluginRow): boolean {
  const st = row.status;
  if (!st?.enabled || !st.loaded || st.error) return false;
  const needed = [...(st.requirements?.piExtensions ?? []), ...(st.requirements?.binaries ?? [])];
  return needed.length > 0 && needed.every((r) => r.satisfied) && (st.missingRequirements?.length ?? 0) === 0;
}

function ReadyNote({ row, name }: { row: PluginRow; name: string }) {
  if (!isInstalledAndRunning(row)) return null;
  return (
    <SettingsNotice tone="success" testId="ready-note">
      {i18nT("packages.installedAndRunning", { name }, `${name} is installed and running.`)}
    </SettingsNotice>
  );
}

/** "Plugin changes take effect after a server restart" banner with its Restart now action. */
function RestartRequiredNotice({ toggle }: { toggle: PluginToggle }) {
  return (
    <SettingsNotice
      tone="warning"
      testId="plugin-page-restart-required"
      actions={
        <button
          type="button"
          onClick={toggle.handleRestart}
          disabled={toggle.restarting}
          className={NOTICE_BTN}
          data-testid="plugin-page-restart-now-btn"
        >
          {toggle.restarting ? "Restarting…" : "Restart now"}
        </button>
      }
    >
      {i18nT(
        "packages.pluginChangesTakeEffectAfterA",
        undefined,
        "Plugin changes take effect after a server restart.",
      )}
    </SettingsNotice>
  );
}

/**
 * The page body below the chrome: the unsupported-OS notice, the Needs-setup card, the plugin's own settings, or the
 * disabled notice that replaces them. See change: add-platform-scoped-plugin-requirements (D3).
 */
function PluginPageBody({
  row,
  title,
  isEnabled,
  isToggling,
  onEnable,
}: {
  row: PluginRow;
  title: string;
  isEnabled: boolean;
  isToggling: boolean;
  onEnable: () => void;
}) {
  if (row.status?.unsupportedPlatform) {
    // Host OS not in the manifest's `platforms`: nothing loaded, nothing to set up. A plain card, not an
    // info-tone notice (Settings shows none; see settings-no-info-notices).
    const os = platformLabel(row.status.hostPlatform);
    return (
      <div
        data-testid="plugin-page-unsupported-notice"
        className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-4 text-[13px] font-semibold text-[var(--text-primary)]"
      >
        {i18nT("packages.pluginNotAvailableOn", { os }, `Not available on ${os}`)}
      </div>
    );
  }
  if (!isEnabled) {
    return (
      <SettingsNotice
        tone="info"
        testId="plugin-page-disabled-notice"
        actions={
          <button
            type="button"
            onClick={onEnable}
            disabled={isToggling}
            className={NOTICE_BTN}
            data-testid="plugin-page-reenable-btn"
          >
            {i18nT("common.enable", undefined, "Enable")}
          </button>
        }
      >
        {i18nT(
          "packages.pluginDisabledNoSettings",
          undefined,
          "This plugin is disabled. Its settings are not available until you enable it.",
        )}
      </SettingsNotice>
    );
  }
  if ((row.status?.missingRequirements?.length ?? 0) > 0 && !row.status?.error) {
    return <NeedsSetupCard row={row} name={title} />;
  }
  return (
    <>
      <ReadyNote row={row} name={title} />
      <div className="grid grid-cols-1 gap-3" data-testid={`plugin-page-body-${row.id}`}>
        <PluginSettingsPageProvider pluginId={row.id}>
          <SettingsSectionByPluginSlot pluginId={row.id} />
        </PluginSettingsPageProvider>
      </div>
    </>
  );
}

export function PluginSettingsPage({
  row,
  toggle,
  onLeaveGuard,
  promotion,
}: {
  row: PluginRow;
  toggle: PluginToggle;
  /**
   * Called before the plugin is disabled from this page. Resolves `true` when
   * the toggle may proceed. Lets the host resolve unsaved edits BEFORE the rail
   * drops the nav child (design Open Question 3).
   */
  onLeaveGuard?: () => Promise<boolean>;
  /**
   * Leave this page. MUST route through the host's guarded navigation, not a
   * raw `navigate` (design D5a). The back link retired with the add-on header (mock
   * 2026-12-01-settings-addon-settings-patterns); kept so callers do not change.
   */
  onNavigate?: (to: string) => void;
  /**
   * Honoured nav promotion for this plugin, when any. Selects the compact
   * host chrome variant. See change: promote-model-roles-settings.
   */
  promotion?: SettingsPromotion;
}) {
  const [showInternals] = useShowPluginInternals();
  const isEnabled = row.status?.enabled !== false;
  const toggleError = toggle.toggleErrorFor(row.id);
  const slotIds = Array.from(new Set(row.claims.map((c) => c.slot))).sort();
  const showSlots = showInternals && slotIds.length > 0;

  async function requestToggle(next: boolean) {
    if (!next && onLeaveGuard && !(await onLeaveGuard())) return;
    await toggle.handleToggle(row, next);
  }

  const title = (promotion?.label ?? row.displayName).replace(CONTROL_OR_FORMAT, "");
  const enabledSwitch = (
    <Switch
      label={i18nT("packages.pluginOnLabel", { name: title }, `${title} on`)}
      checked={isEnabled}
      disabled={toggle.isToggling(row.id)}
      onChange={(next) => void requestToggle(next)}
      testId={`plugin-page-toggle-${row.id}`}
    />
  );
  const dependsOn = row.dependsOn ?? [];
  const usedBy = row.dependents ?? [];

  return (
    <div className="space-y-4" data-testid={`plugin-settings-page-${row.id}`}>
      {/* The toggle above can require a dependency cascade; without this mount
          the confirm never appears and the toggle silently no-ops, because the
          activation index (which also renders it) is not on this route. */}
      {toggle.cascadeDialog}

      {/* ONE header on every add-on page: name, one plain sentence, On/Off. The host owns it unconditionally
          (design D1): no plugin id, no "Enabled" label — those sit in Details. */}
      <div data-testid="plugin-page-chrome">
        <PageHeader
          title={title}
          description={promotion?.description ?? ""}
          actions={(
            <>
              <PluginHealthPill row={row} />
              {enabledSwitch}
            </>
          )}
        />
        <h2 hidden data-testid="plugin-page-title">{title}</h2>
        <Advanced label={i18nT("packages.pluginDetails", undefined, "Details")}>
          <Row label={i18nT("packages.pluginIdRow", undefined, "Add-on id")} testId="addon-details-id">
            <code className="font-mono text-[12px] text-[var(--text-primary)]" data-testid="plugin-page-id">{row.id}</code>
          </Row>
          <Row label={i18nT("packages.pluginNeeds", undefined, "Depends on")} testId="addon-details-deps">
            <span className="text-[13px] text-[var(--text-primary)]" data-testid="plugin-page-depends-on">
              {dependsOn.length > 0 ? dependsOn.join(", ") : i18nT("common.none", undefined, "None.")}
            </span>
          </Row>
          {usedBy.length > 0 && (
            <Row label={i18nT("packages.pluginUsedBy", undefined, "Used by")} testId="addon-details-dependents">
              <span className="text-[13px] text-[var(--text-primary)]" data-testid="plugin-page-dependents">{usedBy.join(", ")}</span>
            </Row>
          )}
          {showSlots && (
            <Row label={i18nT("packages.claimsSlots", undefined, "Contributes")} testId="addon-details-slots">
              <span className="flex flex-wrap gap-1" data-testid="plugin-page-slots">
                {slotIds.map((slot) => <code key={slot} className="px-1 py-0.5 rounded bg-[var(--bg-tertiary)] text-[12px]">{slot}</code>)}
              </span>
            </Row>
          )}
        </Advanced>
        <ChromeBanners row={row} toggleError={toggleError} />
      </div>

      {/* Enable-state is desired state; the slot registry's enabled set follows
          the SERVER's runtime snapshot, which only catches up on restart. So a
          just-enabled plugin renders chrome with an empty body until then — say
          so, rather than leaving the user staring at nothing. */}
      {toggle.restartRequired && <RestartRequiredNotice toggle={toggle} />}

      <PluginPageBody
        row={row}
        title={title}
        isEnabled={isEnabled}
        isToggling={toggle.isToggling(row.id)}
        onEnable={() => requestToggle(true)}
      />
    </div>
  );
}
