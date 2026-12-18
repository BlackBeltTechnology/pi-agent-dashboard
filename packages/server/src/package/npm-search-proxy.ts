/**
 * Cached proxy for npm registry search (keywords:pi-package) and README fetch.
 */

import type { PackageMetaResponse, PackagePart } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";

const NPM_SEARCH_URL = "https://registry.npmjs.org/-/v1/search";
const NPM_REGISTRY_URL = "https://registry.npmjs.org";
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const SEARCH_SIZE = 250;

interface CacheEntry<T> {
  data: T;
  timestamp: number;
}

const searchCache = new Map<string, CacheEntry<any>>();
const readmeCache = new Map<string, CacheEntry<any>>();

function isFresh<T>(entry: CacheEntry<T> | undefined): entry is CacheEntry<T> {
  return entry !== undefined && Date.now() - entry.timestamp < CACHE_TTL_MS;
}

/** Type keywords to match (same logic as pi.dev/packages) */
const TYPE_KEYWORDS: Record<string, string[]> = {
  extension: ["extension", "pi-extension", "extensions"],
  skill: ["skill", "pi-skill", "skills"],
  theme: ["theme", "pi-theme", "themes"],
  prompt: ["prompt", "pi-prompt", "prompts"],
  // Dashboard plugins: findable by the manifest-package keyword. See change: decouple-plugins-from-core (5.12).
  "dashboard-plugin": ["pi-dashboard-plugin"],
};

function extractTypes(keywords: string[]): string[] {
  const lc = keywords.map((k) => k.toLowerCase());
  const types: string[] = [];
  for (const [type, matchers] of Object.entries(TYPE_KEYWORDS)) {
    if (lc.some((k) => matchers.includes(k))) types.push(type);
  }
  return types;
}

export interface NpmSearchOptions {
  query?: string;
  type?: string;
}

interface NpmPackageSearchResult {
  name: string;
  description?: string;
  version: string;
  keywords: string[];
  date: string;
  publisher?: { username: string; email?: string };
  links?: { npm?: string; homepage?: string; repository?: string };
  downloads?: { weekly: number; monthly: number };
  types: string[];
}

export interface NpmSearchResult {
  packages: NpmPackageSearchResult[];
  total: number;
}

