/**
 * Consolidated sudo tiny satellite tests (merged from 5 files).
 */
import { deliver, type FakeBrowser, framesOf, makeSudoHarness, OWNER, request, sudoFramesOf, type SudoHarness } from "./helpers/sudo-credential-kit.js";
import { bootSudoRig } from "./helpers/sudo-server-kit.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("sudo-credential-acks", () => {
/**
 * Ack deadline of the sudo credential relay: a subscribed browser counts as
 * able to answer only once it sent `sudo_credential_shown {callId}`; with no
 * ack within 2 000 ms the server relays a non-sticky refusal to the bridge.
 *
 * See change: add-sudo-credential-prompt (task 4.6, test-plan #S41).
 */

const shown = (callId: string, sessionId = "s1") => ({ type: "sudo_credential_shown", sessionId, callId });
const UNANSWERABLE = (callId: string) => ({ type: "sudo_credential_cancel", sessionId: "s1", callId, reason: "unanswerable" });

describe("sudo credential ack deadline (2 000 ms)", () => {
  let h: SudoHarness;
  beforeEach(() => {
    // Only the timer pair: the gateway harness awaits `setImmediate`.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.spyOn(console, "log").mockImplementation(() => {});
    h = makeSudoHarness();
  });
  afterEach(() => {
    h.relay.dispose();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const cancels = () => h.bridgeFrames.filter((f) => f.msg.type === "sudo_credential_cancel").map((f) => f.msg);

  it("no ack: nothing before 2 000 ms, then a non-sticky refusal to the bridge", async () => {
    const b = await h.connect({ principal: undefined, tier: "control" });
    h.relay.handleRequest("s1", request("s1", "C1"));
    vi.advanceTimersByTime(1_999);
    expect(cancels()).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(cancels()).toEqual([UNANSWERABLE("C1")]);
    // The browser is told to drop its dialog.
    expect(sudoFramesOf(b).map((f) => f.type)).toEqual(["sudo_credential_request", "sudo_credential_dismiss"]);
  });

  it("an ack at 1 999 ms keeps the prompt pending, answerable afterwards", async () => {
    const b = await h.connect({ tier: "control" });
    h.relay.handleRequest("s1", request("s1", "C1"));
    vi.advanceTimersByTime(1_999);
    await deliver(b, shown("C1"));
    vi.advanceTimersByTime(60_000);
    expect(cancels()).toEqual([]);
    await deliver(b, { type: "sudo_credential_response", sessionId: "s1", callId: "C1", password: "pw" });
    expect(h.bridgeFrames.filter((f) => f.msg.type === "sudo_credential_response")).toHaveLength(1);
  });

  it("one valid ack suffices; two acks are harmless", async () => {
    const b1 = await h.connect({ tier: "control" });
    const b2 = await h.connect({ tier: "control" }); // stale tab: never acks
    h.relay.handleRequest("s1", request("s1", "C1"));
    await deliver(b1, shown("C1"));
    await deliver(b1, shown("C1"));
    await deliver(b2, shown("C1"));
    vi.advanceTimersByTime(10_000);
    expect(cancels()).toEqual([]);
  });

  it("a wrong-callId ack is ignored", async () => {
    const b = await h.connect({ tier: "control" });
    h.relay.handleRequest("s1", request("s1", "C1"));
    await deliver(b, shown("C-other"));
    await deliver(b, shown("C1", "s2"));
    vi.advanceTimersByTime(2_000);
    expect(cancels()).toEqual([UNANSWERABLE("C1")]);
  });

  it("an ack after the refusal is ignored (no resurrection)", async () => {
    const b = await h.connect({ tier: "control" });
    h.relay.handleRequest("s1", request("s1", "C1"));
    vi.advanceTimersByTime(2_000);
    await deliver(b, shown("C1"));
    await deliver(b, { type: "sudo_credential_response", sessionId: "s1", callId: "C1", password: "late" });
    expect(cancels()).toEqual([UNANSWERABLE("C1")]);
    expect(h.bridgeFrames.some((f) => f.msg.type === "sudo_credential_response")).toBe(false);
  });

  it("the refusal is not sticky: a later request from a current client is served", async () => {
    const b = await h.connect({ tier: "control" });
    h.relay.handleRequest("s1", request("s1", "C1"));
    vi.advanceTimersByTime(2_000);
    h.relay.handleRequest("s1", request("s1", "C2"));
    await deliver(b, shown("C2"));
    vi.advanceTimersByTime(10_000);
    expect(cancels()).toEqual([UNANSWERABLE("C1")]);
    expect(sudoFramesOf(b).filter((f) => f.type === "sudo_credential_request").map((f) => f.callId)).toEqual(["C1", "C2"]);
  });
});
});

