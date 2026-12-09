/**
 * Registry fragment: models-settings. One author edits this file only (parallel authoring).
 * Each entry also needs its page `src/content/docs/<category>/<id>.mdx`.
 * See change: add-public-docs-animated-tutorials (task 8.1).
 */
import type { FeatureNode, ShotTarget } from "../docs-registry.ts";

const SETTINGS = { testid: "settings-content" };

/** A settings page (or plugin page) recorded as a cutout of the settings content. */
const page = (name: string, route: string, covers: string[], plugin?: string): ShotTarget => ({
  name, kind: "component", route, testid: "settings-content", ready: SETTINGS, viewports: ["desktop"], covers,
  ...(plugin ? { plugin } : {}),
});

export const FEATURES: FeatureNode[] = [
  {
    id: "settings-dashboard", title: "Dashboard settings", category: "mobile-sharing-settings",
    specs: ["settings-panel", "global-preferences", "pi-retry-settings"],
    blurb: "Tune how the dashboard starts, how sessions behave and how retries work.",
    shots: [
      page("settings-server", "/settings?tab=server", ["settings:server", "route:/settings/:page?/:sub?"]),
      page("settings-sessions", "/settings?tab=sessions", ["settings:sessions"]),
      {
        name: "settings-retry", kind: "view", route: "/settings?tab=sessions", ready: SETTINGS,
        setup: [{ scrollIntoView: { testid: "retry-schedule-preview" } }, { settle: 500 }], viewports: ["desktop"],
      },
      page("settings-developer", "/settings?tab=developer", ["settings:developer"]),
    ],
  },
  {
    id: "settings-models-roles", title: "Model roles & API proxy", category: "mobile-sharing-settings",
    specs: ["roles-settings-ui", "role-model-bindings", "model-proxy", "provider-auth-ui"],
    blurb: "Give each job a model, edit a provider, and share your models with other tools.",
    shots: [
      page("settings-roles", "/settings/plugins/roles", ["plugin-page:roles-plugin"], "roles-plugin"),
      {
        name: "settings-provider-edit", kind: "view", route: "/settings?tab=providers", ready: { testid: "add-provider-button" },
        setup: [{ click: { css: '[data-testid="provider-row"] button:has-text("Edit")' } }, { waitFor: { testid: "pane-main" } }, { settle: 600 }],
        viewports: ["desktop"], covers: ["dialog:ProviderEditDialog"],
      },
      {
        name: "settings-api-proxy", kind: "view", route: "/settings?tab=providers", ready: { testid: "add-provider-button" },
        setup: [{ scrollIntoView: { testid: "model-aliases-editor" } }, { settle: 500 }], viewports: ["desktop"],
      },
    ],
  },
  {
    id: "plugin-settings", title: "Plugins & their settings", category: "mobile-sharing-settings",
    specs: ["settings-panel", "provider-quota-surfacing", "hermes-memory-settings", "context-mode-settings"],
    blurb: "Switch add-ons on and off and adjust quota, cost, memory and context options.",
    shots: [
      page("settings-plugins", "/settings?tab=plugins", ["settings:plugins"]),
      page("settings-plugin-quota", "/settings/plugins/quota", ["plugin-page:quota-plugin"], "quota-plugin"),
      page("settings-plugin-cost", "/settings/plugins/cost-estimator", ["plugin-page:cost-estimator"], "cost-estimator"),
      page("settings-plugin-memory", "/settings/plugins/hermes-memory", ["plugin-page:hermes-memory-plugin"], "hermes-memory-plugin"),
      page("settings-plugin-context", "/settings/plugins/context-mode-settings", ["plugin-page:context-mode-settings-plugin"], "context-mode-settings-plugin"),
    ],
  },
  {
    id: "settings-pi-library", title: "Pi settings, instructions & library", category: "mobile-sharing-settings",
    specs: ["pi-agent-settings-editor", "pi-resource-scanning", "settings-panel"],
    blurb: "Edit pi's own settings and instruction files, and browse your agents, prompts and themes.",
    shots: [
      page("settings-pi-settings", "/settings?tab=pi-settings", ["settings:pi-settings"]),
      page("settings-instructions", "/settings?tab=instructions", ["settings:instructions"]),
      page("settings-library", "/settings?tab=prompts", ["settings:prompts", "settings:agents", "settings:themes"]),
    ],
  },
  {
    id: "settings-system", title: "Services, runtimes & vault", category: "mobile-sharing-settings",
    specs: ["services-settings-ui", "managed-services", "credential-vault"],
    blurb: "See the shared services the dashboard runs, the runtimes on this machine and your key vault.",
    shots: [
      page("settings-services", "/settings?tab=services", ["settings:services"]),
      page("settings-runtimes", "/settings?tab=runtimes", ["settings:runtimes"]),
      page("settings-vault", "/settings?tab=vault", ["settings:vault"]),
    ],
  },
];
