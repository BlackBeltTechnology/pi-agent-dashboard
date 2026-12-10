/**
 * Thin REST client for the skill-search settings endpoints (same-origin) and the adapter from the server's
 * GET shape to the view model the section renders.
 * See change: add-context-manager-skill-search (task 10.2).
 */
export const CONFIG_URL = "/api/plugins/skill-search-settings/config";

/** The server's GET response (see src/server/index.ts). */
export interface ServerConfig {
  file: string;
  exists: boolean;
  corrupt: boolean;
  enabled: boolean;
  pinned: string[];
  hint: boolean;
  isDefault: { enabled: boolean; pinned: boolean; hint: boolean };
  defaults: { pinned: string[] };
  envOverride: { set: boolean; value?: string };
  contextManagerInstalled: boolean | null;
  picker: { skills: { name: string; description: string; valid: boolean; reason?: string }[]; scanFailed: boolean };
}

export type Draft = { enabled?: boolean; pinned?: string[]; hint?: boolean };

export interface SkillSearchConfig {
  filePath: string;
  /** Keys present in the global file's `skills` object (absent = default). */
  skills: Draft;
  defaults: { enabled: boolean; pinned: string[]; hint: boolean };
  picker: { name: string; description: string; invalid?: string }[];
  corrupt: boolean;
  contextManagerInstalled: boolean | null;
  envOverride: string | null;
  scanFailed: boolean;
}

export function toView(c: ServerConfig): SkillSearchConfig {
  const skills: Draft = {};
  if (!c.isDefault.enabled) skills.enabled = c.enabled;
  if (!c.isDefault.pinned) skills.pinned = c.pinned;
  if (!c.isDefault.hint) skills.hint = c.hint;
  return {
    filePath: c.file,
    skills,
    defaults: { enabled: false, pinned: c.defaults.pinned, hint: true },
    picker: c.picker.skills.map((s) => ({ name: s.name, description: s.description, ...(s.valid ? {} : { invalid: s.reason ?? "invalid" }) })),
    corrupt: c.corrupt,
    contextManagerInstalled: c.contextManagerInstalled,
    envOverride: c.envOverride.set ? (c.envOverride.value ?? "") : null,
    scanFailed: c.picker.scanFailed,
  };
}

async function parseJson<T>(res: Response): Promise<T> {
  const ct = res.headers.get("content-type") ?? "";
  if (!ct.includes("application/json")) throw new Error(`HTTP ${res.status}`);
  const json = (await res.json()) as T & { error?: string; errors?: { key: string; error: string }[] };
  if (!res.ok) throw new Error(json?.errors?.map((e) => `${e.key}: ${e.error}`).join("; ") || json?.error || `HTTP ${res.status}`);
  return json;
}

export async function getConfig(apiBase = "", signal?: AbortSignal): Promise<SkillSearchConfig> {
  return toView(await parseJson<ServerConfig>(await fetch(`${apiBase}${CONFIG_URL}`, { signal })));
}

export async function putConfig(draft: Draft, apiBase = ""): Promise<void> {
  await parseJson(await fetch(`${apiBase}${CONFIG_URL}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft) }));
}
