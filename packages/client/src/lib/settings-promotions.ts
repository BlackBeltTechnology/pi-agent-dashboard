/**
 * Settings-nav promotion resolver: decides which plugin settings pages the
 * host promotes into a nav group (`models` or `resources`), under what label, in
 * what order. Pure; owns the whole "is this plugin promoted" decision.
 *
 * Gate (all must hold): a `settings-section` claim carries a `nav` hint; its
 * `group` is allowlisted; the row is `firstParty` (server-computed npm scope,
 * never re-derived here); the folded label is not RESERVED. First eligible
 * claim per plugin wins; across plugins a folded-label collision keeps the
 * hint sorting first by (`order`, plugin id). Placement only: the page stays
 * at `/settings/plugins/<id>`.
 *
 * See change: promote-model-roles-settings (design D2).
 */
import type { SettingsPlacement } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/manifest-types.js";
import { translationsOf } from "./i18n/i18n.js";

/** Built-in pages a first-party plugin may embed a section on. See change: settings-plugin-page-placement-seam. */
export const EMBED_PAGE_ALLOWLIST: ReadonlySet<string> = new Set(["default-model", "library"]);

/** Groups a plugin may be promoted into. `resources`: see change add-skill-atlas-screen. */
export const PROMOTION_GROUP_ALLOWLIST: ReadonlySet<string> = new Set(["models", "resources"]);

const DEFAULT_ORDER = 1000;

export interface SettingsPromotion {
  pluginId: string;
  group: string;
  label: string;
  description?: string;
  order: number;
}

/** Minimal row shape the resolver reads (a subset of `PluginRow`). */
export interface PromotionRow {
  id: string;
  firstParty?: boolean;
  claims: ReadonlyArray<{
    slot: string;
    nav?: { group: string; label: string; description?: string; order?: number };
    /** Validator-normalised placement (a `nav`-only claim from an older server has none). */
    placement?: SettingsPlacement;
  }>;
}

/** NFKC + trim + case-fold: the comparison key for label collisions. */
export function foldSettingsLabel(label: string): string {
  return label.normalize("NFKC").trim().toLowerCase();
}

/**
 * Built-in settings page + nav group labels as `[i18n key, English source]`.
 * Mirrors the page registry (`components/settings/pages/registry.ts`; English lives there; the
 * drift guard is a SettingsPanel test asserting every rendered rail label is reserved).
 */
const BUILT_IN_SETTINGS_LABELS: ReadonlyArray<readonly [string, string]> = [
  ["settings.groupModels", "Models"],
  ["settings.groupDashboard", "Dashboard"],
  ["settings.groupNetwork", "Network"],
  ["settings.groupPi", "pi"],
  ["settings.piSettingsPage", "pi settings"],
  ["settings.groupServices", "Services"],
  ["settings.groupAddons", "Add-ons"],
  ["settings.groupResources", "Resources"],
  ["settings.groupAdvanced", "Advanced"],
  // The redesigned rail (change: redesign-settings-ux-and-onboarding). The retired labels above stay
  // reserved: an old bookmark or a translated label must not let an add-on impersonate a page.
  ["settings.getStarted", "Get started"],
  ["settings.groupExtend", "Extend"],
  ["settings.groupWorkspace", "Workspace"],
  ["settings.groupSecurityAccess", "Security & access"],
  ["settings.groupSystem", "System"],
  ["settings.groupAddonSettings", "Add-on settings"],
  ["settings.defaultModelRoles", "Default model & roles"],
  ["settings.modelProxy", "Model proxy"],
  ["settings.library", "Library"],
  ["settings.appearance", "Appearance"],
  ["settings.chat", "Chat"],
  ["settings.sessionCards", "Session cards"],
  ["settings.agentInstructions", "Agent instructions"],
  ["settings.securityOverview", "Overview"],
  ["settings.remoteAccess", "Remote access"],
  ["settings.devices", "Devices"],
  ["settings.folderAccess", "Folder access"],
  ["settings.secrets", "Secrets"],
  ["settings.piPage", "pi"],
  ["settings.otherDashboards", "Other dashboards"],
  ["settings.general", "General"],
  ["common.server", "Server"],
  ["settings.sessions", "Sessions"],
  ["settings.remoteServers", "Remote Servers"],
  ["settings.gateway", "Gateway"],
  ["settings.security", "Security"],
  ["settings.access", "Access"],
  ["settings.providers", "Providers"],
  ["settings.vault", "Vault"],
  ["settings.addons", "Add-ons"],
  ["settings.plugins", "Plugins"],
  ["settings.openspec", "OpenSpec"],
  ["settings.services", "All services"],
  ["settings.runtimes", "Runtimes"],
  ["common.skills", "Skills"],
  ["common.agents", "Agents"],
  ["packages.extensions", "Extensions"],
  ["session.prompts", "Prompts"],
  ["common.themes", "Themes"],
  ["settings.developer", "Developer"],
  ["common.instructions", "Instructions"],
];

