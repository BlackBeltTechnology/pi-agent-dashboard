/**
 * Pure view-model builder for the package details form (`PackageDetailsDialog`).
 * One builder for every source shape: a recommended entry, an npm search result, or an installed
 * package part. Absent facts stay absent (the form renders no placeholders). Every link out passes
 * `safeHttpUrl`. See change: addons-package-details-dialog (design D3).
 */
import type { SettingsStatusTone } from "@blackbelt-technology/dashboard-plugin-runtime";
import { compareVersions } from "@blackbelt-technology/pi-dashboard-shared/pi-installs/versions.js";
import type { EnrichedRecommendedExtension } from "@blackbelt-technology/pi-dashboard-shared/recommended-extensions.js";
import type {
  AddonPackageContents,
  AddonPackagePart,
  NpmPackageResult,
  PackageMetaResponse,
  PackagePart,
} from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { parseSourceKey } from "@blackbelt-technology/pi-dashboard-shared/source-matching.js";
import { t as i18nT } from "../i18n/i18n.js";
import { fmtWeekly } from "./browse-entries.js";

/** Minimal installed-package shape both `InstalledPackage` and `AddonPackagePart` map into. */
export interface InstalledTarget {
  source: string;
  sourceKind: "npm" | "git" | "local";
  displayName?: string;
  packageName?: string;
  version?: string;
  description?: string;
  installedPath?: string;
  updateAvailable?: boolean;
  scope?: "user" | "project";
  contents?: AddonPackageContents;
}

/** Installed-tab catalog part → `InstalledTarget` (`displayName` from the host's `partDisplayName`). */
export function partTarget(p: AddonPackagePart, displayName: string, updateAvailable: boolean): InstalledTarget {
  return {
    source: p.source,
    sourceKind: p.sourceKind,
    displayName,
    packageName: p.packageName,
    version: p.version,
    description: p.description,
    installedPath: p.installedPath,
    updateAvailable,
    scope: p.scope,
    contents: p.contents,
  };
}

export type DetailsInput =
  | { kind: "recommended"; entry: EnrichedRecommendedExtension; weekly?: number }
  | { kind: "npm"; pkg: NpmPackageResult }
  | { kind: "installed"; target: InstalledTarget };

export type MetaState = "idle" | "loading" | "ready" | "not-found" | "failed";

type LinkKind = "npm" | "repository" | "homepage" | "issues";

export interface PackageDetails {
  title: string;
  /** Full package name, or the source when there is no name. */
  name: string;
  source: string;
  /** npm name to fetch metadata for (`GET /api/packages/meta`); absent for git / local sources. */
  npmName?: string;
  marks: { label: string; tone: SettingsStatusTone }[];
  description?: string;
  version?: string;
  /** License · weekly downloads · publish date · publisher. */
  facts?: string;
  parts?: PackagePart[];
  tools?: string[];
  skills?: string[];
  plugin?: { id: string; installed: boolean };
  unlocks?: string[];
  requires?: { name: string; satisfied: boolean }[];
  installedAt?: string;
  links: { kind: LinkKind; label: string; href: string }[];
}

// ── URL helpers ─────────────────────────────────────────────────────

/** `value` when it parses as an absolute http(s) URL without credentials, else undefined. */
function safeHttpUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const v = value.trim();
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return undefined;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return undefined;
  if (u.username || u.password) return undefined;
  return v;
}

const SHORTHAND_HOSTS: Record<string, string> = { github: "github.com", gitlab: "gitlab.com", bitbucket: "bitbucket.org" };
const HOST_RE = /^[A-Za-z0-9.-]+$/;

