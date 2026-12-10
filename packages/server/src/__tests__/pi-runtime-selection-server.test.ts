/**
 * Every server-side pi use follows the registry's `pi-coding-agent` selection
 * (runtime handle, models validator, health/skew/sign-in version reads).
 *
 * See change: package-registered-provider-loading (design D3, test-plan E32).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  _resetDefaultRegistry,
  getDefaultRegistry,
} from "@blackbelt-technology/pi-dashboard-shared/tool-registry/index.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolveVersionFallback } from "../auth/provider-auth-registry.js";
import {
  _setPiModelConfigPathForTests,
  resolvePiModelConfigPath,
} from "../model-proxy/pi-models-validator.js";
import { _setRuntimeModuleLoaderForTests, getServerModelRuntime } from "../model-proxy/server-model-runtime.js";
import { readPiPackageVersion } from "../pi/pi-package-dir.js";
import { readCurrentPiVersion } from "../pi/pi-version-skew.js";

const VERSION = "9.9.9";
let root: string;
let piDir: string;
const savedEnv = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pi-rt-sel-")));
  piDir = path.join(root, "fixture-pi");
  fs.mkdirSync(path.join(piDir, "dist", "core"), { recursive: true });
  fs.writeFileSync(
    path.join(piDir, "package.json"),
    JSON.stringify({ name: "@earendil-works/pi-coding-agent", version: VERSION, type: "module" }),
  );
  fs.writeFileSync(
    path.join(piDir, "dist", "index.js"),
    `export const VERSION = "${VERSION}";
export const ModelRuntime = { create: async () => ({ getProviders: () => [] }) };
`,
  );
  fs.writeFileSync(path.join(piDir, "dist", "core", "model-config.js"), "export const ModelConfig = { load: async () => ({}) };\n");
  // Keep the override file out of the real home.
  process.env.HOME = root;
  process.env.USERPROFILE = root;
  _resetDefaultRegistry();
  getDefaultRegistry().setOverride("pi-coding-agent", path.join(piDir, "dist", "index.js"));
  _setPiModelConfigPathForTests(null);
  _setRuntimeModuleLoaderForTests(null);
});

afterAll(() => {
  _resetDefaultRegistry();
  _setRuntimeModuleLoaderForTests(null);
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(root, { recursive: true, force: true });
});

describe("pi-coding-agent registry override drives every server-side pi use (E32)", () => {
  it("runtime handle comes from the override install", async () => {
    const handle = await getServerModelRuntime();
    expect(handle.version).toBe(VERSION);
  });

  it("models validator loads model-config.js from the override dir", () => {
    expect(resolvePiModelConfigPath()).toBe(path.join(piDir, "dist", "core", "model-config.js"));
  });

  it("health, skew and sign-in registry versions read the override install", () => {
    expect(readPiPackageVersion()).toBe(VERSION);
    expect(readCurrentPiVersion()).toBe(VERSION);
    expect(resolveVersionFallback()).toBe(VERSION);
  });
});
