/**
 * Pure model of the settings rail (desktop) and grouped list (phone): five groups in importance
 * order, promoted add-on pages after Model proxy, then the collapsible Add-on settings group
 * (A–Z). Warnings carry only a count; their accessible text says what the count means.
 * See change: redesign-settings-ux-and-onboarding (task 8.3).
 */
import { mdiPackageVariantClosed, mdiPuzzle } from "@mdi/js";
import type { useI18n } from "../../../lib/i18n/i18n.js";
import type { SettingsPromotion } from "../../../lib/settings-promotions.js";
import { ADDON_GROUP_LABEL, SETTINGS_GROUPS, SETTINGS_PAGES, type SettingsGroupId } from "../pages/registry.js";

export type Translate = ReturnType<typeof useI18n>["t"];

export interface RailBadge {
  testId: string;
  /** `pill`: warning sign + count; `icon`: a shape marker with a screen-reader count only. */
  kind: "pill" | "icon";
  /** Visible text: the warning sign + the count, nothing else. */
  text: string;
  /** What the count means, for screen readers. */
  sr: string;
}

export interface RailItem {
  /** `pageId`, or `plugins/<id>` for promoted / add-on pages (also the dirty-dot key). */
  key: string;
  path: string;
  label: string;
  icon: string;
  badge?: RailBadge;
  /** Plugin health dot (promoted + add-on pages). */
  health?: { cls: string; label: string };
  /** Promoted plugin that is switched off. */
  off?: boolean;
  fixture?: boolean;
  pluginId?: string;
}

export interface RailGroup {
  id: SettingsGroupId;
  label: string;
  items: RailItem[];
}

export interface RailModel {
  groups: RailGroup[];
  addons: { label: string; items: RailItem[] };
}

interface PluginRowLike {
  id: string;
  displayName: string;
  status?: { error?: string; loaded?: boolean; enabled?: boolean } | null;
}

/** Health dot for a plugin entry. */
export function pluginNavHealth(st: { error?: string; loaded?: boolean } | null | undefined): { cls: string; label: string } {
  if (st?.error) return { cls: "bg-[var(--severity-error-fg)]", label: "error" };
  if (st?.loaded === false) return { cls: "bg-[var(--severity-warning-fg)]", label: "not loaded" };
  return { cls: "bg-[var(--severity-success-fg)]", label: "loaded" };
}

export function buildRailModel(input: {
  t: Translate;
  addonPages: ReadonlyArray<{ row: PluginRowLike; fixture: boolean }>;
  promotedModelPages: ReadonlyArray<{ row: PluginRowLike | undefined; promo: SettingsPromotion }>;
  addonIssueCount: number;
  servicesNeedingAttention: number;
  /** No Default model saved: the Default model & roles item carries a "Not set" pill. */
  defaultModelMissing?: boolean;
}): RailModel {
  const { t } = input;
  const groups: RailGroup[] = SETTINGS_GROUPS.map((g) => ({
    id: g.id,
    label: t(g.labelKey, undefined, g.label),
    items: SETTINGS_PAGES.filter((p) => p.group === g.id).map<RailItem>((p) => {
      const item: RailItem = { key: p.id, path: `/settings/${p.id}`, label: t(p.labelKey, undefined, p.label), icon: p.icon };
      if (p.id === "add-ons" && input.addonIssueCount > 0) {
        item.badge = {
          testId: "nav-addons-issues",
          kind: "pill",
          text: `⚠ ${input.addonIssueCount}`,
          sr: t("settings.addonsNeedAttention", { count: input.addonIssueCount }, `${input.addonIssueCount} add-ons need attention`),
        };
      }
      if (p.id === "default-model" && input.defaultModelMissing) {
        item.badge = {
          testId: "nav-default-model-not-set",
          kind: "pill",
          text: t("settings.notSet", undefined, "Not set"),
          sr: t("settings.defaultModelNotSetSr", undefined, "No default model is set"),
        };
      }
      if (p.id === "services" && input.servicesNeedingAttention > 0) {
        item.badge = {
          testId: "nav-services-attention",
          kind: "icon",
          text: `⚠ ${input.servicesNeedingAttention}`,
          sr: t("settings.servicesAttention", { count: input.servicesNeedingAttention }, `${input.servicesNeedingAttention} services need attention`),
        };
      }
      return item;
    }),
  }));
  const models = groups.find((g) => g.id === "models");
  for (const { row, promo } of input.promotedModelPages) {
    models?.items.push({
      key: `plugins/${promo.pluginId}`,
      path: `/settings/plugins/${promo.pluginId}`,
      label: promo.label,
      icon: mdiPackageVariantClosed,
      pluginId: promo.pluginId,
      off: row?.status?.enabled === false,
      health: pluginNavHealth(row?.status ?? null),
    });
  }
  return {
    groups,
    addons: {
      label: t(ADDON_GROUP_LABEL.key, undefined, ADDON_GROUP_LABEL.label),
      items: input.addonPages.map<RailItem>(({ row, fixture }) => ({
        key: `plugins/${row.id}`,
        path: `/settings/plugins/${row.id}`,
        label: row.displayName,
        icon: mdiPuzzle,
        pluginId: row.id,
        health: pluginNavHealth(row.status ?? null),
        fixture,
      })),
    },
  };
}

/** Pages a search query matches (label, group or description). Task 9 replaces this with the full index. */
export function matchPages(model: RailModel, query: string): RailItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hit = (i: RailItem, extra = "") => `${i.label} ${extra}`.toLowerCase().includes(q);
  return [...model.groups.flatMap((g) => g.items.filter((i) => hit(i, g.label))), ...model.addons.items.filter((i) => hit(i, model.addons.label))];
}
