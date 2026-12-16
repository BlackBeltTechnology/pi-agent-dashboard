/**
 * `clientLocality` predicate + its interface provider. See change: add-client-environment-detection
 * (test-plan #E3, #E4, #E5, #P1; design D4).
 */
import { describe, expect, it } from "vitest";
import { clientLocality, createLocalityInterfaceProvider, type LanInterface } from "../auth/localhost-guard.js";

const own = (...addresses: string[]) => (): LanInterface[] => addresses.map((address) => ({ address, netmask: "255.255.255.0" }));

describe("clientLocality decision table (test-plan #E3)", () => {
  const rows: Array<[string, string, Record<string, string>, LanInterface[] | null, { sameHost: boolean; basis: string }]> = [
    ["x-forwarded-for on loopback", "127.0.0.1", { host: "localhost:8000", "x-forwarded-for": "203.0.113.9" }, null, { sameHost: false, basis: "forwarded" }],
    ["only via on loopback", "127.0.0.1", { host: "localhost:8000", via: "1.1 zrok" }, null, { sameHost: false, basis: "forwarded" }],
    ["loopback + Host localhost", "127.0.0.1", { host: "localhost:8000" }, null, { sameHost: true, basis: "loopback-peer" }],
    ["loopback + foreign Host", "127.0.0.1", { host: "pi.example:8000" }, null, { sameHost: false, basis: "other-peer" }],
    ["::1 + [::1]", "::1", { host: "[::1]:8000" }, null, { sameHost: true, basis: "loopback-peer" }],
    ["IPv4-mapped loopback", "::ffff:127.0.0.1", { host: "localhost" }, null, { sameHost: true, basis: "loopback-peer" }],
    ["127.0.0.2 + Host 127.0.0.2", "127.0.0.2", { host: "127.0.0.2:8000" }, null, { sameHost: true, basis: "loopback-peer" }],
    ["own LAN address", "192.168.1.5", { host: "192.168.1.5:8000" }, own("192.168.1.5")(), { sameHost: true, basis: "own-interface" }],
    ["own IPv6, other spelling + zone", "fe80::1%en0", { host: "[fe80::1]:8000" }, own("fe80:0:0:0:0:0:0:1")(), { sameHost: true, basis: "own-interface" }],
    ["LAN neighbour", "192.168.1.6", { host: "192.168.1.5:8000" }, own("192.168.1.5")(), { sameHost: false, basis: "other-peer" }],
    ["container gateway", "172.17.0.1", { host: "localhost:8000" }, own("172.17.0.2")(), { sameHost: false, basis: "other-peer" }],
  ];
  for (const [name, ip, headers, ifaces, expected] of rows) {
    it(name, () => {
      expect(clientLocality({ ip, headers }, () => ifaces ?? [])).toEqual(expected);
    });
  }
});

describe("clientLocality unparsable peer (test-plan #E4)", () => {
  for (const ip of ["", "not-an-ip"]) {
    it(`peer ${JSON.stringify(ip)} is other-peer even against an unparsable interface entry`, () => {
      const verdict = clientLocality({ ip, headers: { host: "localhost" } }, own("garbage"));
      expect(verdict).toEqual({ sameHost: false, basis: "other-peer" });
    });
  }
  it("an undefined peer does not throw", () => {
    expect(clientLocality({ ip: undefined, headers: undefined }, own("192.168.1.5"))).toEqual({ sameHost: false, basis: "other-peer" });
  });
});

describe("createLocalityInterfaceProvider (test-plan #E5, #P1)", () => {
  const raw = () =>
    ({
      lo0: [{ address: "127.0.0.1", netmask: "255.0.0.0", family: "IPv4", internal: true }],
      en0: [{ address: "192.168.1.5", netmask: "255.255.255.0", family: "IPv4", internal: false }],
    }) as never;

  it("lists every non-internal address whatever the server bind host (TLS on a LAN address)", () => {
    // Server config `host: 127.0.0.1` must not filter the locality provider (the knock provider would list nothing).
    const get = createLocalityInterfaceProvider({ read: raw });
    expect(get().map((i) => i.address)).toEqual(["192.168.1.5"]);
    expect(clientLocality({ ip: "192.168.1.5", headers: { host: "192.168.1.5:8443" } }, get)).toEqual({ sameHost: true, basis: "own-interface" });
  });

  it("reads the interfaces once per 30 s window across 1000 evaluations", () => {
    let reads = 0;
    let t = 0;
    const get = createLocalityInterfaceProvider({
      read: () => {
        reads++;
        return raw();
      },
      now: () => t,
    });
    for (let i = 0; i < 1000; i++) {
      clientLocality({ ip: "192.168.1.6", headers: {} }, get);
      t += 10;
    }
    expect(reads).toBe(1);
  });
});
