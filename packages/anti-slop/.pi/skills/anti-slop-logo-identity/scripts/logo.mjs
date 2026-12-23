#!/usr/bin/env node
// Launcher for the logo tool.
//
// Checkout: run `src/bin/logo.ts` directly (Node strips the types), never a
// stale `dist/`. Installed package: `src/` is not shipped, and Node refuses to
// strip types under node_modules, so run the esbuild bundle `dist/logo.mjs`.
import { existsSync } from "node:fs";

const root = new URL("../../../../", import.meta.url);
const entry = ["src/bin/logo.ts", "dist/logo.mjs"].map((p) => new URL(p, root)).find((u) => existsSync(u));

if (entry) {
  await import(entry.href);
} else {
  console.error("logo.mjs: dist/logo.mjs is missing. Reinstall the package, or run `node scripts/build.mjs` in it.");
  process.exitCode = 1;
}
