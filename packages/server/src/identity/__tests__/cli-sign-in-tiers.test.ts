/**
 * Who may send `cli_sign_in_*` frames, through the real browser gateway loop.
 * See change: add-mid-turn-tool-oauth (D4, test-plan #E12).
 */
import { WS_MESSAGE_TIERS, wsMessageTier } from "@blackbelt-technology/pi-dashboard-shared/ws-message-tiers.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deliver, makeSudoHarness, OTHER, OWNER } from "../../__tests__/helpers/sudo-credential-kit.js";
import { SESSION_OWNED_MESSAGES } from "../ws-message-scope.js";

const FROM_BROWSER = ["cli_sign_in_able", "cli_sign_in_response", "cli_sign_in_renew", "cli_sign_in_cancel"];

describe("cli_sign_in_* permissions", () => {
  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("lists every browser message as session-owned control, and no other", () => {
    for (const t of FROM_BROWSER) {
      expect(SESSION_OWNED_MESSAGES.has(t), t).toBe(true);
      expect(wsMessageTier(t), t).toBe("control");
    }
    for (const t of ["cli_sign_in_open", "cli_sign_in_step", "cli_sign_in_settled"]) {
      expect(SESSION_OWNED_MESSAGES.has(t), t).toBe(false);
      expect(Object.hasOwn(WS_MESSAGE_TIERS, t), t).toBe(false);
    }
  });

  it.each([
    ["observe", OWNER, false],
    ["control", OWNER, true],
    ["operate", OWNER, true],
    ["control", OTHER, false],
  ] as const)("%s tier, owner %j → passed %s", async (tier, principal, passes) => {
    const h = makeSudoHarness({ active: true });
    const handleBrowserMessage = vi.fn();
    h.gateway.setCliSignInRelay({ handleBrowserMessage, replayTo: vi.fn() } as never);
    const browser = await h.connect({ principal, tier });
    for (const type of FROM_BROWSER) await deliver(browser, { type, sessionId: "s1", requestId: "r1", step: 1, value: "v" });
    expect(handleBrowserMessage.mock.calls.map(([, m]) => (m as { type: string }).type)).toEqual(passes ? FROM_BROWSER : []);
  });
});