describe("sudo-credential-fanout", () => {
/**
 * Fan-out of a sudo credential request: the full command reaches every hop
 * untruncated (S14), and a socket that cannot be written to counts as "no
 * answerable browser" (S71).
 *
 * See change: add-sudo-credential-prompt (tasks 4.11, 4.12).
 */

const UNANSWERABLE = (callId: string) => ({ type: "sudo_credential_cancel", sessionId: "s1", callId, reason: "unanswerable" });

describe("sudo credential fan-out", () => {
  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  // S14 — D4 full command, no hidden text
  describe("D4 full command at every hop", () => {
    const lengths = [1, 10_000, 1_048_576];

    for (const n of lengths) {
      it(`relay → browser frame keeps a ${n}-char command (not truncated, not dropped)`, async () => {
        const h = makeSudoHarness();
        const b = await h.connect({ principal: OWNER, tier: "control" });
        const command = "x".repeat(n);
        h.relay.handleRequest("s1", request("s1", "C1", { commands: [command] }));
        const frames = sudoFramesOf(b).filter((f) => f.type === "sudo_credential_request");
        expect(frames).toHaveLength(1);
        expect((frames[0].commands as string[])[0].length).toBe(n);
        h.relay.dispose();
      });

      it(`bridge → server → browser (real sockets) keeps a ${n}-char command`, async () => {
        const rig = await bootSudoRig();
        try {
          const bridge = await rig.bridge("s-big");
          const browser = await rig.browser("s-big");
          bridge.send({ type: "sudo_credential_request", sessionId: "s-big", callId: "C1", commands: ["y".repeat(n)], prompt: "[sudo] password: " });
          const got = await browser.waitFor((f) => f.type === "sudo_credential_request", 15_000);
          expect(got.commands[0].length).toBe(n);
          expect(got.commands).toHaveLength(1);
        } finally {
          await rig.dispose();
        }
      }, 30_000);
    }
  });

  // S71 — D9 fan-out failure
  describe("D9 fan-out failure", () => {
    it("a single subscribed socket that throws on send: refused at once, no slot leaked, no unhandled rejection", async () => {
      const unhandled: unknown[] = [];
      const onUnhandled = (e: unknown) => unhandled.push(e);
      process.on("unhandledRejection", onUnhandled);
      try {
        const h = makeSudoHarness();
        const b = await h.connect({ principal: OWNER, tier: "control" });
        b.send.mockImplementation(() => { throw new Error("EPIPE"); });

        expect(() => h.relay.handleRequest("s1", request("s1", "C1"))).not.toThrow();
        expect(h.bridgeFrames.map((f) => f.msg)).toEqual([UNANSWERABLE("C1")]);

        // No pending slot leaked: with a healthy socket the next request is served (not slot-busy).
        b.send.mockReset();
        h.relay.handleRequest("s1", request("s1", "C2"));
        expect(sudoFramesOf(b).map((f) => f.callId)).toEqual(["C2"]);
        expect(h.bridgeFrames).toHaveLength(1);

        await new Promise((r) => setImmediate(r));
        expect(unhandled).toEqual([]);
        h.relay.dispose();
      } finally {
        process.off("unhandledRejection", onUnhandled);
      }
    });

    it("one throwing socket among several does not stop the healthy one", async () => {
      const h = makeSudoHarness();
      const bad = await h.connect({ principal: OWNER, tier: "control" });
      const good = await h.connect({ principal: OWNER, tier: "control" });
      bad.send.mockImplementation(() => { throw new Error("EPIPE"); });
      h.relay.handleRequest("s1", request("s1", "C1"));
      expect(sudoFramesOf(good).map((f) => f.type)).toEqual(["sudo_credential_request"]);
      expect(h.bridgeFrames.some((f) => f.msg.type === "sudo_credential_cancel")).toBe(false);
      // the answer still goes through
      await deliver(good, { type: "sudo_credential_response", sessionId: "s1", callId: "C1", password: "pw" });
      expect(h.bridgeFrames.filter((f) => f.msg.type === "sudo_credential_response")).toHaveLength(1);
      expect(framesOf(good).length).toBeGreaterThan(0);
      h.relay.dispose();
    });
  });
});
});

