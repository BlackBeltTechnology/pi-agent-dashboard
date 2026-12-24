/**
 * pi validator: two layers, composer parity, fail-closed import.
 * test-plan #E03 (tasks 1.2 / 1.6), #X01 (task 1.7).
 *
 * See change: add-provider-advanced-settings.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { ProviderBlock } from "@blackbelt-technology/pi-dashboard-shared/provider-overrides.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  _setPiModelConfigPathForTests,
  checkComposerRules,
  resolvePiModelConfigPath,
  ValidatorMissingError,
  validateModelsJsonFile,
  validateProviderBlocks,
} from "../pi-models-validator.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pi-validator-test-"));
});
afterEach(() => {
  _setPiModelConfigPathForTests(null);
  rmSync(dir, { recursive: true, force: true });
});

function write(providers: Record<string, unknown>): string {
  const file = join(dir, "models.json");
  writeFileSync(file, JSON.stringify({ providers }));
  return file;
}

/** The verdict pi itself gives: schema (ModelConfig.load) then its real composer. */
async function piVerdict(id: string, block: ProviderBlock, builtIn: boolean): Promise<string | null> {
  const base = pathToFileURL(resolvePiModelConfigPath()).href;
  const { ModelConfig } = (await import(/* @vite-ignore */ base)) as any;
  const { composeModelProvider } = (await import(
    /* @vite-ignore */ base.replace("model-config.js", "provider-composer.js")
  )) as any;
  const config = await ModelConfig.load(write({ [id]: block }));
  if (config.error) return config.error;
  const model = { id: "base-1", name: "b", api: "openai-completions", provider: id, baseUrl: "https://builtin/v1",
    reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 1000, maxTokens: 100 };
  const baseProvider = builtIn
    ? { id, name: id, auth: { apiKey: { name: "k", resolve: async () => undefined, check: async () => undefined } }, getModels: () => [model] }
    : undefined;
  try {
    composeModelProvider(id, baseProvider, config);
    return null;
  } catch (err) {
    return (err as Error).message;
  }
}

const FIXTURES: Array<{ name: string; block: ProviderBlock; builtIn: boolean; layer: "schema" | "composer" | "ok" }> = [
  { name: "contextWindow 200k", block: { baseUrl: "https://p/v1", models: [{ id: "m", contextWindow: "200k" as never }] }, builtIn: true, layer: "schema" },
  { name: "only api", block: { api: "openai-completions" }, builtIn: true, layer: "composer" },
  { name: "empty models", block: { models: [] }, builtIn: true, layer: "composer" },
  { name: "added model without baseUrl (custom)", block: { api: "openai-completions", apiKey: "k", models: [{ id: "m" }] }, builtIn: false, layer: "composer" },
  { name: "valid", block: { baseUrl: "https://p/v1", headers: { "X-A": "a" } }, builtIn: true, layer: "ok" },
  // pi 1.11.0's image / decision override maps. See change: update-pi-core-1-11-adopt-apis.
  { name: "only imageModelOverrides", block: { imageModelOverrides: { m: { name: "M" } } } as ProviderBlock, builtIn: true, layer: "ok" },
  { name: "only classifierModelOverrides", block: { classifierModelOverrides: { m: { name: "M" } } } as ProviderBlock, builtIn: true, layer: "ok" },
  { name: "added model on built-in without baseUrl", block: { models: [{ id: "m" }] }, builtIn: true, layer: "ok" },
];

describe("pi validator — two layers", () => {
  it("rejects contextWindow 200k at layer 1 with pi's message naming contextWindow", async () => {
    const res = await validateModelsJsonFile(write({ openai: FIXTURES[0].block }));
    expect(res.ok).toBe(false);
    expect((res as { message: string }).message).toContain("contextWindow");
  });

  it("accepts a valid file", async () => {
    expect(await validateModelsJsonFile(write({ openai: FIXTURES[4].block }))).toEqual({ ok: true });
  });

  for (const f of FIXTURES) {
    it(`composer parity: ${f.name} — dashboard verdict equals pi's`, async () => {
      const pi = await piVerdict("p1", f.block, f.builtIn);
      const dash = f.layer === "schema" ? null : checkComposerRules("p1", f.block, f.builtIn);
      if (f.layer === "schema") {
        expect(pi).toContain("contextWindow"); // pi refuses at the schema layer
        return;
      }
      expect(dash).toBe(pi);
      expect(dash === null).toBe(f.layer === "ok");
    });
  }

  it("validateProviderBlocks skips only the failing block and names it", async () => {
    const { valid, errors } = await validateProviderBlocks(
      {
        openai: { baseUrl: "https://p/v1", models: [{ id: "m", contextWindow: "x" as never }] },
        "corp-llm": { baseUrl: "https://corp/v1", api: "openai-completions", models: [{ id: "c" }] },
        anthropic: { api: "anthropic-messages" },
      },
      (id) => id === "openai" || id === "anthropic",
    );
    expect(Object.keys(valid)).toEqual(["corp-llm"]);
    expect(errors.map((e) => e.provider).sort()).toEqual(["anthropic", "openai"]);
    expect(errors.find((e) => e.provider === "openai")?.message).toContain("contextWindow");
  });
});

describe("pi validator — fails closed (X01)", () => {
  it("pinned path ends in dist/core/model-config.js", () => {
    expect(resolvePiModelConfigPath().endsWith(join("dist", "core", "model-config.js"))).toBe(true);
  });

  it("missing model-config.js → ValidatorMissingError(validator_missing)", async () => {
    _setPiModelConfigPathForTests(join(dir, "dist", "core", "model-config.js"));
    const err = await validateModelsJsonFile(write({ openai: FIXTURES[4].block })).catch((e) => e);
    expect(err).toBeInstanceOf(ValidatorMissingError);
    expect(err.code).toBe("validator_missing");
  });
});
