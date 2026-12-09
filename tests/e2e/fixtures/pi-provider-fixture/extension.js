// E2E fixture extension: registers `fixture-llm` with three models. The baseUrl is a dead port
// (discard) — nothing is ever called. See change: package-registered-provider-loading (test-plan #I1).
export default function (pi) {
  const model = (id, name) => ({
    id,
    name,
    reasoning: false,
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 32000,
    maxTokens: 4096,
  });
  pi.registerProvider("fixture-llm", {
    baseUrl: "http://127.0.0.1:9/v1",
    apiKey: "$FIXTURE_LLM_KEY",
    api: "openai-completions",
    models: [model("fixture-small", "Fixture Small"), model("fixture-medium", "Fixture Medium"), model("fixture-large", "Fixture Large")],
  });
}
