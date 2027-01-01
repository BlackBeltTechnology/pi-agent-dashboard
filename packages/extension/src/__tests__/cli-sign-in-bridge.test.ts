import { CLI_SIGN_IN_FEATURE } from "@blackbelt-technology/pi-dashboard-shared/cli-sign-in.js";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { createCliSignInLink } from "../cli-sign-in/bridge-link.js";
import { registerCliSignInTool } from "../cli-sign-in/tool.js";
import { alive, type SignInKit, signInKit } from "./helpers/cli-sign-in-kit.js";

// The bridge's side of a sign-in against a recorded server link. See change: add-mid-turn-tool-oauth (D4, D7).
type Sent = Record<string, any> & { type: string };

function link(kit: SignInKit) {
  const sent: Sent[] = [];
  const logs: string[] = [];
  const server = { connected: true, answers: "ready" as "ready" | "refused" | "silent" };
  const l = createCliSignInLink({
    send: (m) => {
      if (!server.connected) return false;
      sent.push(m);
      if (m.type === "cli_sign_in_open" && !m.resumed && server.answers !== "silent") queueMicrotask(() => reply(server.answers));
      return true;
    },
    sessionId: () => "s1",
    projectDir: () => kit.project,
    log: (line) => logs.push(line),
    runner: { home: kit.home, env: kit.env, recordDir: kit.records, rclonePort: kit.rclonePort, loginShell: () => null },
  });
  onTestFinished(() => l.shutdown()); // also after a failed assertion
  const requestId = (): string => sent.findLast((m) => m.type === "cli_sign_in_open")?.requestId;
  const reply = (type: string, extra = {}): boolean => l.onServerMessage({ type: `cli_sign_in_${type}`, sessionId: "s1", requestId: requestId(), ...extra });
  const identity = (features: string[] = [CLI_SIGN_IN_FEATURE]): boolean => l.onServerMessage({ type: "dashboard_identity", features });
  return {
    ...l,
    sent,
    logs,
    server,
    reply,
    identity,
    steps: () => sent.filter((m) => m.type === "cli_sign_in_step"),
    step: (n: number) => vi.waitFor(() => expect(sent.filter((m) => m.type === "cli_sign_in_step").length).toBeGreaterThanOrEqual(n), { timeout: 15_000 }),
    settled: () => sent.filter((m) => m.type === "cli_sign_in_settled"),
  };
}

afterEach(() => vi.useRealTimers());

describe("an older server (#E13)", () => {
  it.each([[undefined], [["sudo-credential"]]])("features %j: unanswerable at once, nothing sent or started", async (features) => {
    const kit = await signInKit();
    const l = link(kit);
    if (features) expect(l.identity(features)).toBe(false); // other handlers need the identity too
    expect((await l.signIn({ tool: "gh" })).outcome).toBe("unanswerable");
    expect(l.sent).toEqual([]);
    expect(kit.calls()).toEqual([]);
  });
});

it("asks, shows the step, passes the code on and reports the ending", async () => {
  const kit = await signInKit();
  const l = link(kit);
  l.identity();
  const result = l.signIn({ tool: "gcloud" }, undefined, "call-1");
  await l.step(1);
  expect((await l.signIn({ tool: "npm" })).outcome).toBe("in_progress"); // one per session
  expect(l.reply("response", { step: 1, value: "4/good" })).toBe(true);
  expect(await result).toMatchObject({ outcome: "signed_in", account: "dana@northwind.dev", computer: expect.any(String) });
  expect(l.sent.map((m) => m.type)).toEqual(["cli_sign_in_open", "cli_sign_in_step", "cli_sign_in_settled"]);
  expect(l.settled()[0]).toMatchObject({ ending: "signed_in", account: "dana@northwind.dev", shown: true, subject: { callId: "call-1" } });
  expect(l.sent[0]?.subject).toMatchObject({ tool: "gcloud", callId: "call-1" });
});

it("refused by the server: unanswerable, and no login starts", async () => {
  const kit = await signInKit();
  const l = link(kit);
  l.server.answers = "refused";
  l.identity();
  expect((await l.signIn({ tool: "gh" })).outcome).toBe("unanswerable");
  expect(kit.logins()).toEqual([]);
});

