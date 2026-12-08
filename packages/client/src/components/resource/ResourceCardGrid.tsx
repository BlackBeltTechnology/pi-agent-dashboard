/**
 * ResourceCardGrid — a responsive auto-fill grid of `ResourceCard`s for one
 * resource type, drawn from a `PiResourcesResult`. Replaces the per-type
 * `MergedScopeSection` tree on both surfaces:
 *   - Directory Settings → scopes `["local","global"]`, scope filter shown.
 *   - Settings panel      → scopes `["global"]`, scope filter hidden.
 *
 * Flattens loose + package-contributed resources of `type` across the given
 * scopes into cards. A name/description search box filters the grid; the
 * optional `All / Local / Global` segmented control filters by scope badge.
 *
 * See change: resources-card-tabs.
 */

import type { PiResourceScope, PiResourcesResult } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { mdiMagnify } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useMemo, useState } from "react";
import type { ResourceActivationController } from "../../hooks/useResourceActivation.js";
import type { ResourceScope } from "../../lib/api/resources-api.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { ResourceCard, ResourceRow } from "./ResourceCard.js";

const TYPE_TO_KEY = {
  skill: "skills",
  extension: "extensions",
  prompt: "prompts",
  agent: "agents",
  theme: "themes",
} as const satisfies Record<string, keyof PiResourceScope>;

/** Provenance filter values. `all` is the default. See change: fix-skill-discovery-parity. */
const PROVENANCE_VALUES = ["all", "active", "not-loaded", "loaded-elsewhere"] as const;
type ProvenanceFilter = (typeof PROVENANCE_VALUES)[number];

export type ResourceType = keyof typeof TYPE_TO_KEY;

interface FlatItem {
  scope: ResourceScope;
  packageName?: string;
  packageSource?: string;
  resource: PiResourceScope["skills"][number];
}

function collect(data: PiResourcesResult, type: ResourceType, scopes: ResourceScope[]): FlatItem[] {
  const key = TYPE_TO_KEY[type];
  const fromScope = (s: PiResourceScope): PiResourceScope["skills"] => s[key] ?? [];

  const items: FlatItem[] = [];
  for (const scope of scopes) {
    const loose = scope === "local" ? data.local : data.global;
    for (const resource of fromScope(loose)) items.push({ scope, resource });
    for (const pkg of data.packages) {
      const pkgScope: ResourceScope = pkg.scope ?? "local";
      if (pkgScope !== scope) continue;
      for (const resource of fromScope(pkg.resources)) {
        items.push({ scope, packageName: pkg.name, packageSource: pkg.source, resource });
      }
    }
  }
  return items;
}

interface Props {
  data: PiResourcesResult;
  type: ResourceType;
  /** Scopes to include. `["local","global"]` (Directory Settings) or `["global"]` (Settings). */
  scopes: ResourceScope[];
  /** Show the `All / Local / Global` segmented control (Directory Settings only). */
  showScopeFilter: boolean;
  onView: (filePath: string, title: string) => void;
  activation?: ResourceActivationController;
  /**
   * `list` renders one card of compact rows (Settings › Library, mock
   * `settings-library`); `grid` keeps the card grid every other surface uses.
   * See change: redesign-settings-ux-and-onboarding.
   */
  layout?: "grid" | "list";
}

