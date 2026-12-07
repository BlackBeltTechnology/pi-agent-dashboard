/**
 * Bridge half of the `mockup:served` announcement (R4). The serve tools (`serve_mockup`, `serve_mock_site`) emit the
 * neutral in-process event `mockup:served {kind, port, path, title?, pending?, signal}`; the FIRST listener sets
 * `probe.pending` synchronously. This link validates the shape, sends `canvas_server_declare`, and waits at most
 * {@link RESULT_TIMEOUT_MS} for `canvas_server_declare_result` — strictly below the tool's own 2 s bound, so a result the
 * bridge ignores can never be one the tool still waits for. The server decides (it surfaces the confirm chip); the bridge
 * only forwards. Modelled on `preview-path-link.ts`.
 * See change: enable-remote-preview-origins-by-default (D5).
 */
import { randomUUID } from "node:crypto";
import { isValidAnnouncedPath, isValidAnnouncedPort, sanitizeAnnouncedTitle } from "@blackbelt-technology/pi-dashboard-shared/canvas-server-declare.js";

/** Bridge-side wait for the server's answer. */
export const RESULT_TIMEOUT_MS = 1_500;

export interface MockupServedLinkDeps {
  /** Sends on the OPEN socket; `false` = not sent. */
  send: (msg: unknown) => boolean;
  sessionId: () => string;
  timeoutMs?: number;
  newId?: () => string;
}

export interface MockupServedLink {
  /** Resolves `true` only when the server answered `ok: true` in time; every other outcome is `false`. Inputs must be pre-validated. */
  declare(info: { port: number; path: string; title?: string }): Promise<boolean>;
  /** Consumes a `canvas_server_declare_result` frame. Returns true when it was one. */
  handleResult(msg: { type?: string; requestId?: unknown; ok?: unknown } | null | undefined): boolean;
  /** Socket closed: pending declarations settle as unanswered. */
  reset(): void;
}

interface Pending {
  settle: (ok: boolean) => void;
  timer: ReturnType<typeof setTimeout>;
}

export function createMockupServedLink(deps: MockupServedLinkDeps): MockupServedLink {
  const timeoutMs = deps.timeoutMs ?? RESULT_TIMEOUT_MS;
  const newId = deps.newId ?? randomUUID;
  const pending = new Map<string, Pending>();

  return {
    declare(info) {
      return new Promise<boolean>((resolve) => {
        const requestId = newId();
        const entry: Pending = {
          timer: setTimeout(() => {
            pending.delete(requestId); // a later result is ignored
            resolve(false);
          }, timeoutMs),
          settle: resolve,
        };
        entry.timer.unref?.();
        pending.set(requestId, entry);
        let sent = false;
        try {
          sent = deps.send({
            type: "canvas_server_declare",
            requestId,
            sessionId: deps.sessionId(),
            port: info.port,
            path: info.path,
            ...(info.title !== undefined ? { title: info.title } : {}),
          });
        } catch {
          sent = false;
        }
        if (!sent) {
          clearTimeout(entry.timer);
          pending.delete(requestId);
          resolve(false);
        }
      });
    },
    handleResult(msg) {
      if (msg?.type !== "canvas_server_declare_result") return false;
      if (typeof msg.requestId !== "string") return true;
      const entry = pending.get(msg.requestId);
      if (!entry) return true; // unknown / duplicate / late-after-timeout: ignored
      pending.delete(msg.requestId);
      clearTimeout(entry.timer);
      entry.settle(msg.ok === true);
      return true;
    },
    reset() {
      for (const [id, e] of [...pending]) {
        pending.delete(id);
        clearTimeout(e.timer);
        e.settle(false);
      }
    },
  };
}

/** Probe payload of `mockup:served` (owned by the mockup-loop package; no import dependency). */
interface MockupServedProbe {
  port?: unknown;
  path?: unknown;
  title?: unknown;
  pending?: Promise<{ shown: "canvas" } | null>;
}

/** Subscribe the link to the neutral `mockup:served` event. First listener wins; an invalid port or path is left unanswered. */
export function installMockupServedListener(
  events: { on: (channel: string, handler: (data: unknown) => void) => (() => void) | void },
  link: () => MockupServedLink | undefined,
): () => void {
  const off = events.on("mockup:served", (data) => {
    const probe = data as MockupServedProbe | null;
    if (!probe || typeof probe !== "object" || probe.pending !== undefined) return;
    if (!isValidAnnouncedPort(probe.port) || !isValidAnnouncedPath(probe.path)) return;
    const l = link();
    if (!l) return;
    const title = sanitizeAnnouncedTitle(probe.title);
    probe.pending = l
      .declare({ port: probe.port, path: probe.path, ...(title !== undefined ? { title } : {}) })
      .then((ok) => (ok ? { shown: "canvas" as const } : null));
  });
  return typeof off === "function" ? off : () => {};
}
