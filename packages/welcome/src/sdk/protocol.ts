/**
 * Frame side of the home bridge (protocol v1). Types, verb allowlists and the frame→parent
 * validators live in `@blackbelt-technology/pi-dashboard-shared/home-bridge.js` and are imported,
 * never copied. Shared has no parent→frame PARSER (the dashboard only builds those), so the
 * frame-side check of an incoming message lives here, together with the frame envelope builder.
 *
 * See change: add-welcome-tutorial (home-frame-bridge spec, design D4).
 */
import {
  HOME_BRIDGE_PI,
  HOME_BRIDGE_VERSION,
  HOME_STATUS_FIELDS,
  type HomeAssetResultPayload,
  type HomeFrameMessage,
  type HomeParentMessage,
  type HomeStatusSnapshot,
} from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isArrayBuffer = (v: unknown): v is ArrayBuffer => Object.prototype.toString.call(v) === "[object ArrayBuffer]";
const VAR_NAME = /^--[A-Za-z0-9_-]{1,64}$/;

/**
 * Plugin-owned verbs the tutorial sends. Core's home bridge no longer knows them: the owning
 * plugin's home-verb handler validates and serves them (the roles plugin owns `applyRolePreset`).
 * See change: extract-roles-from-core (D10, P7).
 */
export type PluginFrameMessage = { type: "applyRolePreset"; id?: string; payload: { roles: Record<string, string> } };

/** Everything the frame sends: core verbs + plugin-owned verbs. */
export type WelcomeFrameMessage = HomeFrameMessage | PluginFrameMessage;

/** Frame → parent envelope `{ pi: "home", v: 1, type, id?, payload? }`. */
export function frameEnvelope(msg: WelcomeFrameMessage): { pi: "home"; v: 1; type: string; id?: string; payload?: unknown } {
  return {
    pi: HOME_BRIDGE_PI,
    v: HOME_BRIDGE_VERSION,
    type: msg.type,
    ...(msg.id ? { id: msg.id } : {}),
    ...("payload" in msg ? { payload: msg.payload } : {}),
  };
}

function isStatusSnapshot(p: Record<string, unknown>): p is Record<string, unknown> & HomeStatusSnapshot {
  if (!HOME_STATUS_FIELDS.every((k) => k in p)) return false;
  const counts = ["providersConnected", "pinnedCount", "sessionCount", "pairedDevices"] as const;
  const flags = ["authConfigured", "trustedHasLoopback"] as const;
  return (
    counts.every((k) => typeof p[k] === "number") &&
    flags.every((k) => typeof p[k] === "boolean") &&
    isRecord(p.plugins) &&
    isRecord(p.tunnel) &&
    isRecord(p.features) &&
    typeof p.features.remoteAccessSafe === "boolean" &&
    Array.isArray(p.models) &&
    isRecord(p.roles)
  );
}

function parseAssetResult(id: string, p: Record<string, unknown>): HomeParentMessage | null {
  if (typeof p.path !== "string") return null;
  if (p.ok === true) {
    if (typeof p.contentType !== "string" || !isArrayBuffer(p.buffer)) return null;
    const payload: HomeAssetResultPayload = { ok: true, path: p.path, contentType: p.contentType, buffer: p.buffer };
    return { type: "assetResult", id, payload };
  }
  if (p.ok === false && (p.error === "not-found" || p.error === "too-large" || p.error === "failed")) {
    return { type: "assetResult", id, payload: { ok: false, path: p.path, error: p.error } };
  }
  return null;
}

function parseTheme(p: Record<string, unknown>): HomeParentMessage | null {
  if ((p.mode !== "light" && p.mode !== "dark") || typeof p.name !== "string" || !isRecord(p.vars)) return null;
  const vars: Record<string, string> = {};
  for (const [k, v] of Object.entries(p.vars)) {
    if (VAR_NAME.test(k) && typeof v === "string" && v.length <= 512) vars[k] = v;
  }
  return { type: "theme", payload: { mode: p.mode, name: p.name, vars } };
}

function parseLang(p: Record<string, unknown>): HomeParentMessage | null {
  if (typeof p.lang !== "string" || p.lang.length === 0 || p.lang.length > 35) return null;
  return { type: "lang", payload: { lang: p.lang } };
}

/**
 * Validate a `message` event payload from the parent. Returns `null` for anything that is not a
 * well-formed v1 parent message (callers also check `event.source === window.parent`).
 * Theme `vars` are reduced to `--custom-property` names with string values.
 */
export function parseHomeParentMessage(data: unknown): HomeParentMessage | null {
  if (!isRecord(data) || data.pi !== HOME_BRIDGE_PI || data.v !== HOME_BRIDGE_VERSION) return null;
  const p = data.payload;
  if (!isRecord(p)) return null;
  switch (data.type) {
    case "theme":
      return parseTheme(p);
    case "lang":
      return parseLang(p);
    case "status":
      return isStatusSnapshot(p) ? { type: "status", payload: p } : null;
    case "assetResult":
      return typeof data.id === "string" && data.id.length > 0 ? parseAssetResult(data.id, p) : null;
    default:
      return null;
  }
}
