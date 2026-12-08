/**
 * Server half of the bridge's `mockup:served` announcement (R4): `canvas_server_declare` → `canvas_server_declare_result`.
 * The session is the CONNECTION's (the gateway's own socket key), never the frame's `sessionId`. Port and path are
 * re-validated with the shared rules, a dashboard-own or pool port is refused through the live-server manager's
 * `portRefusal`, and an accepted announcement runs the same confirm-chip path as a `canvas` server declare. Nothing is
 * probed or fetched here — the dashboard probes `127.0.0.1:<port>` only when the human taps the chip.
 * See change: enable-remote-preview-origins-by-default (D5).
 */
import {
  isValidAnnouncedPath,
  isValidAnnouncedPort,
  sanitizeAnnouncedTitle,
} from "@blackbelt-technology/pi-dashboard-shared/canvas-server-declare.js";
import type {
  CanvasServerDeclareMessage,
  CanvasServerDeclareResultMessage,
} from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import type { CanvasAccumulator } from "./canvas-accumulator.js";

export interface CanvasServerDeclareDeps {
  /** Why `127.0.0.1:port` may not be a preview target (own / pool / SSRF gate), or `null`. Absent ⇒ fail closed. */
  portRefusal: ((port: number) => string | null) | undefined;
  declareServer: CanvasAccumulator["declareServer"];
}

const result = (requestId: string, ok: boolean): CanvasServerDeclareResultMessage => ({
  type: "canvas_server_declare_result",
  requestId,
  ok,
});

export function handleCanvasServerDeclare(
  /** The gateway's own socket key for this connection — never trusted from the body. */
  connectionSessionId: string,
  msg: CanvasServerDeclareMessage,
  deps: CanvasServerDeclareDeps,
): CanvasServerDeclareResultMessage {
  const requestId = typeof msg.requestId === "string" ? msg.requestId : "";
  if (!requestId || !connectionSessionId) return result(requestId, false);
  if (!isValidAnnouncedPort(msg.port)) return result(requestId, false);
  if (msg.path !== undefined && !isValidAnnouncedPath(msg.path)) return result(requestId, false);
  try {
    if (!deps.portRefusal || deps.portRefusal(msg.port) !== null) return result(requestId, false);
  } catch {
    return result(requestId, false);
  }
  deps.declareServer(connectionSessionId, msg.port, sanitizeAnnouncedTitle(msg.title), { path: msg.path });
  return result(requestId, true);
}
