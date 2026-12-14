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
      page("settings-server", "/settings/server", ["settings:server", "route:/settings/:page?/:sub?"]),
      page("settings-sessions", "/settings/sessions", ["settings:sessions"]),
      {
        name: "settings-retry", kind: "view", route: "/settings/sessions", ready: SETTINGS,
        setup: [{ scrollIntoView: { testid: "retry-summary" } }, { settle: 500 }], viewports: ["desktop"],
      },
      page("settings-developer", "/settings/developer", ["settings:developer"]),
    ],
  },
  {
    id: "settings-models-roles", title: "Default model, roles & model proxy", category: "mobile-sharing-settings",
    specs: ["roles-settings-ui", "role-model-bindings", "model-proxy", "provider-auth-ui"],
    blurb: "Give each job a model, edit a provider, and share your models with other tools.",
    shots: [
      page("settings-roles", "/settings/default-model", ["plugin-page:roles-plugin"], "roles-plugin"),
      {
        name: "settings-provider-edit", kind: "view", route: "/settings/providers", ready: { testid: "add-provider-button" },
        setup: [{ click: { css: '[data-testid="provider-row"] button:has-text("Edit")' } }, { waitFor: { testid: "pane-main" } }, { settle: 600 }],
        viewports: ["desktop"], covers: ["dialog:ProviderEditDialog"],
      },
      {
        // The one Advanced of an API-key provider's Edit dialog, with the Variables row (change: merge-provider-env-into-advanced).
        name: "settings-provider-edit-variables", kind: "view", route: "/settings/providers", ready: { testid: "add-provider-button" },
        setup: [
          { click: { css: '[data-testid="provider-row"][data-row-id="openai-api"] button:has-text("Edit")' } },
          { waitFor: { css: '[data-testid="advanced-rows"][data-loaded="1"]' } },
          { click: { css: '[data-testid="provider-edit-dialog"] summary:has-text("Advanced")' } },
          { waitFor: { testid: "open-variables" } }, { settle: 600 },
        ],
        viewports: ["desktop"], covers: ["dialog:ProviderEditDialog"],
      },
      page("settings-api-proxy", "/settings/model-proxy", []),
    ],
  },
  {
    id: "plugin-settings", title: "Add-ons & their settings", category: "mobile-sharing-settings",
    specs: ["settings-panel", "provider-quota-surfacing", "hermes-memory-settings", "context-mode-settings"],
    blurb: "Switch add-ons on and off and adjust quota, cost, memory and context options.",
    shots: [
      page("settings-plugins", "/settings/add-ons", ["settings:plugins"]),
      page("settings-plugin-quota", "/settings/plugins/quota", ["plugin-page:quota-plugin"], "quota-plugin"),
      page("settings-plugin-cost", "/settings/plugins/cost-estimator", ["plugin-page:cost-estimator"], "cost-estimator"),
      page("settings-plugin-memory", "/settings/plugins/hermes-memory", ["plugin-page:hermes-memory-plugin"], "hermes-memory-plugin"),
      page("settings-plugin-context", "/settings/plugins/context-mode-settings", ["plugin-page:context-mode-settings-plugin"], "context-mode-settings-plugin"),
    ],
  },
  {
    id: "settings-pi-library", title: "pi settings, instructions & library", category: "mobile-sharing-settings",
    specs: ["pi-agent-settings-editor", "pi-resource-scanning", "settings-panel"],
    blurb: "Edit pi's own settings and instruction files, and browse your skills, agents, prompts and themes.",
    shots: [
      page("settings-pi-settings", "/settings/pi", ["settings:pi-settings"]),
      page("settings-instructions", "/settings/agent-instructions", ["settings:instructions"]),
      page("settings-library", "/settings/library/skills", ["settings:prompts", "settings:agents", "settings:themes", "plugin-page:skill-search-settings-plugin"]),
    ],
  },
  {
    id: "settings-system", title: "Services, runtimes & secrets", category: "mobile-sharing-settings",
    specs: ["services-settings-ui", "managed-services", "credential-vault"],
    blurb: "See the shared services the dashboard runs, the runtimes on this machine and your secrets.",
    shots: [
      page("settings-services", "/settings/services", ["settings:services"]),
      page("settings-runtimes", "/settings/services/runtimes", ["settings:runtimes"]),
      page("settings-vault", "/settings/secrets", ["settings:vault"]),
    ],
  },
];
