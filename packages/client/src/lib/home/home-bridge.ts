/**
 * Home-frame bridge dispatcher (protocol v1). Pure: the iframe, `window` and the app
 * are reached only through injected `getFrameWindow` / `post` / `handlers`, so the
 * gating rules are unit-testable without a DOM.
 *
 * A message is acted on only when ALL hold: `event.source` is the frame's `contentWindow`;
 * the envelope is `{pi:"home", v:1, type, …}`; the payload passes the verb's schema; the
 * verb is allowed for the frame's trust tier; verb-specific confinement passes (route
 * allowlist, asset path, spawn cwd). Everything else is dropped SILENTLY (the frame is
 * never told why) and logged once per (directory, reason).
 *
 * See change: add-welcome-tutorial (home-frame-bridge spec, design D3/D4).
 */
import {
  HOME_ASSET_MAX_BYTES,
  type HomeAssetResultPayload,
  type HomeDialogId,
  type HomeFrameMessage,
  type HomeParentMessage,
  type HomeRejectReason,
  type HomeTier,
  homeVerbAccess,
  isAllowedHomeNavigation,
  parseHomeFrameMessage,
} from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";

export type HomeAssetFetchResult =
  | { ok: true; buffer: ArrayBuffer; contentType: string }
  | { ok: false; error: "not-found" | "too-large" | "failed" };

export interface HomeBridgeHandlers {
  /** Frame announced itself: push initial theme / lang / status. */
  onReady(): void;
  /** Already allowlist-checked absolute app route. */
  navigate(to: string): void;
  /** First-party only. */
  openDialog(id: HomeDialogId): void;
  /** Direct spawn (first-party). */
  spawn(prompt: string, cwd: string): void;
  /** Other tier: ask the user first; spawns only on confirm. */
  confirmSpawn(req: { prompt: string; cwd: string }): void;
  /** First-party only: prefill Model roles (unsaved). */
  applyRolePreset(roles: Record<string, string>): void;
  /** First-party only: re-capture the tutorial's screenshots, or (`reset`) restore the shipped ones. */
  refreshShots(reset: boolean): void;
  /** Parent-authenticated fetch of a confined, already-validated relative path. */
  fetchAsset(path: string): Promise<HomeAssetFetchResult>;
}

export interface HomeBridgeOptions {
  /** Marker directory (absolute): the log key and the default spawn cwd. */
  dir: string;
  /** The frame's own folder in route encoding (`/folder/:self/*` allowlist). */
  selfEncodedCwd: string;
  tier: HomeTier;
  /** The iframe's `contentWindow` right now (null when unmounted). */
  getFrameWindow(): unknown | null;
  post(msg: HomeParentMessage, transfer?: Transferable[]): void;
  handlers: HomeBridgeHandlers;
  /** Defaults to a `console.warn`; injected in tests. Called at most once per (dir, reason). */
  log?: (dir: string, reason: HomeRejectReason, detail: unknown) => void;
}

export interface HomeBridge {
  handleMessage(event: { source: unknown; data: unknown }): void;
}

const logged = new Set<string>();

/** Test seam: forget which (dir, reason) pairs were already logged. */
export function resetHomeBridgeLog(): void {
  logged.clear();
}

function defaultLog(dir: string, reason: HomeRejectReason, detail: unknown): void {
  console.warn(`[home-bridge] rejected message from ${dir}: ${reason}`, detail);
}

function describeAsset(r: HomeAssetFetchResult, path: string): { payload: HomeAssetResultPayload; transfer?: Transferable[] } {
  if (!r.ok) return { payload: { ok: false, path, error: r.error } };
  if (r.buffer.byteLength > HOME_ASSET_MAX_BYTES) return { payload: { ok: false, path, error: "too-large" } };
  return { payload: { ok: true, path, contentType: r.contentType, buffer: r.buffer }, transfer: [r.buffer] };
}

export function createHomeBridge(opts: HomeBridgeOptions): HomeBridge {
  const { dir, selfEncodedCwd, tier, handlers } = opts;
  const log = opts.log ?? defaultLog;

  const reject = (reason: HomeRejectReason, detail: unknown): void => {
    const key = `${dir}\u0000${reason}`;
    if (logged.has(key)) return;
    logged.add(key);
    log(dir, reason, detail);
  };

  const dispatch = (m: HomeFrameMessage): void => {
    switch (m.type) {
      case "ready":
        handlers.onReady();
        return;
      case "navigate":
        if (!isAllowedHomeNavigation(m.payload.to, selfEncodedCwd)) return reject("bad-route", m.payload.to);
        handlers.navigate(m.payload.to);
        return;
      case "openDialog":
        handlers.openDialog(m.payload.id);
        return;
      case "applyRolePreset":
        handlers.applyRolePreset(m.payload.roles);
        return;
      case "refreshShots":
        handlers.refreshShots(m.payload?.reset === true);
        return;
      case "spawn": {
        const cwd = m.payload.cwd ?? dir;
        if (tier === "first-party") {
          handlers.spawn(m.payload.prompt, cwd);
          return;
        }
        // Other tier: the spawn is always in the marker dir and always confirmed.
        if (cwd !== dir) return reject("bad-cwd", cwd);
        handlers.confirmSpawn({ prompt: m.payload.prompt, cwd });
        return;
      }
      case "asset": {
        const id = m.id;
        if (!id) return reject("bad-schema", "asset requires an id");
        const path = m.payload.path;
        void handlers
          .fetchAsset(path)
          .catch((): HomeAssetFetchResult => ({ ok: false, error: "failed" }))
          .then((r) => {
            const { payload, transfer } = describeAsset(r, path);
            opts.post({ type: "assetResult", id, payload }, transfer);
          });
        return;
      }
    }
  };

  return {
    handleMessage(event) {
      const win = opts.getFrameWindow();
      if (win === null || event.source !== win) return reject("source-mismatch", "event.source is not the frame window");
      const parsed = parseHomeFrameMessage(event.data);
      if (!parsed.ok) return reject(parsed.reason, safeType(event.data) ?? parsed.reason);
      const access = homeVerbAccess(parsed.value.type, tier);
      if (access === "deny") return reject("verb-not-allowed", parsed.value.type);
      dispatch(parsed.value);
    },
  };
}

function safeType(data: unknown): unknown {
  return typeof data === "object" && data !== null ? (data as { type?: unknown }).type : undefined;
}
