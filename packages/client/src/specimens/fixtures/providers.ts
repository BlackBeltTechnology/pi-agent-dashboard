/**
 * Provider-list fixtures, typed from the shared REST types (`ProviderAuthStatus`) and the client's
 * `ProviderHealth`. Shapes mirror `GET /api/provider-auth/status` + `GET /api/providers`.
 * Names, endpoints and masked keys are invented. See change: add-welcome-tutorial (task 5.3).
 */
import type { ProviderAuthStatus } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import type { ProviderHealth } from "../../lib/api/providers-api.js";

/** One entry of `GET /api/providers` (redacted custom endpoint). */
interface CustomEndpointFixture {
  baseUrl: string;
  /** Redacted reference (`$VAR`); `apiKeyResolved` tells the UI whether the variable is set. */
  apiKey?: string;
  api?: string;
  apiKeyResolved?: boolean;
}

export interface ProviderListFixture {
  statuses: ProviderAuthStatus[];
  custom: Record<string, CustomEndpointFixture>;
  health: Record<string, ProviderHealth>;
}

/** Fixed instant: fixtures must not depend on the wall clock (a relative expiry would age into "expired"). */
const NOW = Date.UTC(2026, 0, 15, 9, 0, 0);

export const PROVIDER_FIXTURES = {
  /** Typical state after the first-run checklist: one subscription sign-in, one API key, one local endpoint. */
  connected: {
    statuses: [
      { id: "anthropic", name: "Anthropic (Claude Pro/Max)", flowType: "auth_code", authenticated: true, configured: true, subscription: true, expires: null },
      { id: "openai", name: "OpenAI", flowType: "api_key", authenticated: true, configured: true, maskedKey: "sk-…a91f", envVar: "OPENAI_API_KEY" },
      { id: "mistral", name: "Mistral", flowType: "api_key", authenticated: false, configured: false, envVar: "MISTRAL_API_KEY" },
    ],
    custom: { "ollama-local": { baseUrl: "http://localhost:11434/v1", apiKey: "$OLLAMA_API_KEY", api: "openai-completions", apiKeyResolved: true } },
    health: { "ollama-local": { ok: true, status: 200, modelCount: 3, testedAt: NOW } },
  },
  /** First run: nothing connected yet. */
  empty: {
    statuses: [
      { id: "anthropic", name: "Anthropic (Claude Pro/Max)", flowType: "auth_code", authenticated: false, configured: false, subscription: true },
      { id: "openai", name: "OpenAI", flowType: "api_key", authenticated: false, configured: false, envVar: "OPENAI_API_KEY" },
    ],
    custom: {},
    health: {},
  },
} satisfies Record<string, ProviderListFixture>;
