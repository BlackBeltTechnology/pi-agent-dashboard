/**
 * The command-line sign-in relay behind the real browser gateway loop, with a fake
 * clock and a recording bridge; the last test runs a real server.
 * See change: add-mid-turn-tool-oauth (D4).
 */
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { CliSignInStep, CliSignInSubject } from "@blackbelt-technology/pi-dashboard-shared/cli-sign-in.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCliSignInRelay } from "../cli-sign-in/relay.js";
import { deliver, type FakeBrowser, framesOf, makeSudoHarness, OTHER, OWNER } from "./helpers/sudo-credential-kit.js";
import { bootSudoRig } from "./helpers/sudo-server-kit.js";

const SECRET = "4/0SECRET-CODE";
const GCLOUD: CliSignInSubject = { tool: "gcloud", computer: "studio-mac", callId: "call_1|fc_2" };
const LINK = "https://accounts.google.com/o/oauth2/auth?state=a";
const STEP: CliSignInStep = { step: 1, kind: "pasted-code", link: LINK, remainingMs: 900_000 };

type Sent = Record<string, unknown> & { type: string };
const signInFrames = (ws: FakeBrowser): Sent[] => framesOf(ws).filter((f) => f.type.startsWith("cli_sign_in_"));
const last = (ws: FakeBrowser) => signInFrames(ws).at(-1) as Sent & { step: CliSignInStep };

function harness(active = false) {
  const h = makeSudoHarness({ active });
  const waits: boolean[] = [];
  const bridge: Sent[] = [];
  const state = { connected: true };
  const relay = createCliSignInRelay({
    browsers: h.gateway.sudoSeam,
    sendToBridge: (_id, msg) => {
      if (state.connected) bridge.push(msg as unknown as Sent);
      return state.connected;
    },
    isBridgeTrusted: () => h.trusted.value,
  });
  relay.onWaitingChange = (_id, waiting) => waits.push(waiting);
  h.gateway.setCliSignInRelay(relay);
  const from = (type: string, extra: Record<string, unknown>) => relay.handleBridgeMessage("s1", { type, sessionId: "s1", requestId: "r1", ...extra } as never);
  return {
    ...h,
    relay,
    bridge,
    waits,
    state,
    connect: (o: Parameters<typeof h.connect>[0] = {}) => h.connect({ principal: OWNER, tier: "control", ...o }),
    open: (extra = {}) => from("cli_sign_in_open", { subject: GCLOUD, ...extra }),
    step: (s: Partial<CliSignInStep> = {}) => from("cli_sign_in_step", { step: { ...STEP, ...s } }),
    settle: (extra = {}) => from("cli_sign_in_settled", { subject: GCLOUD, ending: "signed_in", account: "dana@northwind.dev", shown: true, ...extra }),
    say: (ws: FakeBrowser, type: string, extra = {}) => deliver(ws, { type: `cli_sign_in_${type}`, sessionId: "s1", requestId: "r1", ...extra }),
  };
}

