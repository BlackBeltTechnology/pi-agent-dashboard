/**
 * `providersFile.update(ownedKeys, mutator)` host seam (change:
 * extract-roles-from-core, P2 task 2.7; test-plan B31 = task 2.23). Trusted
 * plugins only; refuses changes outside `ownedKeys`, any `providers` key, a
 * corrupt file; writes 0600 on the shared serialized chain.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gateProvidersFile } from "../server/first-party.js";
import { createProvidersFileService, withProvidersFileWrite } from "../server/providers-file.js";
import { createServerPluginContext, type ServerContextDeps } from "../server/server-context.js";

let dir: string;
let file: string;
const warnings: string[] = [];
const service = () => createProvidersFileService({ path: () => file, warn: (m) => warnings.push(m) });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "providers-file-"));
  file = join(dir, ".pi", "agent", "providers.json");
  mkdirSync(join(dir, ".pi", "agent"), { recursive: true });
  warnings.length = 0;
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

const FP = { providers: { anthropic: { apiKey: "k1", baseUrl: "https://x" } }, roles: {}, autonomousMode: true, foo: 1 };
const write = (v: unknown) => writeFileSync(file, typeof v === "string" ? v : JSON.stringify(v, null, 2), { mode: 0o644 });
const bytes = () => readFileSync(file);

describe("B31: key restriction + trust gate", () => {
  it("(a) refuses a mutator that changes a non-owned key; bytes unchanged", async () => {
    write(FP);
    const before = bytes();
    const res = await service().update(["roles"], (d) => {
      d.roles = { fast: "a/b" };
      d.autonomousMode = false;
      return d;
    });
    expect(res).toMatchObject({ ok: false, code: "outside-owned-keys" });
    expect(bytes().equals(before)).toBe(true);
  });

  it("(b) refuses a mutator that adds a new non-owned key; bytes unchanged", async () => {
    write(FP);
    const before = bytes();
    const res = await service().update(["roles"], (d) => {
      d.bar = 2;
    });
    expect(res).toMatchObject({ ok: false, code: "outside-owned-keys" });
    expect(bytes().equals(before)).toBe(true);
  });

  it("(c) refuses ownedKeys containing `providers` before reading", async () => {
    write(FP);
    const mutator = vi.fn();
    const res = await service().update(["providers"], mutator);
    expect(res).toMatchObject({ ok: false, code: "forbidden-key" });
    expect(mutator).not.toHaveBeenCalled();
  });

  it("(d) untrusted plugin ctx has no providersFile; first-party has it", () => {
    const svc = service();
    const deps = (pkg: string) => ({ providersFile: gateProvidersFile(pkg, svc) }) as unknown as ServerContextDeps;
    const untrusted = createServerPluginContext(
      { ...minimalDeps(), ...deps("some-community-plugin") },
      "rogue",
    );
    const trusted = createServerPluginContext(
      { ...minimalDeps(), ...deps("@blackbelt-technology/pi-dashboard-roles-plugin") },
      "roles",
    );
    expect(untrusted.providersFile).toBeUndefined();
    expect(trusted.providersFile).toBe(svc);
  });
});

describe("providersFile.update writes", () => {
  it("applies an owned-key change, preserves unrelated keys, and writes mode 0600", async () => {
    write(FP);
    const res = await service().update(["roles", "rolePresets", "activePreset"], (d) => {
      d.roles = { fast: "anthropic/claude-haiku-4-5" };
      d.activePreset = "Proxy";
      return d;
    });
    expect(res).toEqual({ ok: true, changed: true });
    const after = JSON.parse(readFileSync(file, "utf8"));
    expect(after).toEqual({ ...FP, roles: { fast: "anthropic/claude-haiku-4-5" }, activePreset: "Proxy" });
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("refuses a corrupt file (quarantined), never rebuilding it", async () => {
    write('{"providers": {"anthropic": {"apiKey": "k1"');
    const before = bytes();
    const mutator = vi.fn((d: Record<string, unknown>) => ({ ...d, roles: {} }));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await service().update(["roles"], mutator);
    expect(res).toMatchObject({ ok: false, code: "corrupt" });
    expect(mutator).not.toHaveBeenCalled();
    expect(bytes().equals(before)).toBe(true);
    expect(readdirSync(join(dir, ".pi", "agent")).some((f) => f.includes(".corrupt-"))).toBe(true);
    // Refusal log names the path, never file content.
    expect(warnings.join("\n")).not.toContain("k1");
  });

  it("a no-op mutator writes nothing", async () => {
    write(FP);
    const before = bytes();
    const res = await service().update(["roles"], () => undefined);
    expect(res).toEqual({ ok: true, changed: false });
    expect(bytes().equals(before)).toBe(true);
  });

  it("creates the file when absent", async () => {
    rmSync(file, { force: true });
    const res = await service().update(["roles"], (d) => ({ ...d, roles: { fast: "a/b" } }));
    expect(res).toEqual({ ok: true, changed: true });
    expect(existsSync(file)).toBe(true);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ roles: { fast: "a/b" } });
  });

  it("serializes with other chain writers (an async mutator holds the chain)", async () => {
    write(FP);
    let release!: () => void;
    const held = new Promise<void>((r) => {
      release = r;
    });
    const order: string[] = [];
    const update = service().update(["roles"], async (d) => {
      await held;
      order.push("role-write");
      return { ...d, roles: { fast: "a/b" } };
    });
    const other = withProvidersFileWrite(() => {
      order.push("other");
      const cur = JSON.parse(readFileSync(file, "utf8"));
      writeFileSync(file, JSON.stringify({ ...cur, providers: { anthropic: { apiKey: "k2" } } }));
    });
    await Promise.resolve();
    expect(order).toEqual([]);
    release();
    await Promise.all([update, other]);
    expect(order).toEqual(["role-write", "other"]);
    const after = JSON.parse(readFileSync(file, "utf8"));
    expect(after.roles).toEqual({ fast: "a/b" });
    expect(after.providers.anthropic.apiKey).toBe("k2");
  });
});

function minimalDeps(): ServerContextDeps {
  return {
    fastify: {} as ServerContextDeps["fastify"],
    sessionManager: { listActive: () => [], listAll: () => [], getSession: () => undefined },
    eventStore: { getEvents: () => [], getLatestEvent: () => undefined },
    broadcastToSubscribers: () => {},
    registerPiHandler: () => {},
    registerBrowserHandler: () => {},
    onEvent: () => () => {},
    onSessionEnded: () => () => {},
    onSessionResolved: () => () => {},
    sendToSession: () => true,
    emitEventToSession: () => true,
    sendExtensionMessage: () => false,
    consumeAll: () => [],
    spawnSession: async () => ({ success: true }),
    abortSession: () => true,
    abortSpawnedRun: async () => false,
    registerCwdPolicy: () => {},
    unregisterCwdPolicy: () => {},
    provide: () => {},
    consume: () => undefined,
    getPluginConfig: () => ({}),
    updatePluginConfig: async () => {},
    mintSpawnToken: () => "tok-test",
    renameSession: () => false,
    assignSessionRef: () => false,
    networkGuard: async () => {},
    onShutdown: () => () => {},
  };
}
