/**
 * The trust-list writer / reader (`auth/plugin-trust-store.ts`) and its isolation from the generic
 * config write — test-plan #E79 (writer parts) and #E80.
 *
 * See change: decouple-plugins-from-core (task 6.5, design D12).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadConfig } from "@blackbelt-technology/pi-dashboard-shared/config.js";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRepinEligibility, createRepinHook, updateCoversPlugin } from "../auth/plugin-repin.js";
import { isServerTrusted } from "../auth/plugin-server-trust.js";
import {
  grantClientTrust,
  grantServerTrust,
  readTrustedPlugins,
  revokeTrust,
  updateTrustedPlugins,
} from "../auth/plugin-trust-store.js";
import { writeConfigPartial } from "../config-api.js";
import { createPackageCompletionHandler } from "../plugin-discovery-wiring.js";
import { registerPackageRoutes } from "../routes/package-routes.js";

let testDir: string;
let configFile: string;
let origHome: string;
const SHA = "a".repeat(64);
const SHA2 = "b".repeat(64);
const raw = () => JSON.parse(fs.readFileSync(configFile, "utf-8"));

beforeEach(() => {
  testDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-plugin-trust-"));
  fs.mkdirSync(path.join(testDir, ".pi", "dashboard"), { recursive: true });
  configFile = path.join(testDir, ".pi", "dashboard", "config.json");
  origHome = process.env.HOME!;
  process.env.HOME = testDir;
});

afterEach(() => {
  process.env.HOME = origHome;
  fs.rmSync(testDir, { recursive: true, force: true });
});

describe("E79 trust write preserves every other auth key", () => {
  it("keeps capabilityRoutePlugins, providers, bypassHosts and unknown keys byte-identical", () => {
    const auth = {
      secret: "s3cret",
      providers: { github: { clientId: "id", clientSecret: "cs" } },
      bypassHosts: ["10.0.0.0/8"],
      capabilityRoutePlugins: ["wall"],
      futureKey: { nested: [1, 2, 3] },
    };
    fs.writeFileSync(configFile, JSON.stringify({ port: 8123, auth, other: { keep: true } }));
    const { before, after } = grantClientTrust("ext", SHA);
    expect(before).toEqual([]);
    expect(after).toEqual([{ id: "ext", clientSha256: SHA }]);
    const stored = raw();
    expect(stored.port).toBe(8123);
    expect(stored.other).toEqual({ keep: true });
    const { trustedPlugins, ...otherAuth } = stored.auth;
    expect(JSON.stringify(otherAuth)).toBe(JSON.stringify(auth));
    expect(trustedPlugins).toEqual([{ id: "ext", clientSha256: SHA }]);
    expect(loadConfig().auth?.capabilityRoutePlugins).toEqual(["wall"]);
  });

  it("re-pinning replaces the pin and keeps a server grant; server grant keeps the pin", () => {
    grantServerTrust("ext");
    grantClientTrust("ext", SHA);
    grantClientTrust("ext", SHA2);
    expect(readTrustedPlugins()).toEqual([{ id: "ext", clientSha256: SHA2, server: true }]);
  });

  it("revoke removes the entry; the last revoke drops an auth block it created", () => {
    grantClientTrust("ext", SHA);
    grantClientTrust("other", SHA2);
    revokeTrust("ext");
    expect(readTrustedPlugins()).toEqual([{ id: "other", clientSha256: SHA2 }]);
    revokeTrust("other");
    expect(raw().auth).toBeUndefined();
  });

  it("revoke keeps the other auth keys when the list empties", () => {
    fs.writeFileSync(configFile, JSON.stringify({ auth: { capabilityRoutePlugins: ["wall"], trustedPlugins: [{ id: "ext", clientSha256: SHA }] } }));
    revokeTrust("ext");
    expect(raw().auth).toEqual({ capabilityRoutePlugins: ["wall"] });
  });

  it("a corrupt config file is replaced by a fresh object holding only the trust list", () => {
    fs.writeFileSync(configFile, "{not json");
    updateTrustedPlugins((c) => [...c, { id: "ext", server: true }]);
    expect(raw()).toEqual({ auth: { trustedPlugins: [{ id: "ext", server: true }] } });
  });

  it("a server:true entry makes isServerTrusted true for that id only", () => {
    grantServerTrust("ext");
    expect(isServerTrusted({ manifest: { id: "ext" } })).toBe(true);
    expect(isServerTrusted({ manifest: { id: "nope" } })).toBe(false);
  });
});

describe("E80 only the trust writer changes trustedPlugins", () => {
  it("writeConfigPartial ignores auth.trustedPlugins in the body and keeps the stored list", () => {
    fs.writeFileSync(configFile, JSON.stringify({ auth: { capabilityRoutePlugins: ["wall"], trustedPlugins: [{ id: "kept", clientSha256: SHA }] } }));
    const res = writeConfigPartial({ auth: { trustedPlugins: [{ id: "ext", clientSha256: SHA2 }], allowedUsers: ["alice"] } });
    expect(res.success).toBe(true);
    const stored = raw();
    expect(stored.auth.trustedPlugins).toEqual([{ id: "kept", clientSha256: SHA }]);
    expect(stored.auth.allowedUsers).toEqual(["alice"]);
    expect(stored.auth.capabilityRoutePlugins).toEqual(["wall"]);
  });

  it("with no stored list, a body list does not create one; capabilityRoutePlugins handling is unchanged", () => {
    fs.writeFileSync(configFile, JSON.stringify({ port: 8000 }));
    writeConfigPartial({ auth: { trustedPlugins: [{ id: "ext", clientSha256: SHA }], capabilityRoutePlugins: ["wall"] } });
    expect(raw().auth.trustedPlugins).toBeUndefined();
    expect(raw().auth.capabilityRoutePlugins).toEqual(["wall"]);
    expect(readTrustedPlugins()).toEqual([]);
  });
});

/**
 * E17 — dashboard-initiated update re-pins (design D11). Harness: the real `POST /api/packages/update` route,
 * the real completion handler + re-pin hook + trust writer over a temp HOME; only the package wrapper and the
 * discovery refresh (which owns the ONE `plugins_changed`) are fakes.
 * See change: externalize-flows-and-subagents (tasks 6.5, 6.7).
 */