it("ignores answers for another request or session", async () => {
  const kit = await signInKit();
  const l = link(kit);
  l.identity();
  const result = l.signIn({ tool: "gcloud" });
  await l.step(1);
  l.onServerMessage({ type: "cli_sign_in_cancel", sessionId: "s1", requestId: "other" });
  l.onServerMessage({ type: "cli_sign_in_cancel", sessionId: "s2", requestId: l.sent[0]?.requestId });
  l.reply("response", { step: 1, value: "4/good" });
  expect((await result).outcome).toBe("signed_in");
});

describe("endings from outside", () => {
  it("Cancel, and an aborted turn", async () => {
    const kit = await signInKit();
    const l = link(kit);
    l.identity();
    const cancelled = l.signIn({ tool: "gh" });
    await l.step(1);
    l.reply("cancel");
    expect((await cancelled).outcome).toBe("cancelled");

    const turn = new AbortController();
    const aborted = l.signIn({ tool: "gh" }, turn.signal);
    await l.step(2);
    turn.abort();
    expect((await aborted).outcome).toBe("aborted");
    expect(l.settled().map((m) => m.ending)).toEqual(["cancelled", "cancelled"]);
  });

  it("session shutdown waits until the login is stopped", async () => {
    const kit = await signInKit();
    const l = link(kit);
    l.identity();
    const result = l.signIn({ tool: "gh" });
    await l.step(1);
    await l.shutdown();
    expect(alive(kit.logins()[0]?.pid as number)).toBe(false);
    expect((await result).outcome).toBe("aborted");
  });
});

describe("the server goes away (#X1, #X8)", () => {
  it("for less than 60 s: the same login goes on, and its step is sent again", async () => {
    const kit = await signInKit();
    const l = link(kit);
    l.identity();
    const result = l.signIn({ tool: "gh" });
    await l.step(1);
    l.server.connected = false;
    l.onClose();
    l.server.connected = true;
    l.identity();
    expect(l.sent.slice(2)).toMatchObject([{ type: "cli_sign_in_open", resumed: true }, { type: "cli_sign_in_step", step: { step: 1, kind: "code" } }]);
    kit.approve("gh");
    expect((await result).outcome).toBe("signed_in");
  });

  it("before the first step, and comes back: the login lives on and its step is shown", async () => {
    const kit = await signInKit();
    kit.setState({ stepDelayMs: 1_500 });
    const l = link(kit);
    l.identity();
    const result = l.signIn({ tool: "gh" });
    await vi.waitFor(() => expect(kit.logins()).toHaveLength(1), { timeout: 15_000 });
    expect(l.steps()).toEqual([]);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    l.onClose();
    l.identity();
    vi.advanceTimersByTime(61_000);
    vi.useRealTimers();
    expect(l.sent.at(-1)).toMatchObject({ type: "cli_sign_in_open", resumed: true });
    await l.step(1);
    kit.approve("gh");
    expect((await result).outcome).toBe("signed_in");
  });

  it("before anybody was asked: the reconnect does not skip the question", async () => {
    const kit = await signInKit();
    const l = link(kit);
    l.server.answers = "refused";
    l.identity();
    const result = l.signIn({ tool: "gh" });
    l.onClose();
    l.identity();
    expect(l.sent).toEqual([]);
    expect((await result).outcome).toBe("unanswerable");
    expect(l.sent.filter((m) => m.type === "cli_sign_in_open")).toMatchObject([{ requestId: expect.any(String) }]);
    expect(l.sent.some((m) => m.resumed)).toBe(false);
    expect(kit.logins()).toEqual([]);
  });

  it("for 60 s: the login is stopped", async () => {
    const kit = await signInKit();
    const l = link(kit);
    l.identity();
    const result = l.signIn({ tool: "gh" });
    await l.step(1);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    l.server.connected = false;
    l.onClose();
    vi.advanceTimersByTime(59_999);
    expect(alive(kit.logins()[0]?.pid as number)).toBe(true);
    vi.advanceTimersByTime(1);
    vi.useRealTimers();
    expect((await result).outcome).toBe("failed");
    expect(alive(kit.logins()[0]?.pid as number)).toBe(false);
  });

  it("while the sign-in ends: the ending arrives after the reconnect", async () => {
    const kit = await signInKit();
    const l = link(kit);
    l.identity();
    const result = l.signIn({ tool: "gh" });
    await l.step(1);
    l.server.connected = false;
    l.onClose();
    kit.approve("gh");
    await result;
    expect(l.settled()).toEqual([]);
    l.server.connected = true;
    l.identity();
    l.identity();
    expect(l.settled()).toMatchObject([{ ending: "signed_in", shown: true }]);
  });
});