describe("sudo-credential-load", () => {
/**
 * Refuse-immediately latency (G8): 200 helper requests that nobody can answer
 * are all refused within the budget; none waits the 120 s prompt timeout. The relay case (no timer started) is
 * blocking; the real-server p95 <= 250 ms case is in `sudo-credential-load.budget.test.ts`.
 *
 * See change: add-sudo-credential-prompt (task 4.17, test-plan #S46).
 */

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
});

describe("sudo-credential-pending", () => {
/**
 * Lifecycle of the single pending sudo prompt: every way it ends dismisses the
 * modal on all owning browsers and frees the slot (S69).
 *
 * See change: add-sudo-credential-prompt (task 4.13, test-plan #S69).
 */

const dismissedIds = (b: FakeBrowser) => sudoFramesOf(b).filter((f) => f.type === "sudo_credential_dismiss").map((f) => f.callId);
const requestIds = (b: FakeBrowser) => sudoFramesOf(b).filter((f) => f.type === "sudo_credential_request").map((f) => f.callId);

describe("sudo credential pending slot lifecycle", () => {
  let h: SudoHarness;
  let b1: FakeBrowser;
  let b2: FakeBrowser;
  beforeEach(async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    h = makeSudoHarness();
    b1 = await h.connect({ principal: OWNER, tier: "control" });
    b2 = await h.connect({ principal: OWNER, tier: "control" });
    h.relay.handleCache("s1", { type: "sudo_credential_cache", sessionId: "s1", expiresAt: 99_000 });
    h.relay.handleRequest("s1", request("s1", "C1"));
    for (const b of [b1, b2]) await deliver(b, { type: "sudo_credential_shown", sessionId: "s1", callId: "C1" });
  });
  afterEach(() => {
    h.relay.dispose();
    vi.restoreAllMocks();
  });

  const lateResponse = async () => {
    await deliver(b1, { type: "sudo_credential_response", sessionId: "s1", callId: "C1", password: "late" });
    expect(h.bridgeFrames.some((f) => f.msg.type === "sudo_credential_response")).toBe(false);
  };

  // The bridge reports (a) helper socket closed (SIGKILL), (b) tool_execution_end, (c) abort
  // with the same `sudo_credential_dismiss`; the relay cannot tell them apart and need not.
  for (const cause of ["helper process SIGKILLed (socket close)", "tool_execution_end", "abort"]) {
    it(`${cause}: dismissed on all owners, slot freed, cache unchanged, late _response dropped`, async () => {
      h.relay.handleDismiss("s1", { type: "sudo_credential_dismiss", sessionId: "s1", callId: "C1" });
      expect(dismissedIds(b1)).toEqual(["C1"]);
      expect(dismissedIds(b2)).toEqual(["C1"]);

      await lateResponse();

      // Cache metadata untouched: a joiner still learns {expiresAt: 99000}.
      const joiner = await h.connect({ principal: OWNER, tier: "control" });
      expect(sudoFramesOf(joiner)).toEqual([{ type: "sudo_credential_cache", sessionId: "s1", expiresAt: 99_000 }]);

      // Slot freed: the next request is accepted.
      h.relay.handleRequest("s1", request("s1", "C2"));
      expect(requestIds(b1)).toEqual(["C1", "C2"]);
    });
  }

  it("bridge loses trust while the prompt is pending: the answer is dropped, never forwarded; prompt dismissed and refused", async () => {
    h.trusted.value = false; // e.g. bearer-exposed; the bridge socket stays open
    await deliver(b1, { type: "sudo_credential_response", sessionId: "s1", callId: "C1", password: "secret-pw" });
    const toBridge = h.bridgeFrames.map((f) => f.msg);
    expect(toBridge.some((m) => m.type === "sudo_credential_response")).toBe(false);
    expect(JSON.stringify(toBridge)).not.toContain("secret-pw");
    expect(toBridge.filter((m) => m.type === "sudo_credential_cancel")).toEqual([
      { type: "sudo_credential_cancel", sessionId: "s1", callId: "C1", reason: "unanswerable" },
    ]);
    expect(dismissedIds(b1)).toEqual(["C1"]);
    expect(dismissedIds(b2)).toEqual(["C1"]);
    const logged = JSON.stringify((console.log as unknown as { mock: { calls: unknown[] } }).mock.calls);
    expect(logged).not.toContain("secret-pw");
    // Slot freed: a later answer for the same call is dropped too.
    await lateResponse();
  });

  it("a dismiss for another callId does not free the slot", async () => {
    h.relay.handleDismiss("s1", { type: "sudo_credential_dismiss", sessionId: "s1", callId: "C-other" });
    expect(dismissedIds(b1)).toEqual([]);
    await deliver(b1, { type: "sudo_credential_response", sessionId: "s1", callId: "C1", password: "pw" });
    expect(h.bridgeFrames.filter((f) => f.msg.type === "sudo_credential_response")).toHaveLength(1);
  });

  it("bridge disconnect: dismissed on all owners, slot freed, cache cleared, late _response dropped", async () => {
    h.relay.onBridgeDisconnect("s1");
    expect(dismissedIds(b1)).toEqual(["C1"]);
    expect(dismissedIds(b2)).toEqual(["C1"]);
    for (const b of [b1, b2]) {
      expect(sudoFramesOf(b).filter((f) => f.type === "sudo_credential_cache").map((f) => f.expiresAt)).toEqual([99_000, null]);
    }
    await lateResponse();
    h.relay.handleRequest("s1", request("s1", "C2"));
    expect(requestIds(b1)).toEqual(["C1", "C2"]);
  });

  it("server restart: nothing pending, nothing cached, nothing replayed (in-memory only)", async () => {
    h.relay.dispose();
    const fresh = makeSudoHarness();
    const joiner = await fresh.connect({ principal: OWNER, tier: "control" });
    expect(sudoFramesOf(joiner)).toEqual([]);
    fresh.relay.handleRequest("s1", request("s1", "C1"));
    expect(requestIds(joiner)).toEqual(["C1"]);
    fresh.relay.dispose();
  });
});
});

