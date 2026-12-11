/**
 * `SpecimenProvider` — the context stack a dashboard component needs to render standalone in the welcome
 * tutorial's opaque-origin frame (design D7): mock REST (`env.routes`), mock WS store
 * (`PluginContextProvider` with fixture sessions + recorded `send`), in-memory storage, theme and language
 * from the host frame, an in-memory router, and a lean UI-primitive registry. NO network, NO real storage.
 *
 * The side-effecting globals (fetch / storage / WebSocket) live in `specimen-host.ts` (refcounted: a chapter
 * mounts many specimens). The theme is NOT applied here: the frame owns the real tokens (bridge `theme`),
 * so a static theme state is provided instead of `ThemeProvider`.
 *
 * See change: add-welcome-tutorial (task 5.2).
 */
import { createUiPrimitiveRegistry, registerUiPrimitive, UiPrimitiveProvider } from "@blackbelt-technology/dashboard-plugin-runtime";
import { CurrentPluginLayer, createSlotRegistry, initPluginConfigs, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import type { MockRoute, SpecimenEnvSpec } from "@blackbelt-technology/dashboard-plugin-runtime/specimens";
import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { StaticThemeProvider } from "../components/settings/ThemeProvider.js";
import { MobileProvider } from "../hooks/useMobile.js";
import type { ThemeState } from "../hooks/useTheme.js";
import { ApiContext } from "../lib/api/api-context.js";
import { I18nProvider, type Language, loadCatalog, normalizeLanguage, registerPluginCatalog, useI18n } from "../lib/i18n/i18n.js";
import { ModelSelectorPrimitive, ThinkingLevelSelectorPrimitive } from "../lib/plugins/shell-primitives.js";
import { SessionAssetsProvider } from "../lib/session/SessionAssetsContext.js";
import { DisplayPrefsProvider } from "../lib/state/DisplayPrefsContext.js";
import { acquireSpecimenHost } from "./specimen-host.js";

/** What one fixture needs around its component (routes, plugin config, sessions, URL, plugin identity). */
export type SpecimenEnv = SpecimenEnvSpec;

export interface SpecimenProviderProps {
  mode: "light" | "dark";
  themeName: string;
  /** Frame language (`en` | `hu` | `zh-CN`); unknown values fall back to `en`. */
  lang: string;
  env?: SpecimenEnv;
  children: ReactNode;
}

const NO_ROUTES: readonly MockRoute[] = [];
const NO_SESSIONS: DashboardSession[] = [];
const DISPLAY_PREFS = { global: undefined, getSessionOverride: () => undefined };

/** Only what specimens use; any other primitive key throws a clear error from `useUiPrimitive`. */
function buildPrimitives() {
  const registry = createUiPrimitiveRegistry();
  registerUiPrimitive(registry, UI_PRIMITIVE_KEYS.modelSelector, ModelSelectorPrimitive);
  registerUiPrimitive(registry, UI_PRIMITIVE_KEYS.thinkingLevelSelector, ThinkingLevelSelectorPrimitive);
  return registry;
}

/** Bridges the client i18n runtime to the plugin runtime's `t` / `language`. */
function PluginBridge({ sessions, children }: { sessions: DashboardSession[]; children: ReactNode }) {
  const { t, language } = useI18n();
  const [registry] = useState(() => createSlotRegistry());
  return (
    <PluginContextProvider registry={registry} sessions={sessions} connectionStatus="connected" t={t} language={language}>
      {children}
    </PluginContextProvider>
  );
}

export function SpecimenProvider({ mode, themeName, lang, env, children }: SpecimenProviderProps) {
  const language: Language = normalizeLanguage(lang) ?? "en";
  const routes = env?.routes ?? NO_ROUTES;

  // Mocks must be live before the children's first render (they read storage/fetch in initialisers):
  // acquire synchronously on first render, release on unmount.
  const [release] = useState(() => acquireSpecimenHost(routes, language));
  useEffect(() => release, [release]);

  // Core catalogs for non-English load lazily; render once the active one has arrived.
  const [ready, setReady] = useState(language === "en");
  useEffect(() => {
    let live = true;
    void loadCatalog(language).then(() => live && setReady(true));
    return () => {
      live = false;
    };
  }, [language]);

  const pluginConfigs = env?.pluginConfigs;
  useMemo(() => {
    if (pluginConfigs) initPluginConfigs(pluginConfigs);
  }, [pluginConfigs]);

  const plugin = env?.plugin;
  useMemo(() => {
    if (plugin?.catalog) registerPluginCatalog(plugin.id, plugin.catalog);
  }, [plugin]);

  const theme = useMemo<ThemeState>(
    () => ({ preference: mode, resolved: mode, themeName, setPreference: () => {}, setThemeName: () => {} }),
    [mode, themeName],
  );
  const primitives = useMemo(buildPrimitives, []);
  const location = useMemo(() => memoryLocation({ path: env?.path ?? "/" }), [env?.path]);

  if (!ready) return null;
  return (
    <ApiContext.Provider value="">
      <Router hook={location.hook} searchHook={location.searchHook}>
        <StaticThemeProvider value={theme}>
          <I18nProvider key={language}>
            <MobileProvider>
              <SessionAssetsProvider assets={undefined}>
                <DisplayPrefsProvider value={DISPLAY_PREFS}>
                  <UiPrimitiveProvider value={primitives}>
                    <PluginBridge sessions={env?.sessions ?? NO_SESSIONS}>
                      {plugin ? <CurrentPluginLayer pluginId={plugin.id}>{children}</CurrentPluginLayer> : children}
                    </PluginBridge>
                  </UiPrimitiveProvider>
                </DisplayPrefsProvider>
              </SessionAssetsProvider>
            </MobileProvider>
          </I18nProvider>
        </StaticThemeProvider>
      </Router>
    </ApiContext.Provider>
  );
}
