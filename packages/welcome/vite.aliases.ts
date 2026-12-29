/**
 * Worktree-local source aliases shared by vite + vitest. The hoisted workspace symlinks can escape to the
 * main checkout, so every first-party package the specimens pull in resolves to THIS tree's source (same
 * approach as `team-app`). Specific subpath keys MUST precede the bare key (prefix match).
 * See change: add-welcome-tutorial.
 */
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const p = (...s: string[]) => path.join(root, ...s);

export const aliases = [
  { find: "@blackbelt-technology/pi-dashboard-web/specimens", replacement: p("client/src/specimens/index.ts") },
  { find: "@blackbelt-technology/pi-dashboard-shared", replacement: p("shared/src") },
  { find: "@blackbelt-technology/pi-dashboard-client-utils", replacement: p("client-utils/src") },
  { find: "@blackbelt-technology/pi-dashboard-app-kit/react", replacement: p("app-kit/src/react/index.ts") },
  { find: "@blackbelt-technology/pi-dashboard-app-kit", replacement: p("app-kit/src/index.ts") },
  { find: "@blackbelt-technology/dashboard-plugin-runtime/server", replacement: p("dashboard-plugin-runtime/src/server/index.ts") },
  { find: "@blackbelt-technology/dashboard-plugin-runtime/context", replacement: p("dashboard-plugin-runtime/src/plugin-context.tsx") },
  { find: "@blackbelt-technology/dashboard-plugin-runtime/embedded-app", replacement: p("dashboard-plugin-runtime/src/embedded-app.tsx") },
  { find: "@blackbelt-technology/dashboard-plugin-runtime/host", replacement: p("dashboard-plugin-runtime/src/host.ts") },
  { find: "@blackbelt-technology/dashboard-plugin-runtime/sdk", replacement: p("dashboard-plugin-runtime/src/sdk.ts") },
  { find: "@blackbelt-technology/dashboard-plugin-runtime/specimens", replacement: p("dashboard-plugin-runtime/src/specimens.ts") },
  { find: "@blackbelt-technology/dashboard-plugin-runtime", replacement: p("dashboard-plugin-runtime/src/index.ts") },
];