export function ResourceCardGrid({ data, type, scopes, showScopeFilter, onView, activation, layout = "grid" }: Props) {
  // Toggles write at the SURFACE's scope. The folder surface (which includes
  // `local`) disables a globally-defined resource for this folder only; the
  // global Settings surface writes globally. See change:
  // project-scope-disable-global-resources.
  const toggleScope: ResourceScope = scopes.includes("local") ? "local" : "global";
  const [query, setQuery] = useState("");
  const [scopeFilter, setScopeFilter] = useState<"all" | ResourceScope>("all");
  const [provenanceFilter, setProvenanceFilter] = useState<ProvenanceFilter>("all");

  const items = useMemo(() => collect(data, type, scopes), [data, type, scopes]);

  // Provenance exists only for skills, and only when the payload carries a
  // join (not scan-only, not degraded). See change: fix-skill-discovery-parity.
  const showProvenance = type === "skill" && !data.scanOnly && !data.degraded;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((it) => {
      if (showScopeFilter && scopeFilter !== "all" && it.scope !== scopeFilter) return false;
      // A disabled skill carries no status by design (the join gives disabled
      // precedence), so it belongs to no provenance bucket rather than to
      // `active`. See change: fix-skill-discovery-parity.
      if (showProvenance && provenanceFilter !== "all" && it.resource.status !== provenanceFilter) return false;
      if (!q) return true;
      const hay = `${it.resource.name} ${it.resource.description ?? ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [items, query, scopeFilter, showScopeFilter, showProvenance, provenanceFilter]);

  return (
    <div data-testid="resource-card-grid" data-type={type}>
      {type === "skill" && data.degraded && (
        <p data-testid="resource-grid-degraded" className="mb-3 text-[11px] text-[var(--text-tertiary)]">
          {i18nT(
            "common.resourcesDegraded",
            undefined,
            "pi's resolver was unavailable — this is a filesystem fallback and may not match the session.",
          )}
        </p>
      )}
      {type === "skill" && !data.degraded && data.scanOnly && (
        <p data-testid="resource-grid-scan-only" className="mb-3 text-[11px] text-[var(--text-tertiary)]">
          {i18nT("common.resourcesScanOnly", undefined, "No single session is reporting skills for this folder.")}
        </p>
      )}
      <div className="flex items-center gap-3 mb-3">
        <div className={layout === "list" ? "relative flex-1" : "relative flex-1 max-w-xs"}>
          <Icon path={mdiMagnify} size={0.6} className="absolute left-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            data-testid="resource-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={i18nT("common.filterNType", { n: String(items.length), type }, `Filter ${items.length} ${type}…`)}
            className="w-full pl-7 pr-2 py-1.5 text-xs rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] text-[var(--text-primary)]"
          />
        </div>
        {layout !== "list" && showProvenance && (
          <div className="flex gap-0.5 p-0.5 rounded-lg bg-[var(--bg-tertiary)]" data-testid="resource-provenance-filter" role="tablist">
            {PROVENANCE_VALUES.map((p) => (
              <button
                key={p}
                type="button"
                role="tab"
                data-provenance={p}
                aria-selected={provenanceFilter === p}
                onClick={() => setProvenanceFilter(p)}
                className={`px-2.5 py-1 text-xs rounded-md transition-colors ${
                  provenanceFilter === p
                    ? "bg-[var(--bg-primary)] text-[var(--text-primary)] font-semibold shadow-sm"
                    : "text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"
                }`}
              >
                {i18nT(`auto.${p}`, undefined, p)}
              </button>
            ))}
          </div>
        )}
        {layout !== "list" && showScopeFilter && (
          <div className="flex gap-0.5 p-0.5 rounded-lg bg-[var(--bg-tertiary)]" data-testid="resource-scope-filter" role="tablist">
            {(["all", "local", "global"] as const).map((s) => (
              <button
                key={s}
                type="button"
                role="tab"
                aria-selected={scopeFilter === s}
                onClick={() => setScopeFilter(s)}
                className={`px-3 py-1 text-xs rounded-md capitalize transition-colors ${
                  scopeFilter === s
                    ? "bg-[var(--bg-primary)] text-[var(--text-primary)] font-semibold shadow-sm"
                    : "text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"
                }`}
              >
                {i18nT(`auto.${s}`, undefined, s)}
              </button>
            ))}
          </div>
        )}
      </div>

      {filtered.length === 0 ? (
        <p data-testid="resource-grid-empty" className="text-xs text-[var(--text-muted)] italic py-6 text-center">
          {items.length === 0
            ? i18nT("common.noResourcesOfType", { type }, `No ${type} resources.`)
            : i18nT("common.noMatches", undefined, "No matches.")}
        </p>
      ) : layout === "list" ? (
        <div className="flex flex-col divide-y divide-[var(--border-secondary)] rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)]" data-testid="resource-list">
          {filtered.map((it) => (
            <ResourceRow
              key={`${it.scope}:${it.packageSource ?? "loose"}:${it.resource.filePath}`}
              resource={it.resource}
              scope={it.scope}
              toggleScope={toggleScope}
              packageName={it.packageName}
              packageSource={it.resource.packageSource ?? it.packageSource}
              sessionCwd={data.contributingSession?.differsFromFolder ? data.contributingSession.cwd : undefined}
              onView={() => onView(it.resource.filePath, it.resource.name)}
              activation={activation}
            />
          ))}
        </div>
      ) : (
        <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(288px, 1fr))" }}>
          {filtered.map((it) => (
            <ResourceCard
              key={`${it.scope}:${it.packageSource ?? "loose"}:${it.resource.filePath}`}
              resource={it.resource}
              scope={it.scope}
              toggleScope={toggleScope}
              packageName={it.packageName}
              packageSource={it.resource.packageSource ?? it.packageSource}
              sessionCwd={data.contributingSession?.differsFromFolder ? data.contributingSession.cwd : undefined}
              onView={() => onView(it.resource.filePath, it.resource.name)}
              activation={activation}
            />
          ))}
        </div>
      )}
    </div>
  );
}
