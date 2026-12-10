import type { HomeStatusModelRow } from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";
import { useId, useMemo, useState } from "react";
import { PRESET_IDS, type PresetId, resolvePreset } from "../../content/role-presets";
import { COST_BANDS, CUSTOM_ROLE_EXAMPLES, ROLE_HINTS, ROLE_NAMES, SIZE_CLASSES, type SizeClass } from "../../content/roles";
import { useT } from "../i18n";
import { applyRolePreset, DashLink, Specimen, useDashboardStatus } from "../sdk";
import { Callout, Figure, Rich, Section } from "./kit";

const NO_MODELS: readonly HomeStatusModelRow[] = [];

/** Chapter 3 — Model roles (task 3.6): size classes, per-role hints, free-form roles, preset proposals (prefill only). */
export default function ModelRolesChapter() {
  const t = useT();
  const status = useDashboardStatus();
  const [preset, setPreset] = useState<PresetId>("balanced");
  const groupId = useId();
  const models = status?.models ?? NO_MODELS;
  const resolution = useMemo(() => resolvePreset(preset, models), [preset, models]);
  const sizeLabel = (size: SizeClass | null) => (size ? size : "–");

  return (
    <>
      <h1>{t("chapter.model-roles.title")}</h1>
      <p>
        <Rich text={t("roles.intro")} />
      </p>
      <p>
        <DashLink to="/settings/default-model">{t("roles.link")}</DashLink>
      </p>

      <Section title={t("roles.size.heading")}>
        <p>{t("roles.size.intro")}</p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">{t("roles.col.size")}</th>
                <th scope="col">{t("roles.col.what")}</th>
                <th scope="col">{t("roles.col.band")}</th>
              </tr>
            </thead>
            <tbody>
              {SIZE_CLASSES.map((c) => (
                <tr key={c}>
                  <th scope="row">
                    <b className="part-letter">{c}</b> {t(`roles.size.${c}.name`)}
                  </th>
                  <td>{t(`roles.size.${c}.desc`)}</td>
                  <td>{t(`roles.size.${c}.band`, { l: COST_BANDS.L.min, m: COST_BANDS.M.min })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>{t("roles.size.unpriced")}</p>
      </Section>

      <Section title={t("roles.cards.heading")}>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">{t("roles.col.role")}</th>
                <th scope="col">{t("roles.col.purpose")}</th>
                <th scope="col">{t("roles.col.type")}</th>
                <th scope="col">{t("roles.col.size")}</th>
                <th scope="col">{t("roles.col.thinking")}</th>
                <th scope="col">{t("roles.col.requires")}</th>
              </tr>
            </thead>
            <tbody>
              {ROLE_NAMES.map((role) => {
                const hint = ROLE_HINTS[role];
                return (
                  <tr key={role} data-role={role}>
                    <th scope="row">
                      <code>@{role}</code>
                    </th>
                    <td>
                      <Rich text={t(`roles.role.${role}.purpose`)} />
                    </td>
                    <td>{t(`roles.type.${hint.type}`)}</td>
                    <td>{hint.size}</td>
                    <td>
                      <code>{hint.thinking}</code>
                    </td>
                    <td>{hint.requiresInput ? t("roles.requires.image") : t("roles.requires.none")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Figure caption={t("roles.example.caption")}>
          <Specimen of="model-roles" fixture="assigned" />
        </Figure>
      </Section>

      <Section title={t("roles.custom.heading")}>
        <p>
          <Rich text={t("roles.custom.body", { first: CUSTOM_ROLE_EXAMPLES[0], second: CUSTOM_ROLE_EXAMPLES[1] })} />
        </p>
      </Section>

      <Section title={t("roles.presets.heading")}>
        <p>
          <Rich text={t("roles.presets.intro")} />
        </p>
        <div role="radiogroup" aria-labelledby={groupId} className="preset-group">
          <span id={groupId} className="preset-label">
            {t("roles.presets.label")}
          </span>
          {PRESET_IDS.map((id) => (
            <label key={id} className={id === preset ? "preset-option preset-selected" : "preset-option"}>
              <input type="radio" name="role-preset" value={id} checked={id === preset} onChange={() => setPreset(id)} />
              <strong>{t(`roles.preset.${id}.name`)}</strong>
              <span>{t(`roles.preset.${id}.desc`)}</span>
            </label>
          ))}
        </div>

        {models.length === 0 ? (
          <Callout>
            <Rich text={t("roles.presets.noModels")} /> <DashLink to="/settings/providers">{t("roles.presets.connect")}</DashLink>
          </Callout>
        ) : (
          <div className="table-wrap">
            <table data-testid="preset-preview">
              <caption>{t("roles.presets.preview", { preset: t(`roles.preset.${preset}.name`) })}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("roles.col.role")}</th>
                  <th scope="col">{t("roles.col.model")}</th>
                  <th scope="col">{t("roles.col.size")}</th>
                </tr>
              </thead>
              <tbody>
                {ROLE_NAMES.map((role) => {
                  const pick = resolution.picks[role];
                  return (
                    <tr key={role} data-role={role}>
                      <th scope="row">
                        <code>@{role}</code>
                      </th>
                      <td>{pick ? <code>{pick.ref}</code> : t("roles.presets.none")}</td>
                      <td>{sizeLabel(pick?.size ?? null)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {resolution.unresolved.length > 0 && models.length > 0 ? (
          <p>{t("roles.presets.unresolved", { roles: resolution.unresolved.map((r) => `@${r}`).join(", ") })}</p>
        ) : null}
        <p>
          <button type="button" className="action-button" disabled={Object.keys(resolution.roles).length === 0} onClick={() => applyRolePreset(resolution.roles)}>
            {t("roles.presets.apply")}
          </button>
        </p>
        <Callout>
          <Rich text={t("roles.presets.applyNote")} />
        </Callout>
      </Section>
    </>
  );
}
