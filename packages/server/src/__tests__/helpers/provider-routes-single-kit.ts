/**
 * Fixture + app builder shared by `provider-routes-single-provider.test.ts` and its
 * `provider-routes-single-provider.budget.test.ts` sibling: `providers.json` under the per-file HOME
 * and a Fastify app with `registerProviderRoutes`.
 *
 * See change: migrate-budget-assertions (B-srv-116; design D3).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import Fastify from "fastify";
import { vi } from "vitest";
import { registerProviderRoutes } from "../../routes/provider-routes.js";

export const PROVIDERS_PATH = join(homedir(), ".pi", "agent", "providers.json");
export const PROVIDERS_DIR = join(homedir(), ".pi", "agent");

export function writeFixture(providers: Record<string, any>, extra: Record<string, unknown> = {}): string {
  const bytes = JSON.stringify({ providers, ...extra }, null, 2) + "\n";
  mkdirSync(PROVIDERS_DIR, { recursive: true });
  writeFileSync(PROVIDERS_PATH, bytes);
  return bytes;
}

export async function buildApp(port = 8000) {
  const app = Fastify({ logger: false });
  const networkGuard = async () => {};
  const piGateway = { broadcast: vi.fn(), sendToSession: vi.fn(), getConnectedSessionIds: () => [] } as any;
  mkdirSync(PROVIDERS_DIR, { recursive: true });
  registerProviderRoutes(app, { networkGuard, piGateway, port });
  await app.ready();
  return { app, piGateway };
}
