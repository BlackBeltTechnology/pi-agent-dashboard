/**
 * Vertex AI API-key endpoint: the Project/Region a key is bound to, as the
 * `baseUrl` pi sends requests to (pi's key client sends no project/location).
 *
 * Source of the region list: Google's Vertex generative-AI locations page,
 * {@link VERTEX_REGIONS_SOURCE_URL}. No `us`/`eu` multi-regions (no regional
 * `baseUrl` form exists for them).
 *
 * See change: add-provider-advanced-settings (D5).
 */

export const VERTEX_REGIONS_SOURCE_URL = "https://cloud.google.com/vertex-ai/generative-ai/docs/learn/locations";

/** Concrete regions Google lists (besides `global`). */
export const VERTEX_REGIONS: readonly string[] = [
  "asia-east1",
  "asia-east2",
  "asia-northeast1",
  "asia-northeast3",
  "asia-south1",
  "asia-southeast1",
  "australia-southeast1",
  "europe-central2",
  "europe-north1",
  "europe-southwest1",
  "europe-west1",
  "europe-west2",
  "europe-west3",
  "europe-west4",
  "europe-west6",
  "europe-west8",
  "europe-west9",
  "me-central1",
  "me-central2",
  "me-west1",
  "northamerica-northeast1",
  "southamerica-east1",
  "us-central1",
  "us-east1",
  "us-east4",
  "us-east5",
  "us-south1",
  "us-west1",
  "us-west4",
];

/** Region typed under "Other". */
export const VERTEX_REGION_OTHER_PATTERN = /^[a-z]+-[a-z]+[0-9]+$/;
/** Google's project-id rule: 6-30 chars, starts with a letter, no trailing hyphen. */
export const VERTEX_PROJECT_PATTERN = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;

const GLOBAL_HOST = "aiplatform.googleapis.com";

export function validateVertexProject(project: string): boolean {
  return VERTEX_PROJECT_PATTERN.test(project);
}

export function validateVertexRegion(region: string): boolean {
  return region === "global" || VERTEX_REGION_OTHER_PATTERN.test(region);
}

/** The `baseUrl` for a Project/Region, or `null` when either is invalid. */
export function buildVertexBaseUrl(project: string, region: string): string | null {
  if (!validateVertexProject(project) || !validateVertexRegion(region)) return null;
  const host = region === "global" ? GLOBAL_HOST : `${region}-${GLOBAL_HOST}`;
  return `https://${host}/v1/projects/${project}/locations/${region}`;
}

/** Project/Region of a Vertex-form `baseUrl` (either form), or `null` for anything else. */
export function parseVertexBaseUrl(url: string): { project: string; region: string } | null {
  const m = /^https:\/\/(?:([a-z]+-[a-z]+[0-9]+)-)?aiplatform\.googleapis\.com\/v1\/projects\/([^/]+)\/locations\/([^/]+)$/.exec(url.trim());
  if (!m) return null;
  const [, hostRegion, project, region] = m;
  if ((hostRegion ?? "global") !== region) return null;
  return buildVertexBaseUrl(project, region) ? { project, region } : null;
}

/** Whether `url` targets Google's Vertex host (empty/global or `<r>-` regional), in any path form. */
export function isVertexBaseUrl(url: string): boolean {
  return /^https:\/\/(?:[a-z]+-[a-z]+[0-9]+-)?aiplatform\.googleapis\.com(?:\/|$)/.test(url.trim());
}
