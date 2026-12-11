/**
 * Specimens this plugin contributes to the welcome tutorial (discovered by the welcome build as
 * `packages/<name>/src/specimens.tsx`; contract in `dashboard-plugin-runtime/specimens`): the KB state row and the
 * per-folder KB settings page, rendered from typed fixtures against a mock REST. Not loaded by the dashboard itself.
 * See change: add-welcome-tutorial (task 5.3).
 */
import { definePluginSpecimen, type ErasedSpecimenSpec, mockRoute } from "@blackbelt-technology/dashboard-plugin-runtime/specimens";
import { KB_ROW_FIXTURES, KB_SETTINGS_FIXTURES, type KbRowFixture, type KbSettingsFixture } from "./client/specimen-entries/fixtures.js";
import { catalog } from "./i18n.js";
import type { KbReindexRunning } from "./shared/kb-plugin-types.js";

const forCwd = (cwd: string) => ({ query: { cwd } });

export const specimens: Readonly<Record<string, ErasedSpecimenSpec>> = {
  "kb-row": definePluginSpecimen<KbRowFixture>({
    fixtures: KB_ROW_FIXTURES,
    env: (f) => ({
      plugin: { id: "kb", catalog },
      routes: [
        mockRoute("GET", "/api/kb/stats", f.stats, forCwd(f.cwd)),
        mockRoute<KbReindexRunning>("POST", "/api/kb/reindex", { status: "running", jobId: "specimen-job" }, forCwd(f.cwd)),
      ],
    }),
    load: () => import("./client/specimen-entries/kb-row.js"),
  }),
  "kb-settings": definePluginSpecimen<KbSettingsFixture>({
    fixtures: KB_SETTINGS_FIXTURES,
    env: (f) => ({
      plugin: { id: "kb", catalog },
      routes: [
        mockRoute("GET", "/api/kb/stats", f.stats, forCwd(f.cwd)),
        mockRoute("GET", "/api/kb/config", f.config, forCwd(f.cwd)),
        mockRoute("GET", "/api/kb/sources", f.sources, forCwd(f.cwd)),
        mockRoute("GET", "/api/kb/stale-summary", f.staleSummary, forCwd(f.cwd)),
      ],
    }),
    load: () => import("./client/specimen-entries/kb-settings.js"),
  }),
};
