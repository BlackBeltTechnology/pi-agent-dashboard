/** `@electron` target of `resolveBrowserConnect`. See change: add-electron-local-agent-browser. */
import { describe, expect, it, vi } from "vitest";
import type { ConnectOutcome, ConnectPolicyConfig } from "../agent-browser-types.js";
import { resolveBrowserConnect } from "../connect-policy.js";

function setup(o: { host?: { hostId: string }; outcome?: ConnectOutcome; config?: ConnectPolicyConfig } = {}) {
  const connectElectron = vi.fn(async (_h: string) => o.outcome ?? { ok: true as const, cdpUrl: "ws://e/1", instanceId: "emb-1" });
  const connectDedicated = vi.fn(async () => ({ ok: true as const, cdpUrl: "ws://d/1", instanceId: "ded-1" }));
  const remember = vi.fn();
  const deps = {
    sessionId: "S",
    config: () => o.config ?? {},
    installedProfiles: () => [],
    dedicatedStatus: () => ({ available: true }),
    connectDedicated,
    connectProfile: vi.fn(),
    electronHost: () => o.host,
    connectElectron,
    disconnect: vi.fn(),
    liveView: { remember },
  };
  return { deps, connectElectron, connectDedicated, remember };
}

describe("@electron target", () => {
  it("connects the live host's embedded browser and arms live view", async () => {
    const t = setup({ host: { hostId: "host-1" } });
    const r = await resolveBrowserConnect({ target: "@electron" }, t.deps);
    expect(r).toMatchObject({ browser: "electron", instanceId: "emb-1", cdpUrl: "ws://e/1", liveView: true });
    expect(t.connectElectron).toHaveBeenCalledWith("host-1");
    expect(t.remember).toHaveBeenCalledWith("emb-1", "S");
  });

  it("no host -> unavailable no-electron-host with options (ask)", async () => {
    const t = setup();
    const r = await resolveBrowserConnect({ target: "@electron" }, t.deps);
    expect(r).toMatchObject({ unavailable: { target: "@electron", reason: "no-electron-host" } });
    expect((r as { options: Array<{ target: string; available: boolean }> }).options[0]).toMatchObject({ target: "@electron", available: false });
    expect(t.connectElectron).not.toHaveBeenCalled();
  });

  it("onUnavailable:next falls through to the dedicated browser", async () => {
    const t = setup({ config: { onUnavailable: "next" } });
    const r = await resolveBrowserConnect({ target: "@electron" }, t.deps);
    expect(r).toMatchObject({ browser: "dedicated" });
    expect((r as { attempts: Array<{ target: string; ok: boolean }> }).attempts.map((a) => a.target)).toEqual(["@electron", "@dedicated"]);
  });

  // Review r1 B2 — spec "Offered everywhere a browser is chosen": listed in `ask` options and
  // walked in the `onUnavailable: next` chain even when it is not the first choice.
  it("ask: @electron is listed in the options when the default (@dedicated) is unavailable", async () => {
    const t = setup({ host: { hostId: "host-1" } });
    t.deps.dedicatedStatus = () => ({ available: false, reason: "no-chrome" }) as never;
    t.connectDedicated.mockResolvedValue({ ok: false, status: 503, reason: "no-chrome" } as never);
    const r = await resolveBrowserConnect({}, t.deps);
    const options = (r as { options: Array<{ target: string; available: boolean }> }).options;
    expect(options.find((o) => o.target === "@electron")).toMatchObject({ available: true });
    expect(t.connectElectron).not.toHaveBeenCalled();
  });

  it("next: @electron is tried after @dedicated fails, before @headless", async () => {
    const t = setup({ host: { hostId: "host-1" }, config: { onUnavailable: "next" } });
    t.connectDedicated.mockResolvedValue({ ok: false, status: 503, reason: "no-chrome" } as never);
    const r = await resolveBrowserConnect({}, t.deps);
    expect(r).toMatchObject({ browser: "electron", instanceId: "emb-1" });
    expect((r as { attempts: Array<{ target: string }> }).attempts.map((a) => a.target)).toEqual(["@dedicated", "@electron"]);
  });

  it("operator denial surfaces its reason", async () => {
    const t = setup({ host: { hostId: "h" }, outcome: { ok: false, status: 403, reason: "operator-denied" } });
    const r = await resolveBrowserConnect({ target: "@electron" }, t.deps);
    expect(r).toMatchObject({ unavailable: { target: "@electron", reason: "operator-denied" } });
  });
});
