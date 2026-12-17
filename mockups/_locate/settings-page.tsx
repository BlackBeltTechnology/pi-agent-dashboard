// Shared Settings page (helper module, NOT a mock: `_`-prefixed dir, no mock.tsx).
// Renders the REAL `SettingsPanel` (today's shipped Settings overlay) at a given page,
// wrapped in the same providers `main.tsx` mounts (UiPrimitiveProvider, Router, Theme, I18n,
// Mobile) plus the plugin context `DashboardPage` uses. The URL is an in-memory wouter location,
// so rail clicks navigate inside the pane. Data comes from the mock's `fixtures` (HAR captured
// from an isolated dashboard). Use it for Current panes (fidelity R2) and Locate frames.
// Import in a mock as `@locate/settings-page.tsx`. See change: redesign-settings-ux-and-onboarding.
import { SettingsPanel } from "@app/components/settings/SettingsPanel.tsx";
import { ThemeProvider } from "@app/components/settings/ThemeProvider.tsx";
import { PLUGIN_REGISTRY } from "@app/generated/plugin-registry.tsx";
import { MobileProvider } from "@app/hooks/useMobile.tsx";
import { I18nProvider } from "@app/lib/i18n/i18n.tsx";
import { createHostPrimitiveRegistry } from "@app/lib/plugins/host-primitives.tsx";
import { createSlotRegistry, PluginContextProvider } from "@rt/host.ts";
import { UiPrimitiveProvider } from "@rt/index.ts";
import { useMemo } from "react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const primitives = createHostPrimitiveRegistry();

type Registry = ReturnType<typeof createSlotRegistry>;
/** A PROPOSED plugin a mock adds next to the bundled ones (its server row comes from the mock's `/api/plugins` fixture). */
export interface ExtraPlugin {
  id: string;
  displayName: string;
  claims: Parameters<Registry["addClaim"]>[0][];
}

/** The bundled plugins' claims, registered the way `App.tsx` does at startup, so embedded plugin
 *  sections (Roles on Default model & roles) render instead of an empty box. */
function bundledRegistry(extra: readonly ExtraPlugin[] = []) {
  const registry = createSlotRegistry();
  for (const entry of PLUGIN_REGISTRY) {
    registry.registerPlugin({ id: entry.manifest.id, displayName: entry.manifest.displayName, eventTypes: entry.manifest.eventTypes, cardSections: entry.manifest.cardSections, toolCallCategories: entry.manifest.toolCallCategories });
    for (const claim of entry.claims) registry.addClaim(claim);
  }
  for (const p of extra) {
    registry.registerPlugin({ id: p.id, displayName: p.displayName });
    for (const claim of p.claims) registry.addClaim(claim);
  }
  return registry;
}
const noop = () => {};

/** Today's Settings overlay opened at `/settings/<page>` (or any `path`, e.g. a folder settings route). */
export function SettingsPage({ page = "general", path, extraPlugins }: { page?: string; path?: string; extraPlugins?: readonly ExtraPlugin[] }) {
  const loc = useMemo(() => memoryLocation({ path: path ?? `/settings/${page}` }), [page, path]);
  const registry = useMemo(() => bundledRegistry(extraPlugins), [extraPlugins]);
  return (
    <UiPrimitiveProvider value={primitives}>
      <Router hook={loc.hook}>
        <ThemeProvider>
          <I18nProvider>
            <MobileProvider>
              <PluginContextProvider registry={registry} sessions={[]}>
                {/* Same surface as the real overlay: shared Dialog panel is --bg-secondary (client-utils/src/Dialog.tsx). */}
                <div className="flex h-full flex-col bg-[var(--bg-secondary)] text-[var(--text-primary)]" data-testid="settings-page-host">
                  <SettingsPanel onMessage={() => noop} ws={null} onBack={noop} selectedCwd={undefined} />
                </div>
              </PluginContextProvider>
            </MobileProvider>
          </I18nProvider>
        </ThemeProvider>
      </Router>
    </UiPrimitiveProvider>
  );
}