export async function searchPackages(options: NpmSearchOptions = {}): Promise<NpmSearchResult> {
  const { query = "", type } = options;
  const cacheKey = `${query}::${type ?? ""}`;

  const cached = searchCache.get(cacheKey);
  if (isFresh(cached)) return cached.data;

  // Build search text. `type=dashboard-plugin` searches the dashboard-plugin keyword instead of
  // `pi-package`; every other type keeps the default.
  let text = type === "dashboard-plugin" ? "keywords:pi-dashboard-plugin" : "keywords:pi-package";
  if (query.trim()) text += ` ${query.trim()}`;

  const url = `${NPM_SEARCH_URL}?text=${encodeURIComponent(text)}&size=${SEARCH_SIZE}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`npm search failed: ${res.status}`);

  const json = await res.json();
  let packages: NpmPackageSearchResult[] = (json.objects ?? []).map((obj: any) => {
    const pkg = obj.package ?? {};
    const keywords = pkg.keywords ?? [];
    return {
      name: pkg.name,
      description: pkg.description,
      version: pkg.version,
      keywords,
      date: pkg.date,
      publisher: pkg.publisher,
      links: pkg.links,
      downloads: obj.downloads,
      types: extractTypes(keywords),
    };
  });

  // Filter by type if requested
  if (type) {
    packages = packages.filter((p) => p.types.includes(type));
  }

  const result: NpmSearchResult = { packages, total: packages.length };

  searchCache.set(cacheKey, { data: result, timestamp: Date.now() });
  return result;
}

export interface NpmReadmeResult {
  readme: string;
  name: string;
  version: string;
}

export async function fetchReadme(packageName: string): Promise<NpmReadmeResult> {
  const cached = readmeCache.get(packageName);
  if (isFresh(cached)) return cached.data;

  const url = `${NPM_REGISTRY_URL}/${encodeURIComponent(packageName)}`;
  const res = await fetch(url);
  if (!res.ok) {
    if (res.status === 404) throw new PackageNotFoundError(packageName);
    throw new Error(`npm registry fetch failed: ${res.status}`);
  }

  const json = await res.json();
  const result: NpmReadmeResult = {
    readme: json.readme ?? "",
    name: json.name ?? packageName,
    version: json["dist-tags"]?.latest ?? json.version ?? "unknown",
  };

  readmeCache.set(packageName, { data: result, timestamp: Date.now() });
  return result;
}

export class PackageNotFoundError extends Error {
  constructor(name: string) {
    super(`Package not found: ${name}`);
    this.name = "PackageNotFoundError";
  }
}

// ── Lightweight metadata helpers for recommended-extensions enrichment ──

/** One wire type with `GET /api/packages/meta`. See change: addons-package-details-dialog. */
export type PackageMeta = PackageMetaResponse;

/**
 * Derive skill ids from a package.json `pi.skills` array. The skill id is
 * the final path segment (the SKILL.md directory name, e.g.
 * `.pi/skills/document-converter` -> `document-converter`).
 *
 * Convention container dirs (`skills` / `skill`) are skipped: they hold
 * multiple SKILL.md subfolders whose individual ids cannot be resolved from
 * the path alone (that needs a file listing of the published tarball).
 * Packages that point `pi.skills` at a specific skill directory resolve
 * correctly; packages that point at a `skills/` container yield no derived
 * ids (better than reporting the meaningless name "skills").
 *
 * Returns `undefined` when no resolvable skill ids remain.
 */
export function deriveSkillIds(piSkills: unknown): string[] | undefined {
  if (!Array.isArray(piSkills)) return undefined;
  const ids = piSkills
    .filter((s): s is string => typeof s === "string")
    .map((s) => s.split("/").filter(Boolean).pop() ?? "")
    .filter(Boolean)
    .filter((id) => {
      const lower = id.toLowerCase();
      return lower !== "skills" && lower !== "skill";
    });
  return ids.length ? ids : undefined;
}

/** `gh:` keys only (`fetchGithubPackageJson`). npm metadata lives in `npmMetaCache`. */
const metaCache = new Map<string, CacheEntry<PackageMeta | null>>();

export type PackageMetaResult =
  | { ok: true; meta: PackageMeta }
  | { ok: false; status: 404 | 502; reason: string };

/** Upper bound of `npmMetaCache` (insertion order; oldest evicted first). */
export const NPM_META_CACHE_MAX = 500;

/** npm `/latest` results — successes AND failures — for the TTL. Shared by `fetchPackageMeta`. */
const npmMetaCache = new Map<string, CacheEntry<PackageMetaResult>>();
const npmMetaInFlight = new Map<string, Promise<PackageMetaResult>>();

/** Number of entries in the npm metadata cache (for tests). */
export function npmMetaCacheSize(): number {
  return npmMetaCache.size;
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v : undefined;
}

function parseRepository(v: unknown): PackageMeta["repository"] {
  if (typeof v === "string") return v.trim() ? { url: v } : undefined;
  if (v && typeof v === "object") {
    const url = str((v as any).url);
    if (!url) return undefined;
    const directory = str((v as any).directory);
    return directory ? { url, directory } : { url };
  }
  return undefined;
}

function parseParts(json: any): PackagePart[] | undefined {
  const parts: PackagePart[] = [];
  const pi = json?.pi;
  if (pi && typeof pi === "object") {
    if (Array.isArray(pi.extensions) && pi.extensions.length) parts.push("extension");
    if (Array.isArray(pi.skills) && pi.skills.length) parts.push("skills");
    if (Array.isArray(pi.prompts) && pi.prompts.length) parts.push("prompts");
    if (Array.isArray(pi.themes) && pi.themes.length) parts.push("themes");
  }
  if (Array.isArray(json?.keywords) && json.keywords.includes("pi-dashboard-plugin")) parts.push("dashboard-ui");
  return parts.length ? parts : undefined;
}

/** Parse a registry `/latest` document into the wire metadata (absent facts stay absent). */
function parsePackageMeta(json: any): PackageMeta {
  const meta: PackageMeta = {
    description: str(json?.description),
    version: str(json?.version),
    license: str(json?.license),
    repository: parseRepository(json?.repository),
    homepage: str(json?.homepage),
    bugs: typeof json?.bugs === "string" ? str(json.bugs) : str(json?.bugs?.url),
    skills: deriveSkillIds(json?.pi?.skills),
    parts: parseParts(json),
  };
  for (const k of Object.keys(meta) as (keyof PackageMeta)[]) if (meta[k] === undefined) delete meta[k];
  return meta;
}

const META_TIMEOUT_MS = 10_000;

async function loadNpmMeta(packageName: string): Promise<PackageMetaResult> {
  const ctrl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<PackageMetaResult>((resolve) => {
    timer = setTimeout(() => {
      ctrl.abort();
      resolve({ ok: false, status: 502, reason: `timeout after ${META_TIMEOUT_MS / 1000}s` });
    }, META_TIMEOUT_MS);
  });
  const load = (async (): Promise<PackageMetaResult> => {
    try {
      const url = `${NPM_REGISTRY_URL}/${encodeURIComponent(packageName)}/latest`;
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) {
        // Release the unread error body so the connection is not held open.
        await res.body?.cancel().catch(() => {});
        if (res.status === 404) return { ok: false, status: 404, reason: "not found on npm" };
        return { ok: false, status: 502, reason: `npm registry responded ${res.status}` };
      }
      return { ok: true, meta: parsePackageMeta(await res.json()) };
    } catch (err: any) {
      return { ok: false, status: 502, reason: err?.message ?? String(err) };
    }
  })();
  try {
    return await Promise.race([load, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch npm `/<name>/latest` metadata with a bounded cache (successes and failures for the TTL,
 * ≤ `NPM_META_CACHE_MAX` entries, in-flight requests shared per name). Never throws.
 * See change: addons-package-details-dialog.
 */
export function fetchPackageMetaResult(packageName: string): Promise<PackageMetaResult> {
  const cached = npmMetaCache.get(packageName);
  if (isFresh(cached)) return Promise.resolve(cached.data);
  const pending = npmMetaInFlight.get(packageName);
  if (pending) return pending;
  const p = loadNpmMeta(packageName).then((result) => {
    npmMetaInFlight.delete(packageName);
    npmMetaCache.delete(packageName);
    npmMetaCache.set(packageName, { data: result, timestamp: Date.now() });
    while (npmMetaCache.size > NPM_META_CACHE_MAX) {
      const oldest = npmMetaCache.keys().next().value;
      if (oldest === undefined) break;
      npmMetaCache.delete(oldest);
    }
    return result;
  });
  npmMetaInFlight.set(packageName, p);
  return p;
}

/**
 * Fetch package metadata from the registry's `/<name>/latest` endpoint.
 * Returns `null` on any network, HTTP or parse failure (non-logging wrapper
 * over `fetchPackageMetaResult`, sharing its cache).
 */
export async function fetchPackageMeta(packageName: string): Promise<PackageMeta | null> {
  const result = await fetchPackageMetaResult(packageName);
  return result.ok ? result.meta : null;
}

/**
 * Fetch `package.json` from a public GitHub repository's default branch
 * via `raw.githubusercontent.com`. Returns `{description, version}` or
 * `null` on any failure.
 */
export async function fetchGithubPackageJson(
  owner: string,
  repo: string,
): Promise<PackageMeta | null> {
  const key = `gh:${owner}/${repo}`;
  const cached = metaCache.get(key);
  if (isFresh(cached)) return cached.data;
  // HEAD resolves to the default branch on raw.githubusercontent.com.
  const url = `https://raw.githubusercontent.com/${owner}/${repo}/HEAD/package.json`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) {
      metaCache.set(key, { data: null, timestamp: Date.now() });
      return null;
    }
    const json: any = await res.json();
    const meta: PackageMeta = {
      description: typeof json?.description === "string" ? json.description : undefined,
      version: typeof json?.version === "string" ? json.version : undefined,
      skills: deriveSkillIds(json?.pi?.skills),
    };
    metaCache.set(key, { data: meta, timestamp: Date.now() });
    return meta;
  } catch {
    metaCache.set(key, { data: null, timestamp: Date.now() });
    return null;
  }
}

/** Clear all caches (for testing). */
export function clearCaches() {
  searchCache.clear();
  readmeCache.clear();
  metaCache.clear();
  npmMetaCache.clear();
  npmMetaInFlight.clear();
}
