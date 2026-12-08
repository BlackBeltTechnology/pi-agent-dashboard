// Models › Default model & roles: the ONE home of the Default model. See change: redesign-settings-ux-and-onboarding (task 10.3).

import { RoleRef, SettingsNotice, SettingsStatusPill } from "@blackbelt-technology/dashboard-plugin-runtime";
import { PluginSettingsPageProvider, SettingsSectionByPluginSlot } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { t as i18nT, useI18n } from "../../../lib/i18n/i18n.js";
import { roleDefaultView } from "../../../lib/roles/useRolesSnapshot.js";
import { Advanced, BTN, Section as KitSection, Row } from "../kit/index.js";
import { ModelSelector } from "../ModelSelector.js";
import { ThinkingLevelSelector } from "../ThinkingLevelSelector.js";
import { useConfigPage } from "./page-context.js";
import { RowSwitch } from "./RowControls.js";

/** The model the "No default model yet" notice offers. */
const RECOMMENDED_DEFAULT_MODEL = "anthropic/claude-sonnet-5-5";

export function DefaultModelPage() {
  const { t } = useI18n();
  const { catalogueLoading, catalogueUnavailable, config, defaultModelOptions, piMirror, pluginRows, pluginToggle, rolesSnapshot, update } = useConfigPage();
  const rolesRow = pluginRows.find((r) => r.id === "roles");
  const rolesOn = !!rolesRow && rolesRow.status?.enabled !== false;
  const recommendedLabel = RECOMMENDED_DEFAULT_MODEL.split("/").slice(1).join("/");
  // A role pick adopts the role's level ("" = no explicit override). See change: default-model-follows-role (D2).
  const pick = (v: string) => {
    update((c) => { c.defaultModel = v; if (v.startsWith("@")) c.defaultThinkingLevel = ""; });
    rolesSnapshot.refetch();
  };
  // Thinking levels derive from the selected model's supportedThinkingLevels (the composer's source).
  // No model → locked to `off`; a role default is never locked and shows the role-derived level.
  // See changes: add-default-thinking-level, default-model-follows-role (D3).
  const roleView = roleDefaultView(config.defaultModel, rolesSnapshot.liveRows);
  const effectiveModel = roleView ? roleView.model : config.defaultModel;
  const selected = effectiveModel ? defaultModelOptions.find((m) => `${m.provider}/${m.id}` === effectiveModel) : undefined;
  const locked = !config.defaultModel;
  const view = rolesSnapshot.liveRows ? roleDefaultView(config.defaultModel, rolesSnapshot.liveRows) : null;
  const preset = rolesSnapshot.activePreset;
  const presetName = preset ? <span className="font-medium text-[var(--text-primary)]">{preset}</span> : null;
  const refLabels = {
    noModel: i18nT("common.noModelAssigned", undefined, "No model assigned"),
    thinking: i18nT("common.roleRefThinking", undefined, "thinking"),
  };
  return (
    <>
      {!config.defaultModel && (
        <div className="mb-4">
          <SettingsNotice
            tone="warning"
            testId="no-default-model"
            role="alert"
            actions={<button type="button" className={BTN} data-testid="use-recommended" onClick={() => pick(RECOMMENDED_DEFAULT_MODEL)}>{t("settings.useRecommendedModel", { model: recommendedLabel }, `Use ${recommendedLabel}`)}</button>}
          >
            {t("settings.noDefaultModel", undefined, "No default model yet. New sessions cannot start.")}
          </SettingsNotice>
        </div>
      )}
      <KitSection
        title={t("settings.defaultModel", undefined, "Default model")}
        testId="default-model-card"
        help={t("settings.defaultModelSectionHelp", undefined, "One setting for new sessions, the model proxy and pi's own startup. New sessions use it; the Model proxy follows it for requests without a model; pi's settings file stays in sync.")}
      >
        <Row
          label={t("settings.defaultModel", undefined, "Default model")}
          testId="default-model"
          keyName="defaultModel"
          help={i18nT("settings.hint.defaultModel", undefined, "Applied only to brand-new sessions. A resumed session keeps the model it was started with. Leave empty to use pi's own default.")}
          status={config.defaultModel ? undefined : <SettingsStatusPill tone="warning">{t("settings.notSet", undefined, "Not set")}</SettingsStatusPill>}
        >
          <ModelSelector current={config.defaultModel || undefined} models={defaultModelOptions} allowRoles onSelect={pick} />
        </Row>
        <Row
          label={t("settings.thinkingLevel", undefined, "Thinking level")}
          testId="thinking"
          keyName="defaultThinkingLevel"
          help={t("settings.thinkingLevelHelp", undefined, "How hard the model thinks before it answers.")}
        >
          {roleView ? (
            <ThinkingLevelSelector
              current={config.defaultThinkingLevel || roleView.level}
              placeholder={i18nT("settings.defaultModelRoleTag", undefined, "role")}
              tag={!config.defaultThinkingLevel && roleView.level ? i18nT("settings.defaultModelRoleTag", undefined, "role") : undefined}
              supportedLevels={selected?.supportedThinkingLevels}
              onSelect={(v) => update((c) => { c.defaultThinkingLevel = v; })}
            />
          ) : (
            <ThinkingLevelSelector
              current={config.defaultThinkingLevel || "off"}
              supportedLevels={locked ? ["off"] : selected?.supportedThinkingLevels}
              onSelect={(v) => { if (!locked) update((c) => { c.defaultThinkingLevel = v; }); }}
            />
          )}
        </Row>
        {/* Catalogue states render beside the control: the selector trigger is disabled while its list is
            empty, so an in-picker state would be unreachable. See change: settings-default-model-without-session. */}
        {catalogueLoading && (
          <p className="text-[12px] text-[var(--text-secondary)]" data-testid="default-model-catalogue-loading">
            {i18nT("settings.modelCatalogueLoading", undefined, "Loading model catalogue…")}
          </p>
        )}
        {catalogueUnavailable && (
          <p className="text-[12px] text-[var(--severity-warning-fg)]" data-testid="default-model-catalogue-unavailable">
            {i18nT("settings.modelCatalogueUnavailable", undefined, "The model catalogue could not be loaded. Only models reported by connected sessions are listed.")}
          </p>
        )}
        {piMirror && !piMirror.ok && (
          <p className="text-[12px] text-[var(--severity-warning-fg)]" data-testid="default-model-pi-mirror-warning">
            {i18nT("settings.piMirrorFailed", { error: piMirror.error ?? "error" }, `Saved, but pi's own default model could not be updated (${piMirror.error ?? "error"}). Use "Apply dashboard default to pi" on Settings → pi → pi settings.`)}
          </p>
        )}
        {/* Follow hint / dangling notice for an `@role` default. Roles API absent → nothing. */}
        {view?.model && (
          <p className="flex flex-wrap items-center gap-1 text-[12px] text-[var(--text-secondary)]" data-testid="default-model-follows">
            <span>{i18nT("settings.defaultModelFollows", undefined, "Follows")}</span>
            <RoleRef role={`@${view.role}`} model={view.model} labels={refLabels} />
            {presetName && <span>{i18nT("settings.defaultModelInPreset", undefined, "in preset")} {presetName}.</span>}
            <span>{i18nT("settings.defaultModelFollowsTail", undefined, "Switching preset changes the model for the next new session.")}</span>
          </p>
        )}
        {view && !view.model && (
          <p className="flex flex-wrap items-center gap-1 text-[12px] text-[var(--severity-warning-fg)]" data-testid="default-model-dangling">
            <RoleRef role={`@${view.role}`} labels={refLabels} />
            <span>
              {presetName
                ? <>{i18nT("settings.defaultModelDanglingInPreset", undefined, "has no model in preset")} {presetName}.</>
                : i18nT("settings.defaultModelDanglingLive", undefined, "has no model assigned.")}
            </span>
            <span>{i18nT("settings.defaultModelDanglingTail", undefined, "New sessions use pi's own default model until it is assigned.")}</span>
          </p>
        )}
        {/* `unresolved-role` is covered by the dangling notice (one notice per condition). */}
        {piMirror?.ok && piMirror.skipped === "no-provider-separator" && (
          <p className="text-[12px] text-[var(--text-secondary)]" data-testid="default-model-pi-mirror-skipped">
            {i18nT("settings.piMirrorSkipped", undefined, "Saved. pi's own default model was not updated because the model id has no provider prefix.")}
          </p>
        )}
      </KitSection>
      {rolesRow && rolesOn && (
        <KitSection
          title={t("settings.roles", undefined, "Roles")}
          testId="roles-card"
          help={t(
            "settings.rolesHelp",
            undefined,
            "Every role uses the Default model until you pick a model for it.",
          )}
          flush
        >
          <div data-testid="plugin-page-body-roles">
            <PluginSettingsPageProvider pluginId={rolesRow.id}>
              <SettingsSectionByPluginSlot pluginId={rolesRow.id} />
            </PluginSettingsPageProvider>
          </div>
        </KitSection>
      )}
      {rolesRow && (
        <Advanced count={1}>
          <RowSwitch
            label={t("settings.rolesAddon", undefined, "Roles add-on")}
            testId="roles-addon"
            help={t("settings.rolesAddonHelp", undefined, "Turn off to stop agents and flows from resolving @roles. Provided by the Roles plugin.")}
            checked={rolesOn}
            disabled={pluginToggle.isToggling(rolesRow.id)}
            onChange={(next) => void pluginToggle.handleToggle(rolesRow, next)}
          />
        </Advanced>
      )}
    </>
  );
}
