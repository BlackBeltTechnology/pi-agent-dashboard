/**
 * Updater routing contract for the merged `latest-mac.yml` (test-plan #E3, #E4).
 *
 * Runs electron-updater's REAL `MacUpdater.filterFilesForArch` + `findFile`
 * (the two calls `MacUpdater.doDownloadUpdate` makes) against a merged
 * fixture, so a dependency bump that changes the arch routing fails here
 * instead of silently re-routing installed clients. `package.json` floats on
 * `^6.3.0`; the lockfile pins 6.8.9.
 *
 * See change: add-macos-update-zip (D2).
 */

// Deep imports: the main entry instantiates the platform updater on import.
import { MacUpdater } from "electron-updater/out/MacUpdater.js";
import { findFile } from "electron-updater/out/providers/Provider.js";
import { describe, expect, it } from "vitest";

const BASE = "https://github.com/BlackBeltTechnology/pi-agent-dashboard/releases/download/v0.13.0/";

function resolved(names: string[]) {
  return names.map((name) => ({
    url: new URL(name, BASE),
    info: { url: name, sha512: `sha-${name}`, size: 1 },
  }));
}

// Order as the merge emits it: arm64 leg first (LC_ALL=C sort), argv order within a leg.
const MERGED = resolved([
  "PI-Dashboard-0.13.0-arm64.zip",
  "PI-Dashboard-0.13.0-arm64.dmg",
  "PI-Dashboard-0.13.0-x64.zip",
  "PI-Dashboard-0.13.0-x64.dmg",
]);

type Files = ReturnType<typeof resolved>;
// `filterFilesForArch` is a protected static; reach it through a structural view.
const filterFilesForArch = (MacUpdater as unknown as { filterFilesForArch(files: Files, isArm64Mac: boolean): Files })
  .filterFilesForArch;

const pick = (files: Files, isArm64Mac: boolean) =>
  findFile(filterFilesForArch(files, isArm64Mac), "zip", ["pkg", "dmg"])?.info.url;

describe("E3: merged latest-mac.yml routes each Mac to its own arch ZIP", () => {
  it("an arm64 Mac (incl. Rosetta) gets the arm64 ZIP", () => {
    expect(pick(MERGED, true)).toBe("PI-Dashboard-0.13.0-arm64.zip");
  });

  it("an x64 Mac gets the x64 ZIP", () => {
    expect(pick(MERGED, false)).toBe("PI-Dashboard-0.13.0-x64.zip");
  });
});

describe("E4: DMG-only metadata (the v0.12.0 shape) has no installable ZIP", () => {
  it("findFile returns undefined — the ERR_UPDATER_ZIP_FILE_NOT_FOUND condition", () => {
    const dmgOnly = resolved(["PI-Dashboard-0.12.0-arm64.dmg", "PI-Dashboard-0.12.0-x64.dmg"]);
    expect(findFile(dmgOnly, "zip", ["pkg", "dmg"])).toBeUndefined();
  });
});