it("an ending that could not be sent after one reconnect is sent after the next", async () => {
  const kit = await signInKit();
  const l = link(kit);
  l.identity();
  const result = l.signIn({ tool: "gh" });
  await l.step(1);
  l.server.connected = false;
  l.onClose();
  kit.approve("gh");
  await result;
  l.identity(); // the socket is gone again already
  l.server.connected = true;
  l.identity();
  expect(l.settled()).toMatchObject([{ ending: "signed_in" }]);
});

it("a sign-in that breaks before its first check frees the session for the next one", async () => {
  const kit = await signInKit();
  const broken = { ...kit.env };
  const l = link({ ...kit, env: broken } as SignInKit);
  l.identity();
  const tmp = process.env.TMPDIR;
  process.env.TMPDIR = `${kit.root}/missing`;
  try {
    expect((await l.signIn({ tool: "gh" })).outcome).toBe("failed");
  } finally {
    if (tmp === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = tmp;
  }
  const next = l.signIn({ tool: "gh" });
  await l.step(1);
  l.reply("cancel");
  expect(await next).toMatchObject({ outcome: "cancelled", shown: true });
});

it("logs event, request, tool, outcome and duration only (#X6)", async () => {
  const kit = await signInKit();
  kit.setState({ mode: { gcloud: "prints-token" } });
  const l = link(kit);
  l.identity();
  const result = l.signIn({ tool: "gcloud" });
  await l.step(1);
  l.reply("response", { step: 1, value: "4/good-SECRET-CODE" });
  const all = JSON.stringify([await result, l.sent, l.logs]);
  expect(all).not.toContain("SECRET");
  expect(l.logs).toEqual([
    expect.stringMatching(/^\[cli-sign-in\] started request=[0-9a-f]{32} tool=gcloud$/),
    expect.stringMatching(/^\[cli-sign-in\] ended request=[0-9a-f]{32} tool=gcloud outcome=signed_in durationMs=\d+$/),
  ]);
});

describe("the agent's tool", () => {
  const register = (signIn: any) => {
    const tools: any[] = [];
    registerCliSignInTool({ registerTool: (t: any) => tools.push(t) } as never, { signIn });
    return tools[0];
  };

  it("is registered, offers the supported tools only and replaces a login in the shell", () => {
    const tool = register(vi.fn());
    expect(tool.name).toBe("cli_sign_in");
    expect(tool.parameters.properties.tool.anyOf.map((o: { const: string }) => o.const)).toEqual(["gh", "gcloud", "gcloud-adc", "npm", "rclone", "wrangler"]);
    expect(tool.promptGuidelines.join(" ")).toContain("NEVER run a login of these tools in the shell");
  });

  it("refuses other tools before anything starts, and returns the outcome with what to do next", async () => {
    const signIn = vi.fn(async () => ({ outcome: "signed_in", account: "dana-k", computer: "studio-mac" }));
    const tool = register(signIn);
    for (const params of [{ tool: "aws" }, { tool: "gh; rm" }, { tool: "gh", scopes: ["admin:everything"] }]) {
      expect((await tool.execute("c1", params)).details.outcome).toBe("refused");
    }
    expect(signIn).not.toHaveBeenCalled();
    const { content } = await tool.execute("c1", { tool: "gh" });
    expect(signIn).toHaveBeenCalledWith({ tool: "gh" }, undefined, "c1");
    expect(JSON.parse(content[0].text)).toEqual({ outcome: "signed_in", account: "dana-k", computer: "studio-mac", message: expect.stringContaining("Continue") });
  });
});
