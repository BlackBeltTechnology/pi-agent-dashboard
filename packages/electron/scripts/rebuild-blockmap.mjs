#!/usr/bin/env node
/**
 * Rewrite `<installer>.blockmap` from the installer as it is on disk.
 *
 * electron-builder writes the blockmap while it builds the installer. Signing
 * happens later and changes the file, so the original blockmap is stale.
 * `buildBlockMap` is internal to app-builder-lib; rebuild-blockmap.test.ts fails
 * when an upgrade moves it. `latest.yml` is refreshed separately by
 * scripts/merge-latest-yml.py --refresh.
 *
 * Usage: node rebuild-blockmap.mjs <installer.exe>
 * See change: windows-authenticode-signing (D6).
 */
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);

export async function rebuildBlockmap(installer) {
  const { buildBlockMap } = require("app-builder-lib/out/targets/blockmap/blockmap");
  const out = `${installer}.blockmap`;
  await buildBlockMap(installer, "gzip", out);
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const installer = process.argv[2];
  if (!installer) {
    console.error("usage: rebuild-blockmap.mjs <installer.exe>");
    process.exit(2);
  }
  console.log(`rebuilt ${await rebuildBlockmap(path.resolve(installer))}`);
}
