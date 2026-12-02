/**
 * Refuse-immediately latency (G8): 200 helper requests that nobody can answer
 * are all refused within the budget; none waits the 120 s prompt timeout. The relay case (no timer started) is
 * blocking; the real-server p95 <= 250 ms case is in `sudo-credential-load.budget.test.ts`.
 *
 * See change: add-sudo-credential-prompt (task 4.17, test-plan #S46).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeSudoHarness, request } from "./helpers/sudo-credential-kit.js";

describe("sudo credential refuse-immediately under load", () => {
  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("relay: 200 requests with no browser are each refused synchronously, no timer started", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const h = makeSudoHarness();
      for (let i = 0; i < 200; i++) h.relay.handleRequest("s1", request("s1", `C${i}`));
      expect(h.bridgeFrames.filter((f) => f.msg.type === "sudo_credential_cancel")).toHaveLength(200);
      expect(vi.getTimerCount()).toBe(0);
      h.relay.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

});
