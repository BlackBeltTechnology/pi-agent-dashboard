#!/usr/bin/env node
/**
 * Sanitizes one SVG with the sanitizer of an installed dashboard server.
 *
 *   node scripts/sanitizer-install-smoke.mjs <install dir>
 *
 * jsdom loads the optional native `@napi-rs/canvas` when npm installed it, and a
 * broken native library can end the whole process. Only a separate process on a
 * real install shows that, so the standalone smoke scripts run this file and fail
 * on any exit code other than 0.
 * See change: upgrade-server-libs (test-plan #E11).
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const installDir = process.argv[2];
if (!installDir) {
  console.error("usage: sanitizer-install-smoke.mjs <install dir>");
  process.exit(2);
}

const serverRequire = createRequire(
  path.resolve(installDir, "node_modules/@blackbelt-technology/pi-dashboard-server/package.json"),
);
const purifyPath = serverRequire.resolve("isomorphic-dompurify");

/** Version of the addon jsdom would load, or `none`. */
function canvasVersion() {
  const jsdomRequire = createRequire(createRequire(purifyPath).resolve("jsdom"));
  for (const dir of jsdomRequire.resolve.paths("@napi-rs/canvas") ?? []) {
    const manifest = path.join(dir, "@napi-rs/canvas/package.json");
    if (fs.existsSync(manifest)) return JSON.parse(fs.readFileSync(manifest, "utf8")).version;
  }
  return "none";
}

// Printed before loading: a crash then still names the version.
console.log(`[smoke] @napi-rs/canvas next to jsdom: ${canvasVersion()}`);

const mod = serverRequire(purifyPath);
const purify = mod.default ?? mod;
const output = purify.sanitize("<svg><script>alert(1)</script><g/></svg>", { USE_PROFILES: { svg: true } });
if (output !== "<svg><g></g></svg>") {
  console.error(`[smoke] unexpected sanitizer output: ${output}`);
  process.exit(1);
}
console.log(`[smoke] sanitizer output: ${output}`);
