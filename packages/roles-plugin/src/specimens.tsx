/**
 * Specimens this plugin contributes to the welcome tutorial (discovered by the welcome build as
 * `packages/<name>/src/specimens.tsx`; contract in `dashboard-plugin-runtime/specimens`): the Model roles grid, rendered
 * from typed fixtures through the plugin config store. Not loaded by the dashboard itself.
 * See change: add-welcome-tutorial (task 5.3).
 */
import { definePluginSpecimen, type ErasedSpecimenSpec, mockRoute } from "@blackbelt-technology/dashboard-plugin-runtime/specimens";
import { catalog } from "./i18n.js";
import { ROLES_FIXTURES, type RolesConfigFixture } from "./specimen-entries/fixtures.js";

export const specimens: Readonly<Record<string, ErasedSpecimenSpec>> = {
  "model-roles": definePluginSpecimen<RolesConfigFixture>({
    fixtures: ROLES_FIXTURES,
    env: (f) => ({
      plugin: { id: "roles", catalog },
      pluginConfigs: { roles: { ...f } },
      routes: [
        mockRoute("GET", "/api/roles/used-by", { usedBy: {} }),
        // The Roles section refreshes from its session-less feed on mount; answer with the fixture's own frame.
        mockRoute("GET", "/api/plugins/roles/feed", {
          roles: f.roles,
          presets: f.presets,
          activePreset: f.activePreset,
          builtinRoleNames: f.builtinRoleNames,
        }),
      ],
    }),
    load: () => import("./specimen-entries/roles-settings.js"),
  }),
};