/** A sign-in whose first step is on the card. */
async function waiting() {
  const h = harness();
  const browser = await h.connect();
  h.open();
  await h.say(browser, "able");
  h.step();
  h.bridge.length = 0;
  return { h, browser };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("only a browser that may answer makes a sign-in start (#E11)", () => {
  const READY = { type: "cli_sign_in_ready", sessionId: "s1", requestId: "r1" };
  const REFUSED = { ...READY, type: "cli_sign_in_refused" };

  it("a control-tier browser that knows the card", async () => {
    const h = harness(true);
    const browser = await h.connect();
    h.open();
    expect(signInFrames(browser)).toEqual([{ type: "cli_sign_in_open", sessionId: "s1", requestId: "r1" }]);
    expect(h.bridge).toEqual([]);
    await h.say(browser, "able");
    expect(h.bridge).toEqual([READY]);
    vi.advanceTimersByTime(10_000);
    expect(h.bridge).toEqual([READY]);
  });

  it.each([
    ["observe tier", { tier: "observe" as const }],
    ["another owner", { principal: OTHER }],
  ])("%s: refused at once, and not asked", async (_name, who) => {
    const h = harness(true);
    const browser = await h.connect(who);
    h.open();
    expect(h.bridge).toEqual([REFUSED]);
    await h.say(browser, "able");
    expect(signInFrames(browser)).toEqual([]);
    expect(h.bridge).toEqual([REFUSED]);
  });

  it("an older client that stays silent: refused after 2 s", async () => {
    const h = harness();
    const browser = await h.connect();
    h.open();
    vi.advanceTimersByTime(1_999);
    expect(h.bridge).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(h.bridge).toEqual([REFUSED]);
    await h.say(browser, "able");
    expect(h.bridge).toEqual([REFUSED]);
  });

  it("no browser, or a bridge that is not trusted: refused at once", async () => {
    const h = harness();
    h.open();
    expect(h.bridge).toEqual([REFUSED]);
    const browser = await h.connect();
    h.trusted.value = false;
    h.open();
    expect(h.bridge).toEqual([REFUSED, REFUSED]);
    expect(signInFrames(browser)).toEqual([]);
  });
});

describe("steps", () => {
  it("passes on only known fields and links of the tool's own provider", async () => {
    const { h, browser } = await waiting();
    expect(last(browser)).toEqual({ type: "cli_sign_in_step", sessionId: "s1", requestId: "r1", subject: GCLOUD, step: STEP });
    h.step({ step: 2, raw: "token" } as never);
    expect(last(browser).step).not.toHaveProperty("raw");
    h.step({ step: 3, link: "https://evil.test/o" });
    expect(last(browser)).toMatchObject({ type: "cli_sign_in_settled", ending: "failed" });
    expect(JSON.stringify(signInFrames(browser))).not.toContain("evil.test");
    expect(h.bridge.at(-1)?.type).toBe("cli_sign_in_refused");
  });

  it("checks rclone's link against the type of its remote", async () => {
    const h = harness();
    const browser = await h.connect();
    h.open({ subject: { tool: "rclone", computer: "studio-mac", remoteType: "drive" } });
    await h.say(browser, "able");
    h.step({ kind: "pasted-address", link: "https://www.dropbox.com/oauth2/authorize" });
    expect(h.bridge.at(-1)?.type).toBe("cli_sign_in_refused");
  });

  it("accepts a renew only for a step that timed out (D9)", async () => {
    const { h, browser } = await waiting();
    await h.say(browser, "renew", { step: 1 });
    h.step({ step: 2, kind: "timed-out" });
    expect(last(browser).step).not.toHaveProperty("link");
    await h.say(browser, "response", { step: 2, value: "x" });
    expect(h.bridge).toEqual([]);
    await h.say(browser, "renew", { step: 2 });
    expect(h.bridge).toEqual([{ type: "cli_sign_in_renew", sessionId: "s1", requestId: "r1", step: 2 }]);
  });

  it("passes a cancel on", async () => {
    const { h, browser } = await waiting();
    await h.say(browser, "cancel");
    expect(h.bridge).toEqual([{ type: "cli_sign_in_cancel", sessionId: "s1", requestId: "r1" }]);
  });
});

describe("lost connections (#X8)", () => {
  it("back after 59 s: the same step again, and nobody has to be there", async () => {
    const { h, browser } = await waiting();
    browser.emit("close");
    h.relay.onBridgeDisconnect("s1");
    vi.advanceTimersByTime(59_000);
    h.open({ resumed: true });
    h.step({ remainingMs: 800_000 });
    vi.advanceTimersByTime(10_000);
    expect(h.bridge).toEqual([]);
    const later = await h.connect();
    expect(last(later)).toMatchObject({ type: "cli_sign_in_step", step: { ...STEP, remainingMs: 790_000 } });
    await h.say(later, "response", { step: 1, value: SECRET });
    expect(h.bridge).toHaveLength(1);
  });

  it("lost before the first step: a resumed sign-in keeps its card past the 60 s", async () => {
    const h = harness();
    const browser = await h.connect();
    h.open();
    await h.say(browser, "able");
    h.relay.onBridgeDisconnect("s1");
    h.open({ resumed: true });
    vi.advanceTimersByTime(61_000);
    h.step();
    expect(last(browser)).toMatchObject({ type: "cli_sign_in_step", step: { step: 1 } });
  });

  it("keeps the asked access and the account on a step that timed out", async () => {
    const { h, browser } = await waiting();
    h.step({ step: 2, kind: "timed-out", account: "dana@northwind.dev", scopes: ["workflow"] });
    expect(last(browser).step).toEqual({ step: 2, kind: "timed-out", account: "dana@northwind.dev", scopes: ["workflow"], remainingMs: 900_000 });
  });

  it("away for 60 s: the card ends as failed; a better ending still arrives", async () => {
    const { h, browser } = await waiting();
    h.relay.onBridgeDisconnect("s1");
    vi.advanceTimersByTime(60_000);
    expect(last(browser)).toMatchObject({ type: "cli_sign_in_settled", ending: "failed" });
    expect(h.waits).toEqual([true, false]); // the session no longer waits for the user
    h.settle();
    expect(last(browser)).toMatchObject({ ending: "signed_in", account: "dana@northwind.dev" });
  });

  it("the last browser leaves: the login is not touched", async () => {
    const { h, browser } = await waiting();
    browser.emit("close");
    vi.advanceTimersByTime(600_000);
    expect(h.bridge).toEqual([]);
  });

  it("the session ends: the card closes", async () => {
    const { h, browser } = await waiting();
    h.relay.onSessionEnded("s1");
    expect(last(browser)).toMatchObject({ type: "cli_sign_in_settled", ending: "cancelled" });
  });
});

describe("answers (#X9)", () => {
  it("one that cannot be delivered opens the step again and tells its sender only", async () => {
    const { h, browser } = await waiting();
    const other = await h.connect();
    const before = signInFrames(other).length;
    h.state.connected = false;
    await h.say(browser, "response", { step: 1, value: SECRET });
    expect(last(browser).step).toMatchObject({ step: 1, error: "not-sent" });
    expect(signInFrames(other)).toHaveLength(before);
    h.state.connected = true;
    await h.say(browser, "response", { step: 1, value: SECRET });
    expect(h.bridge).toEqual([{ type: "cli_sign_in_response", sessionId: "s1", requestId: "r1", step: 1, value: SECRET }]);
  });

  it.each([
    ["pasted-code", "refused-code"],
    ["pasted-address", "wrong-address"],
  ] as const)("a %s that is too long is told to its sender, and the step stays open", async (kind, error) => {
    const { h, browser } = await waiting();
    h.step({ step: 2, kind });
    await h.say(browser, "response", { step: 2, value: "x".repeat(4_097) });
    expect(last(browser).step).toMatchObject({ step: 2, error });
    await h.say(browser, "response", { step: 2, value: "4/good" });
    expect(h.bridge.map((m) => m.value)).toEqual(["4/good"]);
  });

  it("a browser that returns after the answer is told that it was given", async () => {
    const { h, browser } = await waiting();
    await h.say(browser, "response", { step: 1, value: SECRET });
    const later = await h.connect();
    expect(last(later)).toMatchObject({ type: "cli_sign_in_step", answered: true });
    expect(JSON.stringify(signInFrames(later))).not.toContain("SECRET");
    h.step({ step: 2, error: "refused-code" });
    expect(last(later)).not.toHaveProperty("answered");
  });

  it("of two answers to one step exactly one reaches the bridge", async () => {
    const { h, browser } = await waiting();
    const other = await h.connect();
    await h.say(browser, "response", { step: 1, value: "first" });
    await h.say(other, "response", { step: 1, value: "second" });
    expect(h.bridge.map((m) => m.value)).toEqual(["first"]);
  });

  it("a bridge that lost its trust cannot name an ending, and the card still closes", async () => {
    const { h, browser } = await waiting();
    h.trusted.value = false;
    h.settle();
    expect(last(browser)).toMatchObject({ type: "cli_sign_in_settled", ending: "failed" });
    expect(last(browser)).not.toHaveProperty("account");
  });

  it("a bridge that lost its trust gets no value", async () => {
    const { h, browser } = await waiting();
    h.trusted.value = false;
    await h.say(browser, "response", { step: 1, value: SECRET });
    expect(h.bridge.map((m) => m.type)).toEqual(["cli_sign_in_refused"]);
    expect(last(browser)).toMatchObject({ ending: "failed" });
  });
});

describe("a browser that returns late (#X11)", () => {
  it.each([
    [14, true],
    [16, false],
  ])("after %i minutes: shown %s", async (minutes, shown) => {
    const { h } = await waiting();
    h.settle();
    vi.advanceTimersByTime(minutes * 60_000);
    const later = await h.connect();
    expect(signInFrames(later).map((f) => f.ending)).toEqual(shown ? ["signed_in"] : []);
  });

  it("sees nothing of the last sign-in while a new one prepares its first step", async () => {
    const { h, browser } = await waiting();
    h.settle({ ending: "expired" });
    const next = { type: "cli_sign_in_open", sessionId: "s1", requestId: "r2", subject: GCLOUD } as const;
    h.relay.handleBridgeMessage("s1", next);
    await h.say(browser, "able", { requestId: "r2" });
    const later = await h.connect();
    expect(signInFrames(later)).toEqual([]);
    h.relay.handleBridgeMessage("s1", { type: "cli_sign_in_step", sessionId: "s1", requestId: "r2", step: STEP });
    expect(last(later)).toMatchObject({ type: "cli_sign_in_step", requestId: "r2" });
  });

  it("shows nothing for a sign-in that never had a card", async () => {
    const h = harness();
    const browser = await h.connect();
    h.open();
    await h.say(browser, "able");
    h.settle({ ending: "failed", shown: false });
    expect(signInFrames(browser).map((f) => f.type)).toEqual(["cli_sign_in_open"]);
    expect(signInFrames(await h.connect())).toEqual([]);
  });
});

it("a pasted code is kept nowhere by a real server (#X7)", async () => {
  vi.useRealTimers();
  const logs: string[] = [];
  for (const k of ["log", "error", "warn", "info", "debug"] as const) vi.spyOn(console, k).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(" ")));
  const files = (dir: string): string[] =>
    fs.readdirSync(dir, { recursive: true, withFileTypes: true }).flatMap((e) => (e.isFile() ? [path.join(e.parentPath, e.name)] : []));
  const rig = await bootSudoRig();
  try {
    const ids = { sessionId: "s-cli", requestId: "r1" };
    const bridge = await rig.bridge("s-cli");
    expect(bridge.of("dashboard_identity")[0]?.features).toContain("cli-sign-in");
    const browser = await rig.browser("s-cli");
    bridge.send({ type: "cli_sign_in_open", ...ids, subject: GCLOUD });
    await browser.waitFor((f) => f.type === "cli_sign_in_open");
    browser.send({ type: "cli_sign_in_able", ...ids });
    await bridge.waitFor((f) => f.type === "cli_sign_in_ready");
    bridge.send({ type: "cli_sign_in_step", ...ids, step: STEP });
    await browser.waitFor((f) => f.type === "cli_sign_in_step");
    browser.send({ type: "cli_sign_in_response", ...ids, step: 1, value: SECRET });
    expect(await bridge.waitFor((f) => f.type === "cli_sign_in_response")).toMatchObject({ value: SECRET });
    bridge.send({ type: "cli_sign_in_settled", ...ids, subject: GCLOUD, ending: "signed_in", shown: true });
    const later = await rig.browser("s-cli");
    await later.waitFor((f) => f.type === "cli_sign_in_settled");
    rig.server.flush();
    const questions = await rig.server.inject({ method: "GET", url: "/api/questions" });
    const kept = JSON.stringify([rig.server.eventStore.getEvents("s-cli", 1), rig.server.sessionManager.listAll(), questions.body, browser.frames, later.frames, logs]);
    expect(kept).not.toContain("SECRET");
  } finally {
    await rig.dispose();
  }
  expect(files(os.homedir()).filter((f) => fs.existsSync(f) && fs.readFileSync(f).includes(SECRET))).toEqual([]);
  expect(logs.filter((l) => l.startsWith("[cli-sign-in]")).every((l) => /^\[cli-sign-in\] [a-z-]+( (cause|ending)=[a-z_-]+)? request=\w+( tool=[a-z-]+)?$/.test(l))).toBe(true);
}, 30_000);