describe("E17 dashboard-initiated update re-pins a pinned plugin", () => {
  const OLD = "1".repeat(64);
  const NEW = "2".repeat(64);
  const SOURCE = "npm:@acme/ext-pkg";
  const authBlock = { secret: "s3cret", bypassHosts: ["10.0.0.0/8"], capabilityRoutePlugins: ["wall"], futureKey: { nested: [1, 2] } };
  let bundleHash: string;
  let plugins: { id: string; source: string; packageName: string; hostApiRefused: boolean }[];
  let broadcasts: number;
  let logs: string[];

  beforeEach(() => {
    bundleHash = OLD;
    plugins = [{ id: "ext", source: "pi-package", packageName: "@acme/ext-pkg", hostApiRefused: false }];
    broadcasts = 0;
    logs = [];
  });

  /** Seed config, wire route + completion handler, run `caller` against the update route, then complete the op. */
  async function updateFrom(remoteAddress: string | undefined, trusted: unknown[] = [{ id: "ext", clientSha256: OLD, server: true }]) {
    fs.writeFileSync(configFile, JSON.stringify({ port: 8123, auth: { ...authBlock, trustedPlugins: trusted } }, null, 2));
    const eligibility = createRepinEligibility();
    const hook = createRepinHook(eligibility, {
      listPlugins: () => plugins,
      currentHash: () => bundleHash,
      clearHashCache: () => {},
      log: { info: (m) => logs.push(m) },
    });
    const complete = createPackageCompletionHandler<{ operationId: string; action: string; source: string; scope: string; success: boolean }>({
      broadcastComplete: () => {},
      invalidateRecommendedCache: () => {},
      discovery: () => ({ onPackageOperationComplete: async () => void broadcasts++ }),
      refreshProbes: () => {},
      repin: hook,
    });
    const app = Fastify();
    registerPackageRoutes(app, {
      packageManagerWrapper: { run: async () => ({ operationId: "op-1", position: 0 }) } as never,
      repinEligibility: eligibility,
    });
    if (remoteAddress) {
      // The dashboard update runs; the bundle on disk is now the new version.
      bundleHash = NEW;
      const res = await app.inject({ method: "POST", url: "/api/packages/update", payload: { source: SOURCE, scope: "global" }, remoteAddress });
      expect(res.statusCode).toBe(202);
      complete({ operationId: "op-1", action: "update", source: SOURCE, scope: "global", success: true });
    } else {
      // Terminal `pi update`: the dashboard never sees an operation; only the bundle changes.
      bundleHash = NEW;
    }
    await vi.waitFor(() => expect(remoteAddress ? broadcasts : 1).toBe(1));
    await app.close();
  }

  it("local caller + packages.write: pin = new hash, server:true kept, one plugins_changed, 12-hex log, other auth keys byte-identical", async () => {
    await updateFrom("127.0.0.1");
    expect(readTrustedPlugins()).toEqual([{ id: "ext", clientSha256: NEW, server: true }]);
    expect(broadcasts).toBe(1);
    expect(logs).toEqual([`[plugin-trust] id=ext action=repin-update sha=${NEW.slice(0, 12)}`]);
    expect(logs.join("\n")).not.toContain(NEW);
    const { trustedPlugins, ...otherAuth } = raw().auth;
    expect(JSON.stringify(otherAuth)).toBe(JSON.stringify(authBlock));
    expect(trustedPlugins).toHaveLength(1);
    expect(raw().port).toBe(8123);
  });

  it("terminal update (never seen by the dashboard): pin unchanged, bundle hash differs → pin-mismatch", async () => {
    await updateFrom(undefined);
    expect(readTrustedPlugins()).toEqual([{ id: "ext", clientSha256: OLD, server: true }]);
    expect(bundleHash).not.toBe(readTrustedPlugins()[0].clientSha256);
    expect(logs).toEqual([]);
  });

  it("remote caller: update runs but nothing is marked; pin unchanged → pin-mismatch", async () => {
    await updateFrom("203.0.113.9");
    expect(readTrustedPlugins()).toEqual([{ id: "ext", clientSha256: OLD, server: true }]);
    expect(bundleHash).toBe(NEW);
    expect(logs).toEqual([]);
    expect(broadcasts).toBe(1); // discovery still refreshes once
  });

  it("local caller, never-pinned plugin (server-only entry or no entry): no pin written, no entry added", async () => {
    await updateFrom("127.0.0.1", [{ id: "ext", server: true }]);
    expect(readTrustedPlugins()).toEqual([{ id: "ext", server: true }]);
    await updateFrom("127.0.0.1", []);
    expect(readTrustedPlugins()).toEqual([]);
    expect(logs).toEqual([]);
  });

  it("hardening: another pinned plugin of a different package, a refused host API, a non-pi-package source and a failed op are not re-pinned", async () => {
    plugins = [
      { id: "ext", source: "pi-package", packageName: "@acme/ext-pkg", hostApiRefused: true },
      { id: "other", source: "pi-package", packageName: "@acme/other", hostApiRefused: false },
      { id: "ws", source: "workspace", packageName: "@acme/ext-pkg", hostApiRefused: false },
    ];
    await updateFrom("127.0.0.1", [
      { id: "ext", clientSha256: OLD },
      { id: "other", clientSha256: OLD },
      { id: "ws", clientSha256: OLD },
    ]);
    expect(readTrustedPlugins().map((e) => e.clientSha256)).toEqual([OLD, OLD, OLD]);
  });

  it("a failed operation consumes the mark and re-pins nothing", () => {
    const eligibility = createRepinEligibility();
    const hook = createRepinHook(eligibility, { listPlugins: () => plugins, currentHash: () => NEW, clearHashCache: () => {}, log: { info: () => {} } });
    eligibility.mark("op-x");
    expect(hook({ operationId: "op-x", action: "update", source: SOURCE, success: false })).toBeUndefined();
    expect(eligibility.consume("op-x")).toBe(false);
  });

  it("source matching: npm names with/without version or prefix, update-all; git/path sources never match", () => {
    const p = { source: "pi-package", packageName: "@acme/ext-pkg" };
    expect(updateCoversPlugin("npm:@acme/ext-pkg", p)).toBe(true);
    expect(updateCoversPlugin("npm:@acme/ext-pkg@1.2.3", p)).toBe(true);
    expect(updateCoversPlugin("@acme/ext-pkg", p)).toBe(true);
    expect(updateCoversPlugin("", p)).toBe(true);
    expect(updateCoversPlugin("npm:@acme/other", p)).toBe(false);
    expect(updateCoversPlugin("git:github.com/acme/ext-pkg", p)).toBe(false);
    expect(updateCoversPlugin("/abs/path", p)).toBe(false);
    expect(updateCoversPlugin("npm:@acme/ext-pkg", { ...p, source: "workspace" })).toBe(false);
  });
});
