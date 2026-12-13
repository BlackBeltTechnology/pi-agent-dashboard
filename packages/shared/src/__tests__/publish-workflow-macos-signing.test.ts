/**
 * Contract: macOS signing + notarisation wiring (change: macos-notarization).
 *  - _electron-build.yml: keychain import → make step (APPLE_* env) → DMG
 *    notarise/staple → verify, in that order, no electron-builder re-sign.
 *  - publish.yml: passes secrets and guards stable tags on missing secrets.
 */
import fs from "node:fs";
import path from "node:path";
import url from "node:url";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const WF = path.resolve(__dirname, "..", "..", "..", "..", ".github", "workflows");
const buildSrc = fs.readFileSync(path.join(WF, "_electron-build.yml"), "utf8");
const publishSrc = fs.readFileSync(path.join(WF, "publish.yml"), "utf8");

interface Step { name?: string; if?: string; env?: Record<string, string>; run?: string }
const build = parseYaml(buildSrc);
const publish = parseYaml(publishSrc);
const steps: Step[] = build.jobs.build.steps;
const idx = (name: string) => steps.findIndex((s) => s.name === name);

describe("macOS signing contract", () => {
  const importIdx = idx("Import macOS signing certificate");
  const makeIdx = idx("Make Electron distributables (macOS)");

  it("imports the certificate before the macOS make step, both darwin-only", () => {
    expect(importIdx).toBeGreaterThan(-1);
    expect(makeIdx).toBeGreaterThan(importIdx);
    expect(steps[importIdx].if).toContain("darwin");
    expect(steps[makeIdx].if).toContain("darwin");
  });

  it("import step skips itself without CSC_LINK and builds a temp keychain", () => {
    const run = steps[importIdx].run ?? "";
    expect(run).toContain("CSC_LINK");
    expect(run).toMatch(/exit 0/);
    expect(run).toContain("security create-keychain");
    expect(run).toContain("security import");
    expect(run).toContain("set-key-partition-list");
  });

  it("make step exports the APPLE_* env that activates forge osxSign/osxNotarize", () => {
    const env = steps[makeIdx].env ?? {};
    for (const k of ["APPLE_IDENTITY", "APPLE_API_KEY_ID", "APPLE_API_ISSUER", "APPLE_ID", "APPLE_ID_PASSWORD", "APPLE_TEAM_ID"]) {
      expect(env, k).toHaveProperty(k);
    }
  });

  it("orders forge package → electron-builder (no re-sign) → staple → verify", () => {
    const run = steps[makeIdx].run ?? "";
    const pos = (needle: string) => run.indexOf(needle);
    const order = [
      pos("electron-forge package"),
      pos("electron-builder --mac"),
      pos("stapler staple"),
      run.lastIndexOf("merge-latest-yml.py --refresh"),
      run.lastIndexOf("codesign --verify --deep --strict --verbose=2"),
    ];
    expect(order.every((p) => p > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(run).toContain("CSC_IDENTITY_AUTO_DISCOVERY=false");
    // PyYAML preflight must precede notarytool submit (fail in seconds, not after notarisation).
    expect(run.indexOf("import yaml")).toBeGreaterThan(-1);
    expect(run.indexOf("import yaml")).toBeLessThan(run.indexOf("xcrun notarytool submit"));
    // DMG is notarised from electron-builder's output dir, and the unsigned
    // path (no signing keychain) drops APPLE_IDENTITY.
    expect(run).toContain("find out/make");
    expect(run).toContain("unset APPLE_IDENTITY");
  });

  it("declares every signing secret as an optional workflow_call secret", () => {
    const secrets = build.on.workflow_call.secrets ?? {};
    for (const k of ["CSC_LINK", "CSC_KEY_PASSWORD", "APPLE_IDENTITY", "APPLE_API_KEY_P8", "APPLE_ID", "APPLE_APP_SPECIFIC_PASSWORD", "APPLE_TEAM_ID"]) {
      expect(secrets[k], k).toBeDefined();
      expect(secrets[k].required).toBe(false);
    }
  });
});

describe("publish.yml signing guard", () => {
  it("passes secrets to the electron job", () => {
    expect(publish.jobs.electron.secrets).toBe("inherit");
  });

  it("fails stable tags, only warns for prereleases, on missing secrets", () => {
    const guard = (publish.jobs.resolve.steps as Step[]).find((s) => s.name === "Check macOS signing secrets");
    expect(guard).toBeDefined();
    expect(guard?.run).toContain("::error::");
    expect(guard?.run).toContain("::warning::");
    expect(guard?.run).toContain("IS_PRERELEASE");
    expect(guard?.env).toHaveProperty("CSC_LINK");
  });
});
