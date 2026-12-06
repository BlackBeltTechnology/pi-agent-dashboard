/**
 * Trust presets: pure mapping. Names carry the tasks.md scenario id.
 * See change: redesign-settings-ux-and-onboarding (task 13.2).
 */
import { describe, expect, it } from "vitest";
import { applyPreset, type PresetId, presetChanges, presetFromConfig, presetToPartial, signInConfigured } from "../trust-presets.js";
import type { Config } from "../settings-config.js";

const IDS: PresetId[] = ["local", "phone", "anywhere"];
const ALLOWED_KEYS = ["bindHost", "network", "tunnel", "hostGate"];

describe("19.101 AE101 presets never weaken a protection", () => {
  for (const id of IDS) for (const env of [false, true]) {
    it(`${id} (host gate env ${env}) writes only the allowed keys`, () => {
      const p = presetToPartial(id, { hostGateEnv: env }) as Record<string, any>;
      expect(Object.keys(p).every((k) => ALLOWED_KEYS.includes(k))).toBe(true);
      expect("allowedHosts" in p).toBe(false);
      expect("requireLocalProof" in p).toBe(false);
      expect(p.network).toEqual({ trustMode: "pair" });
      expect(p.tunnel.enabled).toBe(id === "anywhere");
      if (env) expect("hostGate" in p).toBe(false);
      else expect(p.hostGate).toEqual({ mode: "enforce" });
    });
  }

  it("applyPreset leaves stored allowedHosts and requireLocalProof untouched", () => {
    const c = { bindHost: "127.0.0.1", tunnel: { enabled: false }, allowedHosts: ["pi.example.test"], requireLocalProof: false, hostGate: { mode: "report" } } as unknown as Config & Record<string, unknown>;
    applyPreset(c, "phone");
    expect(c.allowedHosts).toEqual(["pi.example.test"]);
    expect(c.requireLocalProof).toBe(false);
    expect(c.bindHost).toBe("0.0.0.0");
    expect(c.hostGate).toEqual({ mode: "enforce" });
  });
});

describe("trust preset helpers", () => {
  it("reads the preset from bindHost and tunnel", () => {
    expect(presetFromConfig({ bindHost: "127.0.0.1", tunnel: { enabled: false } })).toBe("local");
    expect(presetFromConfig({ bindHost: "0.0.0.0", tunnel: { enabled: false } })).toBe("phone");
    expect(presetFromConfig({ bindHost: "127.0.0.1", tunnel: { enabled: true } })).toBe("anywhere");
  });
  it("previews the local -> phone change in plain words", () => {
    expect(presetChanges("local", "phone")).toEqual([["Listens on", "this computer only", "all network cards"], ["Devices", "none needed", "pair each one"]]);
    expect(presetChanges("local", "local")).toEqual([]);
  });
  it("sign-in needs a provider", () => {
    expect(signInConfigured({ auth: { secret: "", providers: {} } } as Config)).toBe(false);
    expect(signInConfigured({ auth: { secret: "", providers: { github: { clientId: "x", clientSecret: "y" } } } } as unknown as Config)).toBe(true);
  });
});
