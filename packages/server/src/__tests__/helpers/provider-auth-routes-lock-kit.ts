/**
 * Shared fixtures of `provider-auth-routes-lock-contention.test.ts` and its
 * `provider-auth-routes-lock-contention.budget.test.ts` sibling: a lock holder released `ms` after acquisition,
 * the nearest-rank p95, the mock pi gateway and a Fastify app over the REAL `registerProviderAuthRoutes` plus a
 * minimal always-fast `/api/health` stand-in (the instrument must not itself be the reason a probe is slow).
 *
 * See change: migrate-budget-assertions (B-srv-111..113; design D3).
 */
import { createRequire } from "node:module";
import Fastify from "fastify";
import { vi } from "vitest";
import { registerProviderAuthRoutes } from "../../routes/provider-auth-routes.js";
import { AUTH_PATH } from "./provider-auth-lock-kit.js";

const _require = createRequire(import.meta.url);
const lockfile = _require("proper-lockfile") as typeof import("proper-lockfile");

const HOLD_OPTIONS = { stale: 10_000, realpath: false } as const;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Ascending p95 (nearest-rank) of a latency sample. */
export function p95(samples: number[]): number {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)];
}

export async function holdLock(ms: number): Promise<() => Promise<void>> {
  const release = await lockfile.lock(AUTH_PATH, HOLD_OPTIONS);
  const acquired = Date.now();
  return () => sleep(Math.max(0, ms - (Date.now() - acquired))).then(() => release());
}

function createMockPiGateway() {
  return {
    broadcast: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    sendToSession: vi.fn(),
    connectionCount: () => 0,
    findSessionByCwd: () => undefined,
    getConnectedSessionIds: () => [],
    isSessionConnected: () => false,
  } as any;
}

export async function makeApp() {
  const app = Fastify();
  registerProviderAuthRoutes(app, {
    piGateway: createMockPiGateway(),
    browserGateway: { broadcastToAll: vi.fn() } as any,
  });
  // Minimal, always-fast probe.
  app.get("/api/health", async () => ({ ok: true }));
  await app.ready();
  return app;
}
