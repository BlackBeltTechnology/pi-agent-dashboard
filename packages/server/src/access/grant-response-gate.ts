/**
 * Capability gate for a browser `grant_response`.
 *
 * A held prompt is answered only from a socket that holds the live prompt capability issued to it at
 * connect (`grant_channel`). A socket without one (never issued, or released on close) is refused:
 * nothing is settled and no grant is recorded. The Access page answers over REST instead
 * (`POST /api/access/prompts/:promptId`, network guard + operate tier), which this does not touch.
 *
 * See change: redesign-settings-ux-and-onboarding (test-plan AX23).
 */

/** Wrap a `grant_response` handler so it only runs for a socket that holds a live prompt capability. */
export function requirePromptCapability<S>(
  holdsLiveCapability: (ws: S) => boolean,
  handler: (msg: unknown, ws: S) => void,
  log: (line: string) => void = (l) => console.error(l),
): (msg: unknown, ws: S) => void {
  return (msg, ws) => {
    if (!holdsLiveCapability(ws)) {
      log("[access-grant] grant_response refused: socket holds no prompt capability");
      return;
    }
    handler(msg, ws);
  };
}
