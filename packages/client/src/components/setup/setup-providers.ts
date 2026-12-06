/**
 * The six popular provider cards of Connect a model, plus the probe each key provider is tested with
 * before anything is saved. "Other provider" opens the Providers Add provider dialog instead.
 * See change: redesign-settings-ux-and-onboarding (tasks 17.2).
 */
export type SetupProviderId = "anthropic" | "claude-oauth" | "openai" | "google" | "openrouter" | "ollama";

export interface SetupProviderCard {
  id: SetupProviderId;
  name: string;
  sub: string;
  kind: "key" | "oauth" | "local";
  /** Provider id in the model catalogue (`ModelInfo.provider`). */
  catalogueId: string;
  /** Short name for messages ("Couldn't reach Anthropic."). */
  short: string;
  /** Field label (key providers) or address label (local). */
  label: string;
  placeholder?: string;
  /** The probe `POST /api/providers/test` runs: base URL + wire API. */
  probe?: { baseUrl: string; api: string };
  /** Provider id `PUT /api/provider-auth/api-key` stores the key under. */
  saveId?: string;
  /** Recommended default model id (`provider/id` without the provider). */
  recommended?: string;
}

export const SETUP_PROVIDERS: readonly SetupProviderCard[] = [
  { id: "anthropic", name: "Anthropic API key", sub: "Claude models, pay as you go", kind: "key", catalogueId: "anthropic", short: "Anthropic", label: "Anthropic API key", placeholder: "sk-ant-…", probe: { baseUrl: "https://api.anthropic.com", api: "anthropic-messages" }, saveId: "anthropic-api", recommended: "claude-sonnet-5-5" },
  { id: "claude-oauth", name: "Claude Pro/Max sign-in", sub: "Use your Claude subscription", kind: "oauth", catalogueId: "anthropic", short: "Claude", label: "Claude", recommended: "claude-sonnet-5-5" },
  { id: "openai", name: "OpenAI", sub: "GPT models with an API key", kind: "key", catalogueId: "openai", short: "OpenAI", label: "OpenAI API key", placeholder: "sk-…", probe: { baseUrl: "https://api.openai.com/v1", api: "openai-completions" }, saveId: "openai" },
  { id: "google", name: "Google Gemini", sub: "Gemini models with an API key", kind: "key", catalogueId: "google", short: "Gemini", label: "Gemini API key", placeholder: "AI…", probe: { baseUrl: "https://generativelanguage.googleapis.com/v1beta", api: "google-generative-ai" }, saveId: "google" },
  { id: "openrouter", name: "OpenRouter", sub: "One key, many providers", kind: "key", catalogueId: "openrouter", short: "OpenRouter", label: "OpenRouter API key", placeholder: "sk-or-…", probe: { baseUrl: "https://openrouter.ai/api/v1", api: "openai-completions" }, saveId: "openrouter" },
  { id: "ollama", name: "Ollama (local)", sub: "Runs on this computer, no key needed", kind: "local", catalogueId: "ollama", short: "Ollama", label: "Ollama address", probe: { baseUrl: "http://localhost:11434/v1", api: "openai-completions" }, recommended: "qwen3-coder" },
];

export const OLLAMA_ADDRESS = "http://localhost:11434";

export function setupProviderCard(id: string): SetupProviderCard | undefined {
  return SETUP_PROVIDERS.find((p) => p.id === id);
}
