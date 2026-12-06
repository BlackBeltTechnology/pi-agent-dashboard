#!/usr/bin/env node
/**
 * spec-collateral — thin wrapper over the `openspec-pipeline spec-collateral`
 * subcommand (change: add-portable-openspec-pipeline; original change:
 * add-spec-collateral-scan). The scan logic lives in
 * `packages/openspec-pipeline/src/spec-collateral.ts`; this file keeps the
 * historical `node scripts/spec-collateral.mjs --change <name> …` entry point and
 * its pure-function exports working. Needs `packages/openspec-pipeline/dist`
 * (built by `pnpm install` / the vitest globalSetup / `pnpm --filter
 * @blackbelt-technology/pi-dashboard-openspec-pipeline build`).
 *
 *   node scripts/spec-collateral.mjs --change <name> [--specs <dir>] [--top <n>] [--json]
 */
import { pathToFileURL } from "node:url";

export {
  deltaTouchedRequirements,
  extractIdentifiers,
  parseRequirements,
  renderMarkdown,
  scanCollateral,
} from "../packages/openspec-pipeline/dist/spec-collateral.js";

import { main } from "../packages/openspec-pipeline/dist/spec-collateral.js";

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = main(process.argv.slice(2));
}
