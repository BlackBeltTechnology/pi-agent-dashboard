/**
 * Worktree-local source alias shared by vite + vitest. The hoisted workspace symlink for
 * `pi-dashboard-shared` can escape to the main checkout, so the protocol types/validators
 * resolve to THIS tree's source. See change: add-welcome-tutorial.
 */
import path from "node:path";

export const aliases = [
  { find: "@blackbelt-technology/pi-dashboard-shared", replacement: path.resolve(__dirname, "../shared/src") },
];
