// Google accounts once the built-in pi-dashboard.dev app ships (ship-google-builtin-app).
// Frame 1: Current and Proposed are the SAME shipped GoogleSettings + ConnectDialog; only the server state
// differs (`builtin.available` false today because BUILT_IN is empty, true once the verified clients ship).
// The kit has no per-side fixtures, so the handler reads the pane's side from its `?pane=<id>/<frame>/<side>` URL.
// The Drive picker frames moved to change add-google-drive-picker (mockups/2026-12-15-google-drive-picker).
// See change: ship-google-builtin-app.
import { UiPrimitiveProvider } from "@blackbelt-technology/dashboard-plugin-runtime";
import { GoogleSettings } from "@blackbelt-technology/pi-dashboard-google-plugin/src/client/GoogleSettings.tsx";
import type { GoogleState } from "@blackbelt-technology/pi-dashboard-google-plugin/src/client/types.ts";
import { createHostPrimitiveRegistry } from "@app/lib/plugins/host-primitives.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import type { ReactNode } from "react";

const registry = createHostPrimitiveRegistry();
const Host = ({ children }: { children: ReactNode }) => (
  <UiPrimitiveProvider value={registry}>
    <div className="bg-[var(--bg-primary)] p-4 text-[var(--text-primary)]">{children}</div>
  </UiPrimitiveProvider>
);

/** A fresh install: no accounts, no organisation sign-in, data-use disclosure not yet accepted. */
const fresh = (builtin: GoogleState["builtin"]): GoogleState =>
  ({
    browser: "local",
    builtin,
    clients: [],
    accounts: [],
    autoSetup: { available: false, local: true, reason: "service_missing" },
    disclosure: { version: 1, accepted: false },
  }) as GoogleState;

const TODAY = fresh({ available: false });
const SHIPPED = fresh({ available: true, ref: "builtin", clientId: "318204457716-pidash0local.apps.googleusercontent.com" });

const paneSide = () => (new URLSearchParams(globalThis.location?.search ?? "").get("pane") ?? "").split("/")[2];
const fixtures = (): Fixtures => ({
  http: { "GET /api/plugins/google/state": () => (paneSide() === "current" ? TODAY : SHIPPED) },
});
const locateFixtures = (): Fixtures => ({ http: { "GET /api/plugins/google/state": () => SHIPPED }, har });

const openConnect = { say: "Connect a Google account", target: "google-connect", act: "click" as const, expect: "google-connect-body" };

const mock: Mock = {
  title: "Google accounts - connect without your own Google Cloud app",
  category: "Settings",
  change: "ship-google-builtin-app",
  locate: {
    page: <SettingsPage path="/settings/plugins/google" />,
    fixtures: locateFixtures,
    script: [openConnect, { say: "Connect a Google account", target: "google-connect-body", act: "spot" }],
  },
  frames: [
    {
      title: "Connect dialog - fresh install",
      why: "Today a fresh install must set up an own Google Cloud client; shipped, Continue with Google just works.",
      width: 760,
      fixtures,
      side: "both",
      current: (
        <Host>
          <Issue n={1} tip="Own Google Cloud client required" block>
            <GoogleSettings />
          </Issue>
        </Host>
      ),
      proposed: (
        <Host>
          <Fix n={1} tip="Built-in app: Continue with Google" block>
            <GoogleSettings />
          </Fix>
        </Host>
      ),
      script: [openConnect, { say: "What the dialog offers", target: "google-connect-body", act: "spot" }],
    },
  ],
};
export default mock;
