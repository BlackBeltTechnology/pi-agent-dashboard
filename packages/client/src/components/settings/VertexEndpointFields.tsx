/**
 * Project + Region of a Vertex AI API key, as the `baseUrl` pi sends requests
 * to (`<r>-aiplatform.googleapis.com/v1/projects/<p>/locations/<r>`). Region is
 * disabled until Project is set; Project must be a valid Google project id
 * (inline error, `onInvalidChange(true)` keeps Save disabled). Any other
 * `baseUrl` (set under Advanced) disables both fields.
 *
 * Owns no write: `onChange(url)` reports a Vertex-form URL, `undefined` to
 * remove one, `null` while the input is not buildable.
 *
 * See change: add-provider-advanced-settings (D5).
 */

import { SelectField, TextField } from "@blackbelt-technology/dashboard-plugin-runtime";
import {
  buildVertexBaseUrl,
  parseVertexBaseUrl,
  VERTEX_REGION_OTHER_PATTERN,
  VERTEX_REGIONS,
  validateVertexProject,
} from "@blackbelt-technology/pi-dashboard-shared/vertex-regions.js";
import { useEffect, useRef, useState } from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";

export function VertexEndpointFields({ baseUrl, readOnly, onChange, onInvalidChange }: {
  baseUrl: string | undefined;
  readOnly?: boolean;
  onChange: (baseUrl: string | undefined | null) => void;
  onInvalidChange?: (invalid: boolean) => void;
}) {
  // Seeded once from the stored URL; afterwards the inputs are the source.
  const seed = useRef(parseVertexBaseUrl(baseUrl ?? "")).current;
  const [project, setProject] = useState(seed?.project ?? "");
  const [choice, setChoice] = useState(() =>
    seed === null ? "global" : seed.region === "global" || VERTEX_REGIONS.includes(seed.region) ? seed.region : "other");
  const [other, setOther] = useState(() =>
    seed !== null && seed.region !== "global" && !VERTEX_REGIONS.includes(seed.region) ? seed.region : "");

  const foreign = !!baseUrl && parseVertexBaseUrl(baseUrl) === null;
  const projectTrim = project.trim();
  const region = choice === "other" ? other.trim() : choice;
  const projectError = projectTrim !== "" && !validateVertexProject(projectTrim);
  const regionError = choice === "other" && other.trim() !== "" && !VERTEX_REGION_OTHER_PATTERN.test(other.trim());
  const invalid = !foreign && (projectError || regionError || (projectTrim !== "" && buildVertexBaseUrl(projectTrim, region) === null));
  const disabled = foreign || readOnly === true;

  const invalidCb = useRef(onInvalidChange);
  invalidCb.current = onInvalidChange;
  useEffect(() => {
    invalidCb.current?.(invalid);
  }, [invalid]);

  const push = (p: string, r: string) => {
    const proj = p.trim();
    onChange(proj === "" ? undefined : buildVertexBaseUrl(proj, r));
  };

  return (
    <div className="space-y-3" data-testid="env-vertex-endpoint">
      <TextField label={i18nT("providerEnv.project", undefined, "Project")}
        hint={foreign ? i18nT("providerEnv.endpointUnderAdvanced", undefined, "Endpoint URL set under Advanced") : null}
        mono value={project} disabled={disabled} placeholder="my-project-123"
        error={projectError ? i18nT("providerEnv.projectInvalid", undefined, "Not a valid Google Cloud project id (6-30 lowercase letters, digits, hyphens).") : null}
        onChange={(v) => { setProject(v); push(v, region); }}
        testIds={{ control: "env-field-vertexProject", error: "env-vertex-project-error" }} />
      <SelectField label={i18nT("providerEnv.region", undefined, "Region")} hint={null} value={choice}
        disabled={disabled || projectTrim === ""}
        onChange={(v) => { setChoice(v); push(project, v === "other" ? other.trim() : v); }}
        testIds={{ control: "env-field-vertexRegion" }}
        options={[
          { value: "global", label: "global" },
          ...VERTEX_REGIONS.map((r) => ({ value: r, label: r })),
          { value: "other", label: i18nT("providerEnv.regionOther", undefined, "Other") },
        ]} />
      {choice === "other" ? (
        <TextField label={i18nT("providerEnv.regionOtherLabel", undefined, "Other region")} hint={null} mono value={other}
          disabled={disabled || projectTrim === ""} placeholder="me-central2"
          error={regionError ? i18nT("providerEnv.regionInvalid", undefined, "Use a region id such as me-central2.") : null}
          onChange={(v) => { setOther(v); push(project, v.trim()); }}
          testIds={{ control: "env-field-vertexRegionOther", error: "env-vertex-region-error" }} />
      ) : null}
    </div>
  );
}