/**
 * STATIC reserved-label set: every built-in label in English and in every
 * shipped locale, folded. Built once, independent of the active language, and
 * never from the live nav (which would contain promoted entries).
 */
export const RESERVED_SETTINGS_LABELS: ReadonlySet<string> = new Set(
  BUILT_IN_SETTINGS_LABELS.flatMap(([key, en]) => [en, ...translationsOf(key)]).map(foldSettingsLabel),
);

/**
 * Resolve honoured promotions. The returned Map iterates in DISPLAY order:
 * `order` ascending, then `label`, then plugin id.
 */
export function resolveSettingsPromotions(
  rows: ReadonlyArray<PromotionRow>,
  reservedLabels: ReadonlySet<string>,
): Map<string, SettingsPromotion> {
  const candidates: SettingsPromotion[] = [];
  for (const row of rows) {
    if (row.firstParty !== true) continue;
    for (const claim of row.claims) {
      const p = placementOf(claim);
      const nav = p?.kind === "rail" ? p : undefined;
      if (claim.slot !== "settings-section" || !nav) continue;
      if (!PROMOTION_GROUP_ALLOWLIST.has(nav.group)) continue;
      if (reservedLabels.has(foldSettingsLabel(nav.label))) continue;
      candidates.push({
        pluginId: row.id,
        group: nav.group,
        label: nav.label,
        ...(nav.description ? { description: nav.description } : {}),
        order: typeof nav.order === "number" ? nav.order : DEFAULT_ORDER,
      });
      break;
    }
  }

  // Cross-plugin label de-dupe: earlier (order, id) wins.
  candidates.sort((a, b) => a.order - b.order || cmp(a.pluginId, b.pluginId));
  const seen = new Set<string>();
  const kept = candidates.filter((c) => {
    const key = foldSettingsLabel(c.label);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  kept.sort((a, b) => a.order - b.order || cmp(a.label, b.label) || cmp(a.pluginId, b.pluginId));
  return new Map(kept.map((p) => [p.pluginId, p]));
}

/** A claim's effective placement: explicit `placement`, else a `nav` hint read as `rail`. */
function placementOf(claim: PromotionRow["claims"][number]): SettingsPlacement | undefined {
  if (claim.placement) return claim.placement;
  return claim.nav ? { kind: "rail", ...claim.nav } : undefined;
}

export interface EmbeddedSection {
  pluginId: string;
  page: string;
  title: string;
  order: number;
}

export interface SettingsPlacements {
  /** Honoured rail placements (the old "promotions"), in display order. */
  rail: Map<string, SettingsPromotion>;
  /** Honoured embeds per host page id, sorted by `order` then plugin id. */
  embed: Map<string, EmbeddedSection[]>;
  /** Plugins whose settings are listed in Add-on settings (default, or a placement that was not honoured). */
  addons: Set<string>;
  /** The honoured embed of one plugin, if any. */
  embedOf(pluginId: string): EmbeddedSection | undefined;
}

/**
 * ONE resolver for where each plugin's settings show (addons | rail | embed). Core names no
 * plugin: `rail` and `embed` need a first-party row and an allowlisted group / page; anything
 * else is `addons`. The first eligible `settings-section` claim per plugin wins.
 * See change: settings-plugin-page-placement-seam (design D2).
 */
export function resolveSettingsPlacements(
  rows: ReadonlyArray<PromotionRow>,
  reservedLabels: ReadonlySet<string>,
): SettingsPlacements {
  const rail = resolveSettingsPromotions(rows, reservedLabels);
  const embeds: EmbeddedSection[] = [];
  const addons = new Set<string>();
  for (const row of rows) {
    if (rail.has(row.id)) continue;
    const sections = row.claims.filter((c) => c.slot === "settings-section");
    if (sections.length === 0) continue;
    let embedded: EmbeddedSection | undefined;
    if (row.firstParty === true) {
      for (const claim of sections) {
        const p = placementOf(claim);
        if (p?.kind === "embed" && EMBED_PAGE_ALLOWLIST.has(p.page)) {
          embedded = { pluginId: row.id, page: p.page, title: p.title, order: typeof p.order === "number" ? p.order : DEFAULT_ORDER };
          break;
        }
      }
    }
    if (embedded) embeds.push(embedded);
    else addons.add(row.id);
  }
  embeds.sort((a, b) => a.order - b.order || cmp(a.pluginId, b.pluginId));
  const embed = new Map<string, EmbeddedSection[]>();
  for (const e of embeds) embed.set(e.page, [...(embed.get(e.page) ?? []), e]);
  const byPlugin = new Map(embeds.map((e) => [e.pluginId, e]));
  return { rail, embed, addons, embedOf: (id) => byPlugin.get(id) };
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
