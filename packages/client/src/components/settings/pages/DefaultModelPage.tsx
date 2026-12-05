// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).

import { RoleRef } from "@blackbelt-technology/dashboard-plugin-runtime";
import { t as i18nT, useI18n } from "../../../lib/i18n/i18n.js";
import { roleDefaultView } from "../../../lib/roles/useRolesSnapshot.js";
import { ModelSelector } from "../ModelSelector.js";
import { ThinkingLevelSelector } from "../ThinkingLevelSelector.js";
import { useConfigPage } from "./page-context.js";
import { Section } from "./page-parts.js";

export function DefaultModelPage() {
  const { t } = useI18n();
  const { catalogueLoading, catalogueUnavailable, config, defaultModelOptions, piMirror, rolesSnapshot, update } = useConfigPage();
  return (
    <>
      <Section title="Model for new sessions">
                  <div className="rounded border px-3 py-2.5 bg-[var(--severity-info-bg)] border-[var(--severity-info-border)]">
                    <div className="flex items-center justify-between">
                      <label className="text-sm font-medium text-[var(--severity-info-fg)]">{t("settings.defaultModel", undefined, "Default model")}</label>
                      <div className="flex items-center gap-2">
                        <ModelSelector
                          current={config.defaultModel || undefined}
                          models={defaultModelOptions}
                          allowRoles
                          onSelect={(v) => {
                            // A role pick adopts the role's level ("" = no explicit override).
                            // See change: default-model-follows-role (D2).
                            update((c) => { c.defaultModel = v; if (v.startsWith("@")) c.defaultThinkingLevel = ""; });
                            rolesSnapshot.refetch();
                          }}
                        />
                        {(() => {
                          // Thinking-level control paired with the Default Model. Levels
                          // derive from the selected model's supportedThinkingLevels (same
                          // source the composer uses). No model selected → locked to `off`:
                          // only `off` renders and selection is a persistence no-op (the
                          // field stays "", never a spurious `off`). See change:
                          // add-default-thinking-level.
                          // A role default is never locked: while the field is empty it shows
                          // the role-derived level tagged `role` (or a `role` placeholder when
                          // unknown). See change: default-model-follows-role (D3).
                          const roleView = roleDefaultView(config.defaultModel, rolesSnapshot.liveRows);
                          const effectiveModel = roleView ? roleView.model : config.defaultModel;
                          const selected = effectiveModel
                            ? defaultModelOptions.find((m) => `${m.provider}/${m.id}` === effectiveModel)
                            : undefined;
                          const locked = !config.defaultModel;
                          if (roleView) {
                            const roleLabel = i18nT("settings.defaultModelRoleTag", undefined, "role");
                            const fromRole = !config.defaultThinkingLevel;
                            return (
                              <ThinkingLevelSelector
                                current={config.defaultThinkingLevel || roleView.level}
                                placeholder={roleLabel}
                                tag={fromRole && roleView.level ? roleLabel : undefined}
                                supportedLevels={selected?.supportedThinkingLevels}
                                onSelect={(v) => update((c) => { c.defaultThinkingLevel = v; })}
                              />
                            );
                          }
                          return (
                            <ThinkingLevelSelector
                              current={config.defaultThinkingLevel || "off"}
                              supportedLevels={locked ? ["off"] : selected?.supportedThinkingLevels}
                              onSelect={(v) => { if (!locked) update((c) => { c.defaultThinkingLevel = v; }); }}
                            />
                          );
                        })()}
                      </div>
                    </div>
                    {/* Catalogue states render HERE, beside the control: the
                        selector trigger is disabled while its list is empty, so
                        an in-picker state would be unreachable.
                        See change: settings-default-model-without-session. */}
                    {catalogueLoading && (
                      <p className="mt-1 text-xs text-[var(--text-tertiary)]" data-testid="default-model-catalogue-loading">
                        {i18nT("settings.modelCatalogueLoading", undefined, "Loading model catalogue…")}
                      </p>
                    )}
                    {catalogueUnavailable && (
                      <p className="mt-1 text-xs text-[var(--severity-warning-fg)]" data-testid="default-model-catalogue-unavailable">
                        {i18nT("settings.modelCatalogueUnavailable", undefined, "The model catalogue could not be loaded. Only models reported by connected sessions are listed.")}
                      </p>
                    )}
                    {piMirror && !piMirror.ok && (
                      <p className="mt-1 text-xs text-[var(--severity-warning-fg)]" data-testid="default-model-pi-mirror-warning">
                        {i18nT("settings.piMirrorFailed", { error: piMirror.error ?? "error" }, `Saved, but pi's own default model could not be updated (${piMirror.error ?? "error"}). Use "Apply dashboard default to pi" on Settings → pi → pi settings.`)}
                      </p>
                    )}
                    {(() => {
                      // Follow hint / dangling notice for an `@role` default: model from the
                      // live group, preset name from the active named group. Roles API absent
                      // → nothing. See change: default-model-follows-role (D3).
                      const view = rolesSnapshot.liveRows ? roleDefaultView(config.defaultModel, rolesSnapshot.liveRows) : null;
                      if (!view) return null;
                      const preset = rolesSnapshot.activePreset;
                      const presetName = preset ? <span className="font-medium text-[var(--text-primary)]">{preset}</span> : null;
                      const refLabels = {
                        noModel: i18nT("common.noModelAssigned", undefined, "No model assigned"),
                        thinking: i18nT("common.roleRefThinking", undefined, "thinking"),
                      };
                      if (view.model) {
                        return (
                          <p className="mt-1 text-xs text-[var(--text-secondary)] flex flex-wrap items-center gap-1" data-testid="default-model-follows">
                            <span>{i18nT("settings.defaultModelFollows", undefined, "Follows")}</span>
                            <RoleRef role={`@${view.role}`} model={view.model} labels={refLabels} />
                            {presetName && <span>{i18nT("settings.defaultModelInPreset", undefined, "in preset")} {presetName}.</span>}
                            <span>{i18nT("settings.defaultModelFollowsTail", undefined, "Switching preset changes the model for the next new session.")}</span>
                          </p>
                        );
                      }
                      return (
                        <p className="mt-1 text-xs text-[var(--severity-warning-fg)] flex flex-wrap items-center gap-1" data-testid="default-model-dangling">
                          <RoleRef role={`@${view.role}`} labels={refLabels} />
                          <span>
                            {presetName
                              ? <>{i18nT("settings.defaultModelDanglingInPreset", undefined, "has no model in preset")} {presetName}.</>
                              : i18nT("settings.defaultModelDanglingLive", undefined, "has no model assigned.")}
                          </span>
                          <span>{i18nT("settings.defaultModelDanglingTail", undefined, "New sessions use pi's own default model until it is assigned.")}</span>
                        </p>
                      );
                    })()}
                    {/* `unresolved-role` is covered by the dangling notice (one notice per condition). */}
                    {piMirror?.ok && piMirror.skipped === "no-provider-separator" && (
                      <p className="mt-1 text-xs text-[var(--text-tertiary)]" data-testid="default-model-pi-mirror-skipped">
                        {i18nT("settings.piMirrorSkipped", undefined, "Saved. pi's own default model was not updated because the model id has no provider prefix.")}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-[var(--text-tertiary)]">
                      {i18nT("settings.hint.defaultModel", undefined, "Applied only to brand-new sessions. A resumed session keeps the model it was started with. Leave empty to use pi's own default.")}
                    </p>
                  </div>
      </Section>
    </>
  );
}
