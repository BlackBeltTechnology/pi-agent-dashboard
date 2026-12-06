/**
 * Trust presets for Security & access › Overview: the ONE copy source (`TRUST_PRESETS`), the pure
 * preset <-> config mapping and the preview rows. A preset writes only `bindHost`,
 * `network.trustMode: "pair"`, `tunnel.enabled`, `hostGate.mode` (never "report") and leaves the
 * existing sign-in keys alone; it never touches `allowedHosts` or `requireLocalProof`.
 * See change: redesign-settings-ux-and-onboarding (task 13.2, design A6).
 */
import type { Config } from "./settings-config.js";

export type PresetId = "local" | "phone" | "anywhere";

export const TRUST_PRESETS: readonly { id: PresetId; title: string; summary: string; changes: readonly string[] }[] = [
  { id: "local", title: "Only this computer", summary: "Nobody else can open the dashboard.", changes: ["Listens on this computer only", "No sign-in needed"] },
  { id: "phone", title: "This computer and my phone", summary: "Devices on your Wi-Fi, each paired once with a code.", changes: ["Listens on all network cards", "Each device pairs once with a code", "Other networks stay blocked"] },
  { id: "anywhere", title: "From anywhere", summary: "A private link through a tunnel. Sign-in required.", changes: ["Starts a tunnel (zrok)", "Sign-in is required", "The tunnel address is allowed, nothing else"] },
];

/** The preset a config currently reads as: tunnel on = anywhere; loopback bind = local; else phone. */
export function presetFromConfig(config: Pick<Config, "bindHost" | "tunnel">): PresetId {
  if (config.tunnel?.enabled) return "anywhere";
  const host = config.bindHost ?? "127.0.0.1";
  return host === "127.0.0.1" || host === "localhost" || host === "::1" ? "local" : "phone";
}

/** True when at least one sign-in provider is set up (the "From anywhere" precondition). */
export function signInConfigured(config: Pick<Config, "auth">): boolean {
  return Object.keys(config.auth?.providers ?? {}).length > 0;
}

export interface PresetPartial {
  bindHost?: string;
  network: { trustMode: "pair" };
  tunnel: { enabled: boolean };
  hostGate?: { mode: "enforce" };
}

/**
 * The partial config a preset writes. `hostGateEnv` set → the environment owns the host check, so no
 * `hostGate.mode` is written. "Anywhere" keeps the listen address as is (the tunnel reaches it locally).
 */
export function presetToPartial(id: PresetId, opts: { hostGateEnv?: boolean } = {}): PresetPartial {
  const partial: PresetPartial = { network: { trustMode: "pair" }, tunnel: { enabled: id === "anywhere" } };
  if (id === "local") partial.bindHost = "127.0.0.1";
  if (id === "phone") partial.bindHost = "0.0.0.0";
  if (!opts.hostGateEnv) partial.hostGate = { mode: "enforce" };
  return partial;
}

/** Apply a preset to a draft config in place (the Save bar then diffs it like any other edit). */
export function applyPreset(c: Config, id: PresetId, opts: { hostGateEnv?: boolean } = {}): void {
  const p = presetToPartial(id, opts);
  if (p.bindHost) c.bindHost = p.bindHost;
  c.network = { ...c.network, trustMode: p.network.trustMode };
  c.tunnel = { ...c.tunnel, enabled: p.tunnel.enabled };
  if (p.hostGate) c.hostGate = p.hostGate;
}

/** Preview rows `[label, from, to]` between two presets, in plain words. */
export function presetChanges(from: PresetId, to: PresetId): [string, string, string][] {
  if (from === to) return [];
  const rows: [string, string, string][] = [];
  const listens = { local: "this computer only", phone: "all network cards", anywhere: "" } as const;
  if (to !== "anywhere" && from !== "anywhere") rows.push(["Listens on", listens[from], listens[to]]);
  if (to === "anywhere") rows.push(["Tunnel", "off", "on (zrok)"], ["Sign-in", "not needed", "required first"]);
  else if (from === "anywhere") rows.push(["Tunnel", "on (zrok)", "off"]);
  if (from === "local" && to === "phone") rows.push(["Devices", "none needed", "pair each one"]);
  if (from === "phone" && to === "local") rows.push(["Devices", "pair each one", "none needed"]);
  return rows;
}
