// Forked from pi-blackhole v0.5.20 tests/fixtures/reflection-model.ts (MIT, © 2026 k0valik).
// @ts-nocheck -- ported upstream test; pi 1.8 / vitest 4 typings are stricter than upstream's pinned pi 1.6.1 (see FORK.md "Test port")
import type { Model } from "@earendil-works/pi-ai";

export const reflectionTestModel: Model<"openai-completions"> = {
  id: "reflection-test",
  name: "Reflection test",
  api: "openai-completions",
  provider: "test",
  baseUrl: "https://example.invalid",
  reasoning: false,
  input: ["text"],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 128000,
  maxTokens: 32000,
};
