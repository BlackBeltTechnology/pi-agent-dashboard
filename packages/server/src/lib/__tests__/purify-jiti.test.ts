/**
 * Regression: `loadPurify()` must sanitize correctly under the server's real
 * loader — `node --import native-ts-register.mjs`. Unlike the old async
 * `module.register` hooks, `module.registerHooks` also sees CommonJS
 * `require()`, so this pins that jsdom's interfaces.js <-> create-element.js
 * require cycle (`createRequire` of `isomorphic-dompurify`) still works.
 * The file keeps its historical name; the loader is native now.
 *
 * See change: strip-only-native-ts-loader (test-plan #E7), upgrade-server-libs
 * (test-plan #E6, #E10).
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveNativeTsLoader } from "@blackbelt-technology/pi-dashboard-shared/platform/ts-loader-select.mjs";
import { describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const nativeRegister = resolveNativeTsLoader();

/** Runs a fixture in a child process under the server's loader and returns its stdout. */
function runFixture(name: string): string {
  const res = spawnSync(
    process.execPath,
    ["--no-warnings", "--import", nativeRegister, path.join(here, "fixtures", name)],
    { encoding: "utf8", timeout: 60_000 },
  );
  expect(res.status, res.stderr).toBe(0);
  return res.stdout.trim();
}

describe("loadPurify under the native TypeScript loader", () => {
  it("sanitizes SVG (jsdom usable) when loaded via the server loader", () => {
    expect(runFixture("purify-under-jiti.ts")).toBe("<svg><g></g></svg>");
  }, 90_000);

  // jsdom 31 loads the optional native `@napi-rs/canvas` when it is installed.
  it("#E6 sanitizes when the native canvas addon cannot be loaded", () => {
    const { svg, requests } = JSON.parse(runFixture("purify-broken-canvas-addon.ts"));
    expect(svg).toBe("<svg><g></g></svg>");
    expect(requests).toBeGreaterThan(0);
  }, 90_000);

  it("#E10 untrusted markup never reaches the native canvas addon", () => {
    const { kept, sanitizing, control } = JSON.parse(runFixture("purify-recorded-canvas-addon.ts"));
    // The images survive the HTML profiles, so the sanitizer really built them.
    expect(kept.slice(0, 2)).toEqual([true, true]);
    expect(sanitizing).toEqual([]);
    expect(control).toEqual(expect.arrayContaining(["Image", "createCanvas"]));
  }, 90_000);
});
