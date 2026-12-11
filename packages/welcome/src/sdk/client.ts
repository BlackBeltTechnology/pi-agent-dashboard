/**
 * Home SDK client: owns the handshake (`ready` on `start()`), the latest `theme` / `lang` /
 * `status` pushed by the parent, the verbs, and the `asset` request/response round trip.
 * Framework-free (React hooks wrap it in `hooks.ts`) so it is testable against any transport.
 *
 * Only ONE client is active per frame (`setHomeClient`); the bare verb functions (`spawn`, …)
 * and the hooks use it.
 *
 * See change: add-welcome-tutorial (task 3.2, design D3/D4).
 */
import type {
  HomeDialogId,
  HomeParentMessage,
  HomeStatusSnapshot,
  HomeThemePayload,
} from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";
import type { HomeTransport } from "./transport";

export interface HomeState {
  ready: boolean;
  /** `null` until the parent pushes the first `theme`. */
  theme: HomeThemePayload | null;
  lang: string;
  /** `null` until a `status` arrives (never for non-first-party frames). */
  status: HomeStatusSnapshot | null;
}

export type AssetError = "not-found" | "too-large" | "failed";
export type AssetResult = { ok: true; contentType: string; buffer: ArrayBuffer } | { ok: false; error: AssetError };

export interface HomeClient {
  getState(): HomeState;
  subscribe(listener: () => void): () => void;
  /** Send `ready` (the parent answers with theme + lang, and status for first-party frames). */
  start(): void;
  navigate(to: string): void;
  spawn(prompt: string, cwd?: string): void;
  openDialog(id: HomeDialogId): void;
  applyRolePreset(roles: Record<string, string>): void;
  /** Re-capture the screenshots from the user's own server, or (`reset`) restore the shipped ones. The parent shows the outcome. */
  refreshShots(opts?: { reset?: boolean }): void;
  /** Parent-fetched file inside the marker dir (relative path). Successes are cached per path. */
  fetchAsset(path: string): Promise<AssetResult>;
  dispose(): void;
}

export interface HomeClientOptions {
  transport: HomeTransport;
  /** Language before the first `lang` message (the built language). */
  initialLang?: string;
  /** A request the parent never answers (it drops invalid paths silently) resolves `failed` after this. */
  assetTimeoutMs?: number;
}

const DEFAULT_ASSET_TIMEOUT_MS = 20_000;

export function createHomeClient(opts: HomeClientOptions): HomeClient {
  const { transport } = opts;
  const timeoutMs = opts.assetTimeoutMs ?? DEFAULT_ASSET_TIMEOUT_MS;
  let state: HomeState = { ready: false, theme: null, lang: opts.initialLang ?? "en", status: null };
  const listeners = new Set<() => void>();
  const pending = new Map<string, (r: AssetResult) => void>();
  const cache = new Map<string, Promise<AssetResult>>();
  let seq = 0;

  const set = (patch: Partial<HomeState>): void => {
    state = { ...state, ...patch };
    for (const l of [...listeners]) l();
  };

  const onMessage = (msg: HomeParentMessage): void => {
    switch (msg.type) {
      case "theme":
        return set({ theme: msg.payload });
      case "lang":
        return set({ lang: msg.payload.lang });
      case "status":
        return set({ status: msg.payload });
      case "assetResult": {
        const resolve = pending.get(msg.id);
        if (!resolve) return;
        pending.delete(msg.id);
        const p = msg.payload;
        resolve(p.ok ? { ok: true, contentType: p.contentType, buffer: p.buffer } : { ok: false, error: p.error });
        return;
      }
    }
  };
  const unsubscribe = transport.subscribe(onMessage);

  const request = (path: string): Promise<AssetResult> =>
    new Promise<AssetResult>((resolve) => {
      const id = `asset-${++seq}`;
      const timer = setTimeout(() => {
        if (pending.delete(id)) resolve({ ok: false, error: "failed" });
      }, timeoutMs);
      pending.set(id, (r) => {
        clearTimeout(timer);
        resolve(r);
      });
      transport.send({ type: "asset", id, payload: { path } });
    });

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start: () => transport.send({ type: "ready" }),
    navigate: (to) => transport.send({ type: "navigate", payload: { to } }),
    spawn: (prompt, cwd) => transport.send({ type: "spawn", payload: cwd === undefined ? { prompt } : { prompt, cwd } }),
    openDialog: (id) => transport.send({ type: "openDialog", payload: { id } }),
    applyRolePreset: (roles) => transport.send({ type: "applyRolePreset", payload: { roles } }),
    refreshShots: (opts) => transport.send(opts?.reset ? { type: "refreshShots", payload: { reset: true } } : { type: "refreshShots" }),
    fetchAsset(path) {
      const hit = cache.get(path);
      if (hit) return hit;
      const p = request(path).then((r) => {
        if (!r.ok) cache.delete(path);
        return r;
      });
      cache.set(path, p);
      return p;
    },
    dispose() {
      unsubscribe();
      listeners.clear();
      for (const resolve of [...pending.values()]) resolve({ ok: false, error: "failed" });
      pending.clear();
    },
  };
}

let active: HomeClient | null = null;

/** Make `client` the frame's active client (the hooks and bare verbs use it). */
export function setHomeClient(client: HomeClient | null): void {
  active = client;
}

export function getHomeClient(): HomeClient {
  if (!active) throw new Error("[home-sdk] no active client: call setHomeClient(createHomeClient(...)) first");
  return active;
}

/** Bare verbs for use outside React (`spawn("…")` from an event handler). */
export const navigate = (to: string): void => getHomeClient().navigate(to);
export const spawn = (prompt: string, cwd?: string): void => getHomeClient().spawn(prompt, cwd);
export const openDialog = (id: HomeDialogId): void => getHomeClient().openDialog(id);
export const applyRolePreset = (roles: Record<string, string>): void => getHomeClient().applyRolePreset(roles);
export const refreshShots = (opts?: { reset?: boolean }): void => getHomeClient().refreshShots(opts);