describe("sudo-credential-teardown", () => {
/**
 * Server-side cleanup when a bridge's WebSocket closes while a sudo prompt is
 * pending and cache metadata is held: `piGateway.onDisconnect` clears the slot
 * and tells the owning (control-tier) subscribers — and only them (S70).
 *
 * See change: add-sudo-credential-prompt (task 4.14, test-plan #S70).
 */

describe("sudo credential teardown on bridge disconnect", () => {
  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("real server: closing the bridge socket clears slot + cache and notifies owners of THAT session only", async () => {
    const rig = await bootSudoRig();
    try {
      const bridge = await rig.bridge("s-t1");
      const other = await rig.bridge("s-t2");
      const owner = await rig.browser("s-t1");
      const bystander = await rig.browser("s-t2");
      bridge.send({ type: "sudo_credential_cache", sessionId: "s-t1", expiresAt: 5_000_000_000_000 });
      bridge.send({ type: "sudo_credential_request", sessionId: "s-t1", callId: "C1", commands: ["sudo ls"], prompt: "[sudo] password: " });
      await owner.waitFor((f) => f.type === "sudo_credential_request");
      owner.send({ type: "sudo_credential_shown", sessionId: "s-t1", callId: "C1" });

      bridge.ws.close();
      await owner.waitFor((f) => f.type === "sudo_credential_dismiss" && f.callId === "C1");
      await owner.waitFor((f) => f.type === "sudo_credential_cache" && f.expiresAt === null);
      expect(bystander.of("sudo_credential_dismiss", "sudo_credential_cache")).toEqual([]);

      // Slot freed: a reconnected bridge for the same session is served (not refused as slot-busy).
      const again = await rig.bridge("s-t1");
      again.send({ type: "sudo_credential_request", sessionId: "s-t1", callId: "C2", commands: ["sudo ls"], prompt: "[sudo] password: " });
      await owner.waitFor((f) => f.type === "sudo_credential_request" && f.callId === "C2");
      expect(again.of("sudo_credential_cancel")).toEqual([]);
      expect(other.of("sudo_credential_cancel")).toEqual([]);
    } finally {
      await rig.dispose();
    }
  }, 30_000);

  it("observe-tier owner subscribers get neither the dismiss nor the cache clear", async () => {
    const h = makeSudoHarness();
    const control = await h.connect({ principal: OWNER, tier: "control" });
    const observe = await h.connect({ principal: OWNER, tier: "observe" });
    h.relay.handleCache("s1", { type: "sudo_credential_cache", sessionId: "s1", expiresAt: 7 });
    h.relay.handleRequest("s1", request("s1", "C1"));
    h.relay.onBridgeDisconnect("s1");
    expect(sudoFramesOf(control).map((f) => f.type)).toEqual([
      "sudo_credential_cache", "sudo_credential_request", "sudo_credential_dismiss", "sudo_credential_cache",
    ]);
    expect(sudoFramesOf(observe)).toEqual([]);
    h.relay.dispose();
  });
});
});