it("a waiting sign-in counts like a question on the session card, until it ends", async () => {
  vi.useRealTimers();
  const rig = await bootSudoRig();
  try {
    const ids = { sessionId: "s-wait", requestId: "r1" };
    const bridge = await rig.bridge("s-wait");
    const browser = await rig.browser("s-wait");
    const tool = () => rig.server.sessionManager.get("s-wait")?.currentTool;
    const data = { toolCallId: "t1", toolName: "cli_sign_in", args: { tool: "gcloud" } };
    bridge.send({ type: "event_forward", sessionId: "s-wait", event: { eventType: "tool_execution_start", timestamp: Date.now(), data } });
    await vi.waitFor(() => expect(tool()).toBe("cli_sign_in"));
    bridge.send({ type: "cli_sign_in_open", ...ids, subject: GCLOUD });
    await browser.waitFor((f) => f.type === "cli_sign_in_open");
    expect(tool()).toBe("cli_sign_in"); // nothing to answer yet
    browser.send({ type: "cli_sign_in_able", ...ids });
    await bridge.waitFor((f) => f.type === "cli_sign_in_ready");
    bridge.send({ type: "cli_sign_in_step", ...ids, step: STEP });
    await browser.waitFor((f) => f.type === "session_updated" && f.updates?.currentTool === "ask_user");
    // A reconnect replays the session's events; the waiting sign-in must still show afterwards.
    bridge.send({ type: "session_register", sessionId: "s-wait", cwd: rig.tmp, source: "cli" });
    bridge.send({ type: "event_forward", sessionId: "s-wait", event: { eventType: "tool_execution_start", timestamp: Date.now(), data } });
    bridge.send({ type: "replay_complete", sessionId: "s-wait" });
    bridge.send({ type: "cli_sign_in_open", ...ids, subject: GCLOUD, resumed: true });
    bridge.send({ type: "cli_sign_in_step", ...ids, step: { ...STEP, remainingMs: 1_000 } });
    await browser.waitFor((f) => f.type === "cli_sign_in_step" && f.step.remainingMs <= 1_000);
    await vi.waitFor(() => expect(tool()).toBe("ask_user"));
    bridge.send({ type: "cli_sign_in_settled", ...ids, subject: GCLOUD, ending: "cancelled", shown: true });
    await vi.waitFor(() => expect(tool()).toBe("cli_sign_in"));
  } finally {
    await rig.dispose();
  }
}, 30_000);
