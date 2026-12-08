/**
 * The relay clamps the per-answer remember window to 0..min(cacheMinutes, 60) before forwarding;
 * a missing window stays missing (the bridge then uses the configured cacheMinutes).
 * See change: redesign-settings-ux-and-onboarding (test-plan #AE114).
 */
import { describe, expect, it } from "vitest";
import { deliver, makeSudoHarness, request } from "./helpers/sudo-credential-kit.js";

async function forwarded(cacheMinutes: number, remember: unknown): Promise<unknown> {
  const h = makeSudoHarness({ cacheMinutes });
  const b = await h.connect({ tier: "control" });
  h.relay.handleRequest("s1", request("s1", "C1"));
  await deliver(b, { type: "sudo_credential_shown", sessionId: "s1", callId: "C1" });
  await deliver(b, {
    type: "sudo_credential_response",
    sessionId: "s1",
    callId: "C1",
    password: "pw",
    ...(remember === undefined ? {} : { rememberMinutes: remember }),
  });
  const frames = h.bridgeFrames.filter((f) => f.msg.type === "sudo_credential_response");
  expect(frames).toHaveLength(1);
  return (frames[0].msg as { rememberMinutes?: number }).rememberMinutes;
}

describe("AE114 relay clamps the remember window", () => {
  it("90 with cacheMinutes 60 → 60", async () => expect(await forwarded(60, 90)).toBe(60));
  it("60 with cacheMinutes 15 → 15", async () => expect(await forwarded(15, 60)).toBe(15));
  it("15 with cacheMinutes 60 stays 15", async () => expect(await forwarded(60, 15)).toBe(15));
  it("cacheMinutes 0 + answer 60 → 0", async () => expect(await forwarded(0, 60)).toBe(0));
  it("Don't remember (0) stays 0", async () => expect(await forwarded(60, 0)).toBe(0));
  it("negative / non-numeric never exceeds the cap", async () => {
    expect(await forwarded(15, -5)).toBe(0);
    expect(await forwarded(15, "999")).toBe(15);
  });
  it("no window → none forwarded (bridge uses cacheMinutes)", async () => expect(await forwarded(15, undefined)).toBeUndefined());
});
