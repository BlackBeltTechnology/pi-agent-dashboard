/**
 * i18n runtime: typed keys from `en`, `{name}` interpolation, catalog registry, `useT`.
 * The build bundles `en` + the built language only (`loadBuiltCatalogs`); the `lang` message at
 * runtime picks among the bundled catalogs and falls back to `en` for the rest (the dashboard
 * reloads the matching `{lang}/index.html` on a language change, so the page is normally in sync).
 * See change: add-welcome-tutorial (task 3.3).
 */
import { useCallback } from "react";
import { useDashboardLang } from "../sdk/index";
import { type Catalog, type CatalogKey, en } from "./en";

export type { Catalog, CatalogKey } from "./en";

const SUPPORTED_LANGS = ["en", "hu", "zh-CN"] as const;
export type Lang = (typeof SUPPORTED_LANGS)[number];

/** Map a dashboard language tag (`hu`, `hu-HU`, `zh`, `zh-Hans`, …) to a supported language; unknown → `en`. */
export function normalizeLang(raw: string | null | undefined): Lang {
  if (!raw) return "en";
  const exact = SUPPORTED_LANGS.find((l) => l.toLowerCase() === raw.toLowerCase());
  if (exact) return exact;
  const base = raw.toLowerCase().split(/[-_]/)[0];
  return SUPPORTED_LANGS.find((l) => l.toLowerCase().split("-")[0] === base) ?? "en";
}

const catalogs: Partial<Record<Lang, Catalog>> = { en };

export function registerCatalog(lang: Lang, catalog: Catalog): void {
  catalogs[lang] = catalog;
}

/** Test seam: back to `en` only. */
export function resetCatalogs(): void {
  for (const l of SUPPORTED_LANGS) if (l !== "en") delete catalogs[l];
}

export function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}

/** Translate `key` for `lang`; a language whose catalog is not bundled falls back to `en`. */
export function translate(lang: string, key: CatalogKey, vars?: Record<string, string | number>): string {
  const catalog = catalogs[normalizeLang(lang)] ?? en;
  return interpolate(catalog[key] ?? en[key], vars);
}

/**
 * Register the catalogs this build carries. `__WELCOME_LANG__` is a build-time literal, so the
 * bundler drops the branches (and their `import()`) of every other language.
 */
export async function loadBuiltCatalogs(): Promise<void> {
  const built = __WELCOME_LANG__;
  const loads: Promise<void>[] = [];
  if (built === "all" || built === "hu") loads.push(import("./hu").then((m) => registerCatalog("hu", m.hu)));
  if (built === "all" || built === "zh-CN") loads.push(import("./zh-CN").then((m) => registerCatalog("zh-CN", m.zhCN)));
  await Promise.all(loads);
}

export type Translate = (key: CatalogKey, vars?: Record<string, string | number>) => string;

/** Translator bound to the dashboard's current language (re-renders on a `lang` message). */
export function useT(): Translate {
  const lang = useDashboardLang();
  return useCallback((key, vars) => translate(lang, key, vars), [lang]);
}