/** Split any git / URL / shorthand form into a host and an `owner/repo...` path. */
function splitHostPath(raw: string): { host?: string; path?: string } {
  let s = raw.trim().replace(/^git\+/, "");
  // pi's `git:` prefix may wrap a full transport: `git:https://…`, `git:git@host:o/r`.
  if (/^git:(?:[a-z][a-z0-9+.-]*:\/\/|[^@/:]+@)/i.test(s)) s = s.slice(4).replace(/^git\+/, "");
  const short = s.match(/^(github|gitlab|bitbucket):(?!\/\/)(.+)$/);
  if (short) return { host: SHORTHAND_HOSTS[short[1]], path: short[2] };
  // https://, http://, ssh://, git:// (optional user@ and :port).
  const url = s.match(/^[a-z][a-z0-9+.-]*:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+)$/i);
  if (url) return { host: url[1], path: url[2] };
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) return {};
  // pi's `git:host/owner/repo[@ref]`.
  const pi = s.match(/^git:([^/]+)\/(.+)$/);
  if (pi) return { host: pi[1], path: pi[2] };
  const scp = s.match(/^(?:[^@/:]+@)?([^/:]+):(.+)$/);
  if (scp) return { host: scp[1], path: scp[2] };
  if (/^[^/:@\s]+\/[^/:@\s]+$/.test(s)) return { host: "github.com", path: s };
  return {};
}

