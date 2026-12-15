/**
 * `GET /api/health` `clientLocality`: disclosure split, fail-safe, and no admission effect.
 * See change: add-client-environment-detection (test-plan #E6, #E7, #E8).
 */
import os from "node:os";
import type { AuthConfig } from "@blackbelt-technology/pi-dashboard-shared/config.js";
import { NETWORK_NOT_ALLOWED } from "@blackbelt-technology/pi-dashboard-shared/network-denial-signal.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signToken } from "../auth/auth.js";
import { isLocallyTrusted } from "../auth/localhost-guard.js";
import { createTestServer, type TestServerHandle } from "../test-support/test-server.js";
import { type TrustModeHome, useTrustModeHome } from "../test-support/trust-mode-home.js";
import { blockEvents } from "../tunnel/tunnel-block-events.js";

const SECRET = "test-secret-32-chars-long-abcdef";
const OWN = "192.168.1.5";
const NEIGHBOUR = "192.168.1.6";
const sessionCookie = () => `pi_dash_token=${signToken({ sub: "a@x", name: "A", username: "a", provider: "github" }, SECRET)}`;
const oauth = {
  authConfig: { secret: SECRET, providers: { github: { clientId: "cid", clientSecret: "cs" } }, allowedUsers: ["*@x"] } as AuthConfig,
};

const interfaces = () =>
  ({
    lo0: [{ address: "127.0.0.1", netmask: "255.0.0.0", family: "IPv4", mac: "00:00:00:00:00:00", internal: true, cidr: "127.0.0.1/8" }],
    en0: [{ address: OWN, netmask: "255.255.255.0", family: "IPv4", mac: "aa:bb:cc:dd:ee:ff", internal: false, cidr: `${OWN}/24` }],
  }) as ReturnType<typeof os.networkInterfaces>;

let th: TrustModeHome;
let handle: TestServerHandle | undefined;

beforeEach(() => {
  // mDNS also reads os.networkInterfaces (spied below): keep it off so only the health route reads them.
  vi.stubEnv("PI_DASHBOARD_NO_MDNS", "1");
  th = useTrustModeHome();
  blockEvents.clear();
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await handle?.stop();
  handle = undefined;
  th.restore();
});

async function boot(extra: Partial<Parameters<typeof createTestServer>[0]> = {}): Promise<TestServerHandle> {
  th.setTrustConfig({ trustMode: "pair" });
  handle = await createTestServer(extra);
  return handle;
}

async function health(remoteAddress: string, headers: Record<string, string> = {}) {
  const res = await handle!.server.inject({ method: "GET", url: "/api/health", remoteAddress, headers });
  return { status: res.statusCode, body: res.json() as Record<string, unknown> };
}

const IP_RE = /\d+\.\d+\.\d+\.\d+|::/;

describe("health clientLocality disclosure (test-plan #E6)", () => {
  it("splits basis by caller and never carries an address", async () => {
    vi.spyOn(os, "networkInterfaces").mockImplementation(interfaces);
    await boot(oauth);
    const cases: Array<[string, Record<string, string>, Record<string, unknown>]> = [
      [NEIGHBOUR, { cookie: sessionCookie() }, { sameHost: false, basis: "other-peer" }],
      ["127.0.0.1", { host: "localhost:8000" }, { sameHost: true, basis: "loopback-peer" }],
      [NEIGHBOUR, {}, { sameHost: false }],
      ["127.0.0.1", { host: "localhost:8000", via: "1.1 zrok" }, { sameHost: false }],
      [OWN, { host: `${OWN}:8000` }, { sameHost: true }],
    ];
    for (const [peer, headers, expected] of cases) {
      const h = await health(peer, headers);
      expect(h.status).toBe(200);
      expect(h.body.clientLocality).toEqual(expected);
      expect(JSON.stringify(h.body.clientLocality)).not.toMatch(IP_RE);
    }
  }, 60_000);
});

describe("health clientLocality fail-safe (test-plan #E7)", () => {
  it("a throwing interface read answers sameHost:false, field present", async () => {
    const spy = vi.spyOn(os, "networkInterfaces").mockImplementation(interfaces);
    await boot();
    spy.mockImplementation(() => {
      throw new Error("interfaces unavailable");
    });
    const h = await health(NEIGHBOUR);
    spy.mockImplementation(interfaces);
    expect(h.status).toBe(200);
    expect(h.body.clientLocality).toEqual({ sameHost: false });
  }, 60_000);
});

describe("clientLocality is not admission (test-plan #E8)", () => {
  it("an own-interface peer reported sameHost is still refused by a guarded route", async () => {
    vi.spyOn(os, "networkInterfaces").mockImplementation(interfaces);
    await boot();
    const h = await health(OWN, { host: `${OWN}:8000` });
    expect(h.body.clientLocality).toEqual({ sameHost: true });
    const g = await handle!.server.inject({ method: "GET", url: "/api/paired-devices", remoteAddress: OWN, headers: { host: `${OWN}:8000` } });
    expect(g.statusCode).toBe(403);
    expect(g.json().error).toBe(NETWORK_NOT_ALLOWED);
    expect(isLocallyTrusted({ ip: OWN, headers: { host: `${OWN}:8000` } })).toBe(false);
  }, 60_000);
});
