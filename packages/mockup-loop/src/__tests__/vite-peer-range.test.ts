/**
 * The published `vite` peer range must exclude every version affected by the
 * dev-server advisory GHSA-p4f5-76q4-ffq7: the mock site can serve over the LAN.
 * The LAN check at start accepts the same versions.
 * See change: bump-runtime-security-advisories (test-plan #E3), upgrade-build-toolchain (test-plan #E7).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { satisfies } from "semver";
import { describe, expect, it } from "vitest";
import { isLanSafeVite } from "../mock-site/plugin.mjs";

const manifest = JSON.parse(readFileSync(fileURLToPath(new URL("../../package.json", import.meta.url)), "utf8"));
const range: string = manifest.peerDependencies.vite;

describe("mockup-loop vite peer range", () => {
  it.each(["5.4.21", "6.4.5", "7.3.7", "8.0.0", "8.1.6", "8.2.4", "8.3.6", "8.3.99"])("rejects affected or unsupported %s", (version) => {
    expect(satisfies(version, range)).toBe(false);
    expect(isLanSafeVite(version)).toBe(false);
  });

  it.each(["6.4.6", "7.3.8", "8.4.0", "8.4.6"])("accepts fixed %s", (version) => {
    expect(satisfies(version, range)).toBe(true);
    expect(isLanSafeVite(version)).toBe(true);
  });
});
