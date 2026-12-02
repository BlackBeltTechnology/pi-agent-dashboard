/**
 * Shared rig for the known-servers route tests: a Fastify app wired with fake `prove` / `lookup` / `fetchImpl`
 * seams, operator / trusted-peer injectors, and the per-test HOME + config setup. Used by
 * `known-servers-routes.test.ts` and its budget sibling (`ctx` state stays per-file; `kit.mkCtx` records it).
 * See change: add-server-identity-pinning; migrate-budget-assertions.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadConfig } from "@blackbelt-technology/pi-dashboard-shared/config.js";
import type { ProveResult } from "@blackbelt-technology/pi-dashboard-shared/server-pinning.js";
import Fastify, { type FastifyInstance } from "fastify";
import { vi } from "vitest";
import { createNetworkGuard } from "../../auth/localhost-guard.js";
import { writeConfigPartial } from "../../config-api.js";
import type { createKnownServerMoves } from "../../known-server-moves.js";
import { registerKnownServersRoutes } from "../../routes/known-servers-routes.js";
import { stampLegacyHook } from "../../test-support/local-credential-stamp.js";

export const TOKEN = "ks-local-token";

export interface Ctx {
  app: FastifyInstance;
  prove: ReturnType<typeof vi.fn>;
  fetchImpl: ReturnType<typeof vi.fn>;
  lookup: ReturnType<typeof vi.fn>;
  answers: Record<string, ProveResult | "hang">;
  moves: ReturnType<typeof createKnownServerMoves>;
  suggest: { current?: { host: string; port: number } };
}

export function createKnownServersKit() {
  let home: string;
  let origHome: string;
  let ctx: Ctx;
  const apps: FastifyInstance[] = [];

  const entries = () => loadConfig().knownServers;
  const seed = (list: unknown[]) => {
    writeConfigPartial({ knownServers: list as never });
  };

  async function mkCtx(
    opts: {
      moves?: Partial<ReturnType<typeof createKnownServerMoves>>;
      /** Use the real bounded `proveServerIdentity` over `fetchImpl` instead of the `prove` seam. */
      realProve?: boolean;
      fetchImpl?: typeof fetch;
      timeouts?: { challengeMs?: number; dnsMs?: number; httpMs?: number } | null;
      log?: (m: string) => void;
      /** This server's own fingerprint (harden-peer-address-identity). */
      own?: string;
    } = {},
  ): Promise<Ctx> {
    const app = Fastify();
    apps.push(app);
    stampLegacyHook(app, TOKEN);
    app.addHook("onRequest", async (req) => {
      if (req.headers["x-test-device"] === "1") (req as unknown as { authVia: string }).authVia = "device";
    });
    const answers: Record<string, ProveResult | "hang"> = {};
    const prove = vi.fn(async (baseUrl: string): Promise<ProveResult> => {
      // http routes key as `host:port`; https routes keep their scheme (`https://host:port`).
      const a = answers[baseUrl.replace(/^http:\/\//, "")];
      if (a === "hang") return new Promise(() => {});
      return a ?? { refused: "unreachable" };
    });
    const fetchImpl = vi.fn(
      (opts.fetchImpl as never) ?? (async () => new Response(JSON.stringify({ ok: true, pid: 1 }), { status: 200 })),
    );
    const lookup = vi.fn(async () => ({ address: "192.168.16.9", family: 4 }));
    const suggest: Ctx["suggest"] = {};
    const moves = {
      onPeer: async () => {},
      onPeerDown: () => {},
      suggestionFor: () => suggest.current,
      withdraw: vi.fn(),
      ...(opts.moves ?? {}),
    } as unknown as ReturnType<typeof createKnownServerMoves>;
    registerKnownServersRoutes(app, {
      networkGuard: createNetworkGuard(["192.168.16.0/24"]),
      getPeerServers: () => new Map(),
      localToken: TOKEN,
      hostAdmission: () => ({
        allowedHosts: [],
        publicBaseUrls: [],
        configuredOrigins: [],
        getLiveTunnelOrigins: () => [],
        bindHost: "localhost",
      }),
      ...(opts.realProve ? {} : { prove }),
      lookup,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      moves,
      ...(opts.own ? { ownFingerprint: () => opts.own } : {}),
      log: opts.log ?? (() => {}),
      ...(opts.timeouts === null ? {} : { timeouts: opts.timeouts ?? { challengeMs: 100, dnsMs: 100, httpMs: 80 } }),
    });
    await app.ready();
    ctx = { app, prove, fetchImpl, lookup, answers, moves, suggest };
    return ctx;
  }

  const operator = (method: "GET" | "POST" | "DELETE", url: string, payload?: unknown) =>
    ctx.app.inject({
      method,
      url,
      remoteAddress: "192.168.16.60",
      headers: { "x-pi-local-token": TOKEN, ...(payload ? { "content-type": "application/json" } : {}) },
      ...(payload ? { payload: payload as Record<string, unknown> } : {}),
    });
  const trustedPeer = (method: "GET" | "POST" | "DELETE", url: string, payload?: unknown, headers: Record<string, string> = {}) =>
    ctx.app.inject({
      method,
      url,
      remoteAddress: "192.168.16.50",
      headers: { ...(payload ? { "content-type": "application/json" } : {}), ...headers },
      ...(payload ? { payload: payload as Record<string, unknown> } : {}),
    });

  function setup() {
    home = fs.mkdtempSync(path.join(os.tmpdir(), "ks-routes-"));
    fs.mkdirSync(path.join(home, ".pi", "dashboard"), { recursive: true });
    fs.writeFileSync(path.join(home, ".pi", "dashboard", "config.json"), "{}");
    origHome = process.env.HOME!;
    process.env.HOME = home;
  }

  async function teardown() {
    for (const a of apps.splice(0)) await a.close();
    process.env.HOME = origHome;
    fs.rmSync(home, { recursive: true, force: true });
    vi.restoreAllMocks();
  }

  return {
    entries,
    seed,
    mkCtx,
    operator,
    trustedPeer,
    setup,
    teardown,
    apps,
    get home() {
      return home;
    },
  };
}
