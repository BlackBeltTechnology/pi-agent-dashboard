/**
 * The REAL mint route over a real pool + store for tier-3 principal tests: the principal kind comes from the `x-who` header (the
 * hook sets what the admission plugins would), the peer from `remoteAddress`. `live` / `trust` stand in for the registry view and
 * the live trusted-list predicate.
 * See change: enable-remote-preview-origins-by-default (D9; test-plan #RE3, #RE4, #RE7).
 */
import { parsePreviewOrigins, resolvePreviewOrigins } from "@blackbelt-technology/pi-dashboard-shared/preview-origins.js";
import Fastify from "fastify";
import { type CapabilityPrincipal, LiveCapabilityStore } from "../live-server/live-capability.js";
import type { LiveServerManager } from "../live-server/live-server-manager.js";
import { createPreviewPool, type PreviewPool } from "../live-server/preview-pool.js";
import { registerLiveServerRoutes } from "../routes/live-server-routes.js";
import { freeRange } from "./preview-pool-harness.js";

type Who = "session" | "session-nokey" | "device" | "device-observe" | "network" | "local";
export interface PrincipalMintOpts {
  bind?: string;
  interfaces?: string[];
  poolSize?: number;
  ipDnsSuffix?: string;
  /** Registry view: is this device / network principal live? */
  live?: (p: CapabilityPrincipal) => boolean;
  /** The live trusted-list predicate (`[]` under `pair` ⇒ always false). */
  trust?: (peer: string) => boolean;
  now?: () => number;
  sweepIntervalMs?: number;
}
export interface MintCase {
  who: Who;
  host?: string;
  from?: string;
  target?: string;
  headers?: Record<string, string>;
  /** Session cookie value of a `session` principal (default one shared value). */
  session?: string;
  /** Device id of a `device` principal (default `dev-1`). */
  deviceId?: string;
}

/** Tag a request with the credential facts of its `x-who` principal (session cookie / device bearer / local proof / none). */
function tagPrincipal(r: { headers: Record<string, unknown> }): void {
  const x = r as unknown as Record<string, unknown>;
  const who = String(r.headers["x-who"] ?? "session") as Who;
  if (who === "session" || who === "session-nokey") {
    x.authVia = "session";
    x.principalTier = "control";
    if (who === "session") x.cookies = { pi_dash_token: String(r.headers["x-session"] ?? "session-cookie") };
  } else if (who === "device" || who === "device-observe") {
    x.authVia = "device";
    x.principalTier = who === "device" ? "control" : "observe";
    x.principalDeviceId = String(r.headers["x-device"] ?? "dev-1");
  } else if (who === "local") {
    x.isAuthenticated = true; // `canDiscloseAccessPosture` ⇒ a "local" principal
  } // "network": no credential from a non-local peer
}

export async function createPrincipalMintRoute(o: PrincipalMintOpts = {}) {
  const range = await freeRange(o.poolSize ?? 3);
  const logs: string[] = [];
  const manager = {
    get: (id: string) => (id.startsWith("vite-") ? { id, label: id, host: "127.0.0.1", port: Number(id.slice(5)) } : undefined),
    getStatic: (id: string) => (id === "st-1" ? { id } : undefined),
    has: (id: string) => id.startsWith("vite-") || id === "st-1",
    use: () => {},
    list: () => [],
  } as unknown as LiveServerManager;
  let pool!: PreviewPool;
  const live = o.live ?? (() => true);
  const store = new LiveCapabilityStore({
    isTargetLive: () => true,
    isPrincipalLive: live,
    onDelete: (e, r) => pool.onDelete(e, r),
    ...(o.now ? { now: o.now } : {}),
    ...(o.sweepIntervalMs ? { sweepIntervalMs: o.sweepIntervalMs } : {}),
  });
  const trust = (peer: string): boolean => (o.trust ?? (() => true))(peer);
  pool = createPreviewPool({
    range: () => range,
    bindHost: () => o.bind ?? "0.0.0.0",
    findByPoolPort: (p) => store.findByPoolPort(p),
    revokeByPoolPort: (p, r) => store.revokeByPoolPort(p, r),
    manager,
    interfaceAddresses: () => o.interfaces ?? ["192.168.1.5"],
    principalLive: live,
    networkTrust: trust,
    log: (l) => logs.push(l),
    ...(o.now ? { now: o.now } : {}),
  });
  const resolved = resolvePreviewOrigins(
    parsePreviewOrigins({ enabled: true, portPool: `${range.from}-${range.to}`, ...(o.ipDnsSuffix ? { ipDnsSuffix: o.ipDnsSuffix } : {}) }).value,
    { port: 8000, piPort: 9999, allowedHosts: [], publicBaseUrls: [], corsOrigins: [] },
  );
  const app = Fastify({ logger: false });
  app.decorateRequest("isAuthenticated", false);
  app.addHook("onRequest", async (r) => tagPrincipal(r));
  registerLiveServerRoutes(app, manager, {
    networkGuard: async () => undefined,
    capabilities: store,
    pool,
    principalLive: live,
    networkTrust: trust,
    previewOrigins: () => resolved,
    log: (l) => logs.push(l),
  });
  await app.ready();
  const mint = (c: MintCase) => {
    const host = c.host ?? "192.168.1.5:8000";
    return app.inject({
      method: "POST",
      url: `/api/live-server/${c.target ?? "vite-5173"}/capability`,
      remoteAddress: c.from ?? "192.168.1.20",
      headers: {
        host,
        origin: `http://${host}`,
        "x-who": c.who,
        ...(c.session ? { "x-session": c.session } : {}),
        ...(c.deviceId ? { "x-device": c.deviceId } : {}),
        ...(c.headers ?? {}),
      },
      payload: { accept: ["origin", "preview"] },
    });
  };
  return {
    mint,
    pool,
    store,
    range,
    logs,
    mintLines: () => logs.filter((l) => l.startsWith("[live-preview] mint ")),
    async close() {
      store.close();
      await pool.close();
      await app.close();
    },
  };
}
