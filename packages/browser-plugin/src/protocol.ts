/**
 * Browser plugin wire protocol — the `browser_relay_*` viewer frames and the
 * `browser_host_*` operator-host carrier frames that ride the dashboard SPA's
 * own `/ws`. Owned by this plugin; core `shared` carries none of these
 * literals (change: decouple-browser-plugin-protocol). Frame `type` strings
 * are unchanged on the wire.
 *
 * Server-side classification (scope + tier) is declared by the plugin at load
 * through `ctx.registerWsMessageScope` (see `BROWSER_PLUGIN_WS_SCOPES`).
 */
import type { PluginWsMessageScopeEntry } from "@blackbelt-technology/pi-dashboard-shared/plugin-ws-message-scope.js";

// ── Browser relay (change: add-browser-relay) ──────────────────────────
//
// Live-view messages for the browser plugin's screencast tap. The relay
// endpoint sockets themselves are NOT in this protocol — they are plugin-owned
// WS routes (`/ws/browser-ext/<guid>`, `/ws/browser-cdp/<guid>`) and never
// traverse this gateway. Only the viewer plane (tiles + audit) rides `/ws`,
// so it is reachable through the tunnel exactly like the rest of the UI.
//
// FRAME/STATUS ARE SECRET-FREE BY CONSTRUCTION (spec shared-protocol F2):
// neither carries the relay guid or a profile token — `instanceId` is the
// public, non-secret address. Do NOT add a `guid`/`token` field here.

/**
 * Browser → server: start streaming frames for one tab of one live instance.
 * `tabId` is the Chrome tab id from `browser_relay_status`. The relay may
 * refuse (tab state `client-screencast-active`) when the CDP client already
 * runs its own screencast on that tab.
 */
export interface BrowserRelaySubscribeMessage {
  type: "browser_relay_subscribe";
  instanceId: string;
  tabId: number;
  /**
   * True when the subscriber is the operator window that carries this
   * instance's host and renders frames from its own local tee. Honoured only
   * from the instance's carrier socket; any other socket is handled as a
   * normal subscribe. See change: add-operator-browser-relay (D10).
   */
  local?: boolean;
}

/** Browser → server: stop streaming; the last unsubscribe stops the screencast. */
export interface BrowserRelayUnsubscribeMessage {
  type: "browser_relay_unsubscribe";
  instanceId: string;
  tabId: number;
}

/**
 * Browser → server: one viewer input event. `x`/`y` are NORMALIZED to `[0,1]`
 * of the rendered frame (never CSS pixels, never device pixels) so tile
 * scaling cannot mis-target; the relay multiplies by the last frame's
 * `metadata.deviceWidth/deviceHeight` before dispatching. Only the kinds below
 * are accepted — an unknown kind, or out-of-range coordinates, is dropped and
 * audited, and the viewer never reaches `Runtime.*`.
 */
interface BrowserRelayInputBase {
  type: "browser_relay_input";
  instanceId: string;
  tabId: number;
}

/** mouse — `x`/`y` normalized `[0,1]` of the frame. */
export interface BrowserRelayMouseInput extends BrowserRelayInputBase {
  kind: "mouse";
  x: number;
  y: number;
  action?: "click" | "move" | "down" | "up";
  button?: "left" | "middle" | "right";
  clickCount?: number;
}

/** key — a DOM key event, mirrored to `Input.dispatchKeyEvent`. */
export interface BrowserRelayKeyInput extends BrowserRelayInputBase {
  kind: "key";
  keyType?: "keyDown" | "keyUp" | "char";
  key?: string;
  code?: string;
  text?: string;
}

/** scroll — `x`/`y` normalized; raw wheel deltas (not positions, not normalized). */
export interface BrowserRelayScrollInput extends BrowserRelayInputBase {
  kind: "scroll";
  x: number;
  y: number;
  deltaX?: number;
  deltaY?: number;
}

export interface BrowserRelayBringToFrontInput extends BrowserRelayInputBase {
  kind: "bringToFront";
}

/**
 * resize — remote viewport size in CSS pixels; the relay clamps it to
 * 320–3840 × 240–2160 and refuses it while the CDP client holds its own
 * device-metrics override. See change: add-browser-editor-pane-tab (D8).
 */
export interface BrowserRelayResizeInput extends BrowserRelayInputBase {
  kind: "resize";
  width: number;
  height: number;
}