/** One repository normalizer: any git / URL / shorthand form → `{ host, owner, repo }`. */
function parseRepo(raw: string): { host: string; owner: string; repo: string } | undefined {
  const { host, path } = splitHostPath(raw);
  if (!host || !path || !HOST_RE.test(host)) return undefined;
  const h = host.toLowerCase();
  // github / bitbucket repos are exactly owner/repo; other hosts (GitLab) may nest subgroups.
  const all = path.replace(/[#?].*$/, "").split("/").filter(Boolean);
  const dash = all.indexOf("-");
  const segs = h === "github.com" || h === "bitbucket.org" ? all.slice(0, 2) : dash === -1 ? all : all.slice(0, dash);
  if (segs.length < 2) return undefined;
  const repo = (segs.pop() as string).replace(/@.*$/, "").replace(/\.git$/, "");
  const owner = segs.join("/");
  if (!segs.every((x) => /^[\w.-]+$/.test(x)) || !/^[\w.-]+$/.test(repo)) return undefined;
  return { host: h, owner, repo };
}

/**
 * Web URL of a repository (`https://<host>/<owner>/<repo>`). On github.com only, a monorepo
 * `directory` adds `/tree/HEAD/<dir>` (each segment encoded); a directory with an empty, `.` or
 * `..` segment is ignored.
 */
export function repoHref(raw: string | undefined, directory?: string): string | undefined {
  if (!raw) return undefined;
  const r = parseRepo(raw);
  if (!r) return undefined;
  const base = `https://${r.host}/${r.owner}/${r.repo}`;
  if (!directory || r.host !== "github.com") return base;
  const segs = directory.replace(/^\/+|\/+$/g, "").split("/");
  if (segs.some((s) => s === "" || s === "." || s === "..")) return base;
  return `${base}/tree/HEAD/${segs.map(encodeURIComponent).join("/")}`;
}

/** True when `homepage` is the repository root or continues it at a segment boundary. */
function isRepoPage(homepage: string, repoRoot: string | undefined): boolean {
  if (!repoRoot) return false;
  const h = homepage.trim().replace(/\/+$/, "");
  return h === repoRoot || ["/", "#", "?"].some((c) => h.startsWith(repoRoot + c));
}

const isLocalPath = (source: string) => /^(\/|~|\.{1,2}\/|[A-Za-z]:[\\/])/.test(source.trim());

/** npm name of an `npm:` source (version stripped), else undefined. */
function npmNameOf(source: string): string | undefined {
  const key = parseSourceKey(source);
  return key.kind === "npm" && key.name ? key.name : undefined;
}

// ── Labels ──────────────────────────────────────────────────────────

const STATUS_MARK: Record<string, { key: string; def: string; tone: SettingsStatusTone }> = {
  required: { key: "packages.details.mark.required", def: "Required", tone: "error" },
  "strongly-suggested": { key: "packages.details.mark.suggested", def: "Suggested", tone: "warning" },
  optional: { key: "packages.details.mark.recommended", def: "Recommended", tone: "neutral" },
};

const scopeMark = (scope: "global" | "local") =>
  scope === "global"
    ? { label: i18nT("packages.details.mark.global", undefined, "Global"), tone: "neutral" as const }
    : { label: i18nT("packages.details.mark.local", undefined, "Local"), tone: "neutral" as const };

function kindMark(source: string, kind?: "npm" | "git" | "local") {
  const k = kind ?? (npmNameOf(source) ? "npm" : isLocalPath(source) ? "local" : "git");
  if (k === "git") return { label: i18nT("packages.details.mark.git", undefined, "Git"), tone: "neutral" as const };
  if (k === "local") return { label: i18nT("packages.details.mark.localFolder", undefined, "Local folder"), tone: "neutral" as const };
  return undefined;
}

function partsFromContents(c: AddonPackageContents | undefined): PackagePart[] | undefined {
  if (!c) return undefined;
  const parts: PackagePart[] = [];
  if (c.extensions > 0) parts.push("extension");
  if (c.skills > 0) parts.push("skills");
  if (c.prompts > 0) parts.push("prompts");
  if (c.themes > 0) parts.push("themes");
  return parts.length ? parts : undefined;
}

const nonEmpty = <T>(a: T[] | undefined): T[] | undefined => (a && a.length > 0 ? a : undefined);

function versionText(
  installed: string | undefined,
  latest: string | undefined,
  isNpm: boolean,
  updateAvailable: boolean | undefined,
): string | undefined {
  if (!installed) return latest;
  if (isNpm && latest && compareVersions(latest, installed) > 0) {
    return i18nT("packages.details.versionInstalledAvailable", { installed, latest }, "{installed} installed · {latest} available");
  }
  if (updateAvailable) return i18nT("packages.details.versionUpdateAvailable", { installed }, "{installed} · update available");
  return installed;
}

// ── Builder ─────────────────────────────────────────────────────────

/** Per-kind facts before the shared link / provides / facts-line rules apply. */
type KindFacts = Pick<PackageDetails, "title" | "name" | "source" | "npmName" | "marks" | "description" | "version"> &
  Pick<PackageDetails, "tools" | "skills" | "parts" | "plugin" | "unlocks" | "requires" | "installedAt"> & {
    weekly?: number;
    date?: string;
    publisher?: string;
  };

function fromRecommended(e: EnrichedRecommendedExtension, weekly: number | undefined, meta?: PackageMetaResponse): KindFacts {
  const source = e.source;
  const npmName = npmNameOf(source);
  const marks: PackageDetails["marks"] = [];
  if (!e.activeInPi) {
    const s = STATUS_MARK[e.status] ?? STATUS_MARK.optional;
    marks.push({ label: i18nT(s.key, undefined, s.def), tone: s.tone });
  }
  if (e.installed.scope) marks.push(scopeMark(e.installed.scope));
  const km = kindMark(source);
  if (km) marks.push(km);
  const r = e.requirements;
  return {
    title: e.displayName,
    name: npmName ?? source,
    source,
    npmName,
    marks,
    description: e.description,
    version: e.version ?? meta?.version,
    weekly,
    tools: nonEmpty(e.toolsRegistered),
    skills: nonEmpty(e.skillsRegistered) ?? nonEmpty(meta?.skills),
    parts: nonEmpty(meta?.parts),
    plugin: e.dashboardPlugin ? { id: e.dashboardPlugin, installed: !!e.dashboardPluginInstalled } : undefined,
    unlocks: nonEmpty(e.unlocks),
    requires: r
      ? nonEmpty([...r.piExtensions, ...r.binaries, ...r.services, ...(r.paths ?? [])].map((x) => ({ name: x.name, satisfied: x.satisfied })))
      : undefined,
  };
}

function fromNpm(p: NpmPackageResult, meta?: PackageMetaResponse): KindFacts {
  return {
    title: p.name.split("/").pop() ?? p.name,
    name: p.name,
    source: `npm:${p.name}`,
    npmName: p.name,
    marks: (p.types ?? []).filter((t) => t !== "extension").map((t) => ({ label: t, tone: "info" as const })),
    description: p.description,
    version: p.version,
    weekly: p.downloads?.weekly,
    date: p.date ? p.date.slice(0, 10) : undefined,
    publisher: p.publisher?.username,
    skills: nonEmpty(meta?.skills),
    parts: nonEmpty(meta?.parts),
  };
}

function fromInstalled(t: InstalledTarget, meta?: PackageMetaResponse): KindFacts {
  const source = t.source;
  const npmName = t.sourceKind === "npm" ? npmNameOf(source) : undefined;
  const marks: PackageDetails["marks"] = [];
  if (t.scope) marks.push(scopeMark(t.scope === "user" ? "global" : "local"));
  const km = kindMark(source, t.sourceKind);
  if (km) marks.push(km);
  marks.push({ label: i18nT("packages.details.mark.installed", undefined, "Installed"), tone: "success" });
  return {
    title: t.displayName ?? t.packageName ?? npmName ?? (source.split(/[\\/]/).filter(Boolean).pop() || source),
    name: npmName ?? t.packageName ?? source,
    source,
    npmName,
    marks,
    description: t.description,
    version: versionText(t.version, meta?.version, t.sourceKind === "npm", t.updateAvailable),
    skills: nonEmpty(meta?.skills),
    parts: nonEmpty(meta?.parts) ?? partsFromContents(t.contents),
    installedAt: t.installedPath,
  };
}

function linksOf(f: KindFacts, meta?: PackageMetaResponse): PackageDetails["links"] {
  const links: PackageDetails["links"] = [];
  const push = (kind: LinkKind, label: string, href: string | undefined) => {
    const safe = safeHttpUrl(href);
    if (safe) links.push({ kind, label, href: safe });
  };
  if (f.npmName) push("npm", "npm", `https://www.npmjs.com/package/${f.npmName}`);
  const repoUrl = meta?.repository?.url ?? (f.npmName || isLocalPath(f.source) ? undefined : f.source);
  push("repository", i18nT("packages.details.link.repository", undefined, "Repository"), repoHref(repoUrl, meta?.repository?.directory));
  if (meta?.homepage && !isRepoPage(meta.homepage, repoHref(repoUrl))) {
    push("homepage", i18nT("packages.details.link.homepage", undefined, "Homepage"), meta.homepage);
  }
  push("issues", i18nT("packages.details.link.issues", undefined, "Issues"), meta?.bugs);
  return links;
}

/** Build the details view model. `meta` is the npm `/latest` metadata when it loaded. */
export function buildPackageDetails(input: DetailsInput, meta?: PackageMetaResponse): PackageDetails {
  const f =
    input.kind === "recommended"
      ? fromRecommended(input.entry, input.weekly, meta)
      : input.kind === "npm"
        ? fromNpm(input.pkg, meta)
        : fromInstalled(input.target, meta);
  // Named skills replace the generic "skills" part chip.
  const parts = f.skills && f.parts ? nonEmpty(f.parts.filter((p) => p !== "skills")) : f.parts;
  const facts = [
    meta?.license,
    f.weekly != null ? fmtWeekly(f.weekly) : undefined,
    f.date,
    f.publisher ? i18nT("packages.details.by", { publisher: f.publisher }, "by {publisher}") : undefined,
  ].filter(Boolean);
  const out: PackageDetails = {
    title: f.title,
    name: f.name,
    source: f.source,
    npmName: f.npmName,
    marks: f.marks,
    description: f.description || meta?.description,
    version: f.version,
    facts: facts.length ? facts.join(" · ") : undefined,
    parts,
    tools: f.tools,
    skills: f.skills,
    plugin: f.plugin,
    unlocks: f.unlocks,
    requires: f.requires,
    installedAt: f.installedAt,
    links: linksOf(f, meta),
  };
  for (const k of Object.keys(out) as (keyof PackageDetails)[]) if (out[k] === undefined || out[k] === "") delete out[k];
  return out;
}
