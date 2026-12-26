// pi-agent-dashboard mock options: real client components in Current | Proposed frames.
// A plain options object, NOT a build config: the mock site inherits the client's
// build shape (plugins, aliases, css, define) from package.json "mockSite"
// (launcher + packages/client/vite.config.ts). Run: serve_mock_site{} or `npm run mocks`.
// Installed consumers import "@blackbelt-technology/frontend-mockup-loop/src/mock-site/options.mjs";
// this repo ships that package, so it imports the source path.
// See change: add-live-component-mock-site (design D2, D8), add-mock-site-exact-env (D9).
import { existsSync } from "node:fs";
import path from "node:path";
import { defineMockSite } from "../packages/mockup-loop/src/mock-site/options.mjs";

const pkg = (p: string) => path.join(__dirname, "..", "packages", p);

export default defineMockSite({
  title: "Dashboard mocks",
  // Settings mocks render the real SettingsPanel as unbundled dev modules (~1,070 requests);
  // 700 failed every settings mock. ms keeps the 3000 default.
  budget: { requests: 1200, ms: 3000 },
  app: "./mock-site.app.tsx",
  // First entry is the default; "system" follows prefers-color-scheme like the dashboard (useTheme).
  themes: [
    { id: "system", label: "System", system: { dark: "dark", light: "light" } },
    { id: "dark", label: "Dark", attrs: { "data-theme": null } },
    { id: "light", label: "Light", attrs: { "data-theme": "light" } },
  ],
  // Mock-only aliases the client config lacks (its own aliases are inherited).
  aliases: {
    "@app": pkg("client/src"),
    // Plugin sources for plugin-surface mocks (package `exports` block deep imports).
    "@automation": pkg("automation-plugin/src"),
    // Browser relay badge + OBS client (app-bar status chips). See change: add-app-bar-status-slot.
    "@browser": pkg("browser-plugin/src"),
    "@obs": pkg("obs-studio-plugin/src"),
    "@atlas": pkg("skill-atlas-plugin/src"),
    "@gmail": pkg("gmail-plugin/src"),
    // KB plugin sources (shipped FolderKbSection / KbSettingsPanel for the Current panes).
    // See change: redesign-kb-folder-page-and-stale-resolver.
    "@kb": pkg("kb-plugin/src"),
    "@sim": pkg("sim-plugin/src"),
    // Agent-teams shared contracts (types, snapshot, mail envelope) for typed fixtures; no production client code.
    "@teams": pkg("agent-teams-plugin/src"),
    // The plugin runtime from THIS checkout. A mock outside packages/ resolves the bare specifier to a different
    // copy in a git worktree (node_modules lookup), which splits React contexts (slot registry, primitives).
    "@rt": pkg("dashboard-plugin-runtime/src"),
    // Shared dashboard Locate page (helper module `_locate/`, not a mock). See change: add-mock-locate-frame (D7).
    "@locate": path.join(__dirname, "_locate"),
    // Externalized plugins: aliased only while their package directory exists (absent in the removal tree).
    // See change: externalize-flows-and-subagents (task 5.5).
    ...Object.fromEntries(
      [["@flows", "flows-plugin"], ["@subagents", "subagents-plugin"]]
        .filter(([, dir]) => existsSync(pkg(dir)))
        .map(([alias, dir]) => [alias, pkg(`${dir}/src`)]),
    ),
    // Proposed ticket board (mock-only app code shared by the add-ticket-boardui mocks; helper dir, not a mock).
    "@ticket-board": path.join(__dirname, "..", "openspec", "changes", "add-ticket-boardui", "mockups", "_board"),
    // Shared composer harness for the mobile-enter-newline phone + desktop mocks (helper dir, not a mock).
    "@enter-key": path.join(__dirname, "..", "openspec", "changes", "archive", "2026-12-11-mobile-enter-newline", "mockups", "_composer"),
  },
});