/**
 * Browser → server: one viewer input event, a union discriminated on `kind`.
 * Positions are NORMALIZED to `[0,1]` of the rendered frame (never CSS or
 * device pixels) so tile scaling cannot mis-target; the relay multiplies by the
 * last frame's `metadata.deviceWidth/deviceHeight`. Only the kinds below are
 * accepted — an unknown kind, out-of-range coordinates or a non-numeric resize
 * is dropped and audited, and the viewer never reaches `Runtime.*`.
 */
export type BrowserRelayInputMessage =
  | BrowserRelayMouseInput
  | BrowserRelayKeyInput
  | BrowserRelayScrollInput
  | BrowserRelayBringToFrontInput
  | BrowserRelayResizeInput;

/** One frame's device-pixel geometry + capture time. */
export interface BrowserRelayFrameMetadata {
  deviceWidth: number;
  deviceHeight: number;
  timestamp: number;
}

/**
 * Server → browser: ONE screencast frame, sent ONLY to sockets that subscribed
 * to this `{instanceId, tabId}` — never broadcast. `jpegBase64` is the raw
 * base64 payload (no data-URL prefix).
 */
export interface BrowserRelayFrameMessage {
  type: "browser_relay_frame";
  instanceId: string;
  tabId: number;
  jpegBase64: string;
  metadata: BrowserRelayFrameMetadata;
}

/**
 * Tab state as the tile renders it. `no-frames` means "no repaint for 2 s" —
 * which a hidden tab AND a visible idle tab both produce, hence the neutral
 * tile wording; `detached` + `reason: "devtools"` means the user opened
 * DevTools and input must stop; `detached` + `reason: "no-session"` means the
 * agent has no debugger session on the tab yet (extension pages never get one)
 * — see change: fix-browser-live-view-subscribe-and-reopen;
 * `client-screencast-active` is the refusal
 * state when the agent already screenshots that tab.
 */
export type BrowserRelayTabState =
  | "live"
  | "no-frames"
  | "detached"
  | "client-screencast-active";

export interface BrowserRelayTabStatus {
  tabId: number;
  title: string;
  url: string;
  state: BrowserRelayTabState;
  /** Set when `state === "detached"`. */
  reason?: "devtools" | "no-session";
  /**
   * True while the CDP client (the agent) holds a device-metrics override on
   * this tab — viewer `resize` is refused and the pane falls back to Fit.
   * See change: add-browser-editor-pane-tab (D8).
   */
  agentEmulation?: boolean;
}

export interface BrowserRelayInstanceStatus {
  instanceId: string;
  profileDirectory: string;
  /** `"dashboard"` or the operator `hostId` the instance runs on. See change: add-operator-browser-relay. */
  host: string;
  /** `no-cdp-client` = extension handshake done, agent has not attached yet. */
  state: "connected" | "no-cdp-client";
  tabs: BrowserRelayTabStatus[];
}

/**
 * Server → browser: the full live-instance snapshot, broadcast on every
 * instance/tab change and on every audit append (coalesced to ≤1 per 500 ms).
 * `auditSeq` is monotonic, so the audit viewer refetches when it changes and
 * does not when a status with the same seq arrives.
 */
export interface BrowserRelayStatusMessage {
  type: "browser_relay_status";
  instances: BrowserRelayInstanceStatus[];
  auditSeq: number;
}

// ── Browser relay operator hosts (change: add-operator-browser-relay) ──
//
// An operator machine's Electron main registers as a *host* through the
// dashboard SPA's own `/ws` (the "carrier"). The stock Playwright extension
// dials a loopback shim in Electron main; frames travel over the carrier as
// `browser_host_ext_*` (browser→server) and `browser_host_relay_*`
// (server→browser). NO message below carries the relay guid, a pairing token
// or a private key — `linkId` is the only on-wire address (design D3).
// Each type name is used in exactly ONE direction (design D5).

/** Browser → server: announce an identity (step 1 of registration). */
export interface BrowserHostHelloMessage {
  type: "browser_host_hello";
  hostId: string;
  /** Ed25519 public key, base64 of the SPKI DER. */
  publicKey: string;
}

/** One Chrome profile row an operator host offers. */
export interface BrowserHostProfileRow {
  profileDirectory: string;
  label: string;
  email?: string;
  installed: boolean;
}

/** Browser → server: signed registration (step 3). */
export interface BrowserHostRegisterMessage {
  type: "browser_host_register";
  hostId: string;
  /** Ed25519 signature (base64) over `buildHostSignedMessage(nonce, serverId)`. */
  signature: string;
  label: string;
  platform: string;
  canOpenChrome: boolean;
  profiles: BrowserHostProfileRow[];
}

