// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).

import React from "react";
import { useLaunchSource } from "../../../hooks/useLaunchSource.js";


// Vault page: its own chunk, off the entry gzip cap. See change: retro-ux-credential-vault.
export const ServicesPages = React.lazy(() => import("../services/ServicesPages.js").then((m) => ({ default: m.ServicesPages })));

export const VaultSection = React.lazy(() => import("../vault/VaultSection.js").then((m) => ({ default: m.VaultSection })));

// Electron-only: its own chunk, off the entry gzip cap (Settings is eager).
export const RuntimeUpdatesSection = React.lazy(() =>
  import("../../packages/RuntimeUpdatesSection.js").then((m) => ({ default: m.RuntimeUpdatesSection })),
);

/** Runtime overlay updates are desktop-app only. See change: electron-runtime-overlay-updates. */
export function ElectronRuntimeUpdates() {
  return useLaunchSource() === "electron" ? (
    <React.Suspense fallback={null}>
      <RuntimeUpdatesSection />
    </React.Suspense>
  ) : null;
}
