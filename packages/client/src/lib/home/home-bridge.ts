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

import type { HomeVerbHandler } from "@blackbelt-technology/dashboard-plugin-runtime";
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
  isHomeAssetServed,
  parseHomeEnvelope,
  parseHomeFrameMessage,
} from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";

type HomeAssetFetchResult =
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
  /**
   * First-party only: prefill Model roles (unsaved). Optional: a verb with a
   * registered home-verb handler (`verbHandler`) is dispatched there instead;
   * with neither, the verb is ignored with one log line.
   */
  applyRolePreset?(roles: Record<string, string>): void;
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
  /**
   * Entry files the page can resolve to (`en/index.html`, …). An `asset` is served only under their
   * directories or `shots/`, never dot-files / `node_modules` (`isHomeAssetServed`).
   */
  assetEntries: readonly string[];
  tier: HomeTier;
  /** The iframe's `contentWindow` right now (null when unmounted). */
  getFrameWindow(): unknown | null;
  post(msg: HomeParentMessage, transfer?: Transferable[]): void;
  handlers: HomeBridgeHandlers;
  /**
   * Plugin-owned verb handlers (runtime home-verb registry), looked up per
   * message. A verb with a handler is gated by the handler's tiers, then its
   * validator, then dispatched. See change: extract-roles-from-core (D10).
   */
  verbHandler?: (verb: string) => HomeVerbHandler<unknown> | undefined;
  /** Defaults to a `console.warn`; injected in tests. Called at most once per (dir, reason). */
  log?: (dir: string, reason: HomeRejectReason, detail: unknown) => void;
}

export interface HomeBridge {
  handleMessage(event: { source: unknown; data: unknown }): void;
}

/** Concurrent `asset` fetches per bridge; the rest wait FIFO, bounded by `HOME_ASSET_MAX_QUEUED`, beyond that dropped. */
export const HOME_ASSET_MAX_IN_FLIGHT = 4;
export const HOME_ASSET_MAX_QUEUED = 32;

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
  const assetQueue: Array<() => Promise<void>> = [];
  let assetsInFlight = 0;

  const pumpAssets = (): void => {
    while (assetsInFlight < HOME_ASSET_MAX_IN_FLIGHT) {
      const job = assetQueue.shift();
      if (!job) return;
      assetsInFlight++;
      void job().finally(() => {
        assetsInFlight--;
        pumpAssets();
      });
    }
  };

  const reject = (reason: HomeRejectReason, detail: unknown): void => {
    const key = `${dir}\u0000${reason}`;
    if (logged.has(key)) return;
    logged.add(key);
    log(dir, reason, detail);
  };

  const dispatchAsset = (m: Extract<HomeFrameMessage, { type: "asset" }>): void => {
    const id = m.id;
    if (!id) return reject("bad-schema", "asset requires an id");
    const path = m.payload.path;
    if (!isHomeAssetServed(path, opts.assetEntries)) return reject("bad-path", path);
    if (assetQueue.length >= HOME_ASSET_MAX_QUEUED) return reject("asset-queue-full", path);
    assetQueue.push(() =>
      handlers
        .fetchAsset(path)
        .catch((): HomeAssetFetchResult => ({ ok: false, error: "failed" }))
        .then((r) => {
          const { payload, transfer } = describeAsset(r, path);
          opts.post({ type: "assetResult", id, payload }, transfer);
        })
        .catch(() => undefined),
    );
    pumpAssets();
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
        if (!handlers.applyRolePreset) return reject("unknown-verb", m.type);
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
      case "asset":
        return dispatchAsset(m);
    }
  };

  return {
    handleMessage(event) {
      const win = opts.getFrameWindow();
      if (win === null || event.source !== win) return reject("source-mismatch", "event.source is not the frame window");
      const env = parseHomeEnvelope(event.data);
      if (!env.ok) return reject(env.reason, safeType(event.data) ?? env.reason);
      const owned = opts.verbHandler?.(env.value.type);
      if (owned) {
        // Schema before tier, like the built-in verbs below, so a plugin-served verb logs the
        // same reason the core branch did (1.12 goldens). See change: extract-roles-from-core (3.4).
        const valid = owned.validate(env.value.payload);
        if (!valid.ok) return reject(valid.reason, env.value.type);
        if (!owned.tiers.includes(tier)) return reject("verb-not-allowed", env.value.type);
        owned.handle(valid.value, { dir, tier, navigate: (to) => handlers.navigate(to) });
        return;
      }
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
