/**
 * On-tap loopback probe shared by the server confirm chip and an active
 * `canvas` tool card (change: improve-canvas-html-and-url-ux, D8 / auto-canvas
 * Decision 4). Nothing is fetched until the human gesture that calls this.
 *
 * Registers an in-memory PRESET target for `127.0.0.1:<port>` (never persisted,
 * never the agent-announced host), mints a restricted capability, and fetches
 * the declared path under the capability prefix with a hard 3000 ms timeout.
 * The `/live/` namespace needs a capability for any browser-originated request,
 * so the probe cannot use the bare `/live/<id>/` path. A mockup server that
 * 404s outside `/<token>/` is still running when the declared path answers.
 */
import { validateAddressPath } from "@blackbelt-technology/pi-dashboard-shared/live-server.js";
import { getApiBase } from "../api/api-context.js";
import { classifyServerProbe, type ServerProbeOutcome } from "./canvas-gate.js";

/** Client timeout for the on-tap probe (S31 threshold). */
const PROBE_TIMEOUT_MS = 3000;

/**
 * Turn a declared chip/card path into the capability-relative suffix (no
 * leading slash). Empty, `/`, or an invalid path keeps the root probe so a
 * bare `:<port>` declare still works.
 */
function probeDeepPath(path?: string): string {
  if (path == null) return "";
  const trimmed = path.trim();
  if (trimmed === "" || trimmed === "/") return "";
  const raw = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  const checked = validateAddressPath(raw);
  if (!checked.ok) return "";
  const hash = checked.path.indexOf("#");
  return hash >= 0 ? checked.path.slice(0, hash) : checked.path;
}

export async function probeLoopbackServer(port: number, sessionId?: string, path?: string): Promise<ServerProbeOutcome> {
  // On-tap only: the live-server API module stays off the cold landing.
  const { mintLiveCapability, startLiveServer } = await import("../api/live-server-api.js");
  const started = await startLiveServer({ host: "127.0.0.1", port, addedBy: "preset", sessionId });
  if (!started.ok) return "not-running";
  const cap = await mintLiveCapability(started.target.id, { policy: { egress: "restricted", scripts: false }, negotiate: false });
  if (!cap.ok) return "not-running";
  let aborted = false;
  let ok = false;
  const controller = new AbortController();
  const timer = setTimeout(() => {
    aborted = true;
    controller.abort();
  }, PROBE_TIMEOUT_MS);
  try {
    // negotiate:false keeps the same-origin legacy capability path (`/?k=` is not used here).
    const res = await fetch(`${getApiBase()}${cap.path}${probeDeepPath(path)}`, { signal: controller.signal });
    ok = res.ok;
  } catch {
    // AbortError (timeout) or a network error (refused) — classified below.
  } finally {
    clearTimeout(timer);
  }
  return classifyServerProbe({ aborted, ok });
}