/** Browser → server: outcome of a `browser_host_connect`. */
export interface BrowserHostConnectResultMessage {
  type: "browser_host_connect_result";
  requestId: string;
  ok: boolean;
  /** `denied` | `no-chrome` | other launch failure token. */
  reason?: string;
}

/** Browser → server: the extension attached to the shim for `linkId`. */
export interface BrowserHostExtOpenMessage {
  type: "browser_host_ext_open";
  linkId: string;
}

/** Browser → server: one extension frame. */
export interface BrowserHostExtDataMessage {
  type: "browser_host_ext_data";
  linkId: string;
  data: string;
}

/** Browser → server: the extension socket closed. */
export interface BrowserHostExtCloseMessage {
  type: "browser_host_ext_close";
  linkId: string;
  code: number;
}

/** Server → browser: challenge (step 2). `serverId` = the server's `/api/health` `instanceId`. */
export interface BrowserHostChallengeMessage {
  type: "browser_host_challenge";
  nonce: string;
  serverId: string;
}

/** Server → browser: registration accepted. */
export interface BrowserHostRegisteredMessage {
  type: "browser_host_registered";
  hostId: string;
}

/** Server → browser (unicast to the bound carrier): ask the operator to open the connect page. */
export interface BrowserHostConnectMessage {
  type: "browser_host_connect";
  requestId: string;
  linkId: string;
  instanceId: string;
  profileDirectory: string;
  /** Display only. */
  serverLabel: string;
}

/** Server → browser: the server abandoned `requestId`. */
export interface BrowserHostConnectCancelMessage {
  type: "browser_host_connect_cancel";
  requestId: string;
}

/** Server → browser: one relay frame towards the extension. */
export interface BrowserHostRelayDataMessage {
  type: "browser_host_relay_data";
  linkId: string;
  data: string;
}

/** Server → browser: close the link's extension socket. */
export interface BrowserHostRelayCloseMessage {
  type: "browser_host_relay_close";
  linkId: string;
  code: number;
  reason?: string;
}

/** Server → browser: start/stop teeing a tab's screencast frames locally. */
export interface BrowserHostTeeMessage {
  type: "browser_host_tee";
  linkId: string;
  instanceId: string;
  tabId: number;
  on: boolean;
}

export type BrowserHostClientMessage =
  | BrowserHostHelloMessage
  | BrowserHostRegisterMessage
  | BrowserHostConnectResultMessage
  | BrowserHostExtOpenMessage
  | BrowserHostExtDataMessage
  | BrowserHostExtCloseMessage;

export type BrowserHostServerMessage =
  | BrowserHostChallengeMessage
  | BrowserHostRegisteredMessage
  | BrowserHostConnectMessage
  | BrowserHostConnectCancelMessage
  | BrowserHostRelayDataMessage
  | BrowserHostRelayCloseMessage
  | BrowserHostTeeMessage;

/** Runtime name lists (kept in lockstep with the unions by a type-level test). */
export const BROWSER_HOST_CLIENT_TYPES = [
  "browser_host_hello",
  "browser_host_register",
  "browser_host_connect_result",
  "browser_host_ext_open",
  "browser_host_ext_data",
  "browser_host_ext_close",
] as const satisfies readonly BrowserHostClientMessage["type"][];

export const BROWSER_HOST_SERVER_TYPES = [
  "browser_host_challenge",
  "browser_host_registered",
  "browser_host_connect",
  "browser_host_connect_cancel",
  "browser_host_relay_data",
  "browser_host_relay_close",
  "browser_host_tee",
] as const satisfies readonly BrowserHostServerMessage["type"][];

/**
 * Identity-plane classification of this plugin's browser→server frames,
 * declared at load via `ctx.registerWsMessageScope`. Identical to the former
 * static core tables: operator-host carrier frames and viewer input are
 * `operate`; viewer subscribe/unsubscribe are `observe` and read-only on the
 * host-policy road. All are `non-session` (no `sessionId` owner gate).
 */
export const BROWSER_PLUGIN_WS_SCOPES: readonly PluginWsMessageScopeEntry[] = [
  ...BROWSER_HOST_CLIENT_TYPES.map(
    (type): PluginWsMessageScopeEntry => ({ type, scope: "non-session", tier: "operate" }),
  ),
  { type: "browser_relay_input", scope: "non-session", tier: "operate" },
  { type: "browser_relay_subscribe", scope: "non-session", tier: "observe", access: "read" },
  { type: "browser_relay_unsubscribe", scope: "non-session", tier: "observe", access: "read" },
];
