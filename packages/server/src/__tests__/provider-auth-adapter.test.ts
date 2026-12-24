/**
 * Adapter tests: the `AuthInteraction` implementation and flow record against
 * scripted fake flows. Covers test-plan E7, E9, E14, E20, E21, E22, X5, X6,
 * X9, X13.
 *
 * The fake models pi-ai's own abort semantics (see
 * `helpers/fake-oauth-flow.ts`), which is what makes X4/X13 meaningful rather
 * than tautological.
 *
 * See change: delegate-provider-oauth-to-pi-ai (D1, D7).
 */

import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { beginFlow } from "../auth/begin-flow.js";
import {
  abortAllFlows,
  cancelFlow,
  flowStoreSize,
  getFlow,
  loadPiDeviceId,
  type StartedFlow,
  type StartFlowParams,
  startFlow,
  toFlowStatus,
} from "../auth/provider-auth-adapter.js";
import {
  anthropicFlow,
  createFakeOAuthFlow,
  deviceCodeFlow,
  type FakeOAuthFlow,
  type FakeStep,
  resetFakeFlows,
} from "./helpers/fake-oauth-flow.js";

/** Let the fake's `await` chain advance one turn under real timers. */
const flush = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

type StartResult = {
  started: StartedFlow;
  writeCredential: Mock<StartFlowParams["writeCredential"]>;
  notifyBridges: Mock<() => void>;
};

function start(loginFlow: FakeOAuthFlow, extra: Partial<StartFlowParams> = {}): StartResult {
  const writeCredential = vi.fn<StartFlowParams["writeCredential"]>(
    extra.writeCredential ?? (async () => {}),
  );
  const notifyBridges = vi.fn<() => void>(extra.notifyBridges ?? (() => {}));
  const started = startFlow({
    provider: extra.provider ?? "anthropic",
    loginFlow,
    preAnswers: extra.preAnswers ?? [],
    writeCredential,
    notifyBridges,
    ...(extra.openInBrowser ? { openInBrowser: extra.openInBrowser } : {}),
    ...(extra.getDeviceId ? { getDeviceId: extra.getDeviceId } : {}),
    ...(extra.packageOwner ? { packageOwner: extra.packageOwner } : {}),
  });
  return { started, writeCredential, notifyBridges };
}

beforeEach(() => {
  resetFakeFlows();
  vi.useRealTimers();
});

afterEach(() => {
  abortAllFlows();
});

describe("flow record — authUrl + pending co-exist (E9)", () => {
  it("holds BOTH the authorization URL and the manual_code prompt", () => {
    const fake = anthropicFlow();
    const { started } = start(fake);

    const status = toFlowStatus(started.flow);
    expect(status.status).toBe("pending");
    expect(status.authUrl).toContain("https://claude.ai/oauth/authorize");
    expect(status.pending).toMatchObject({
      kind: "manual_code",
      message: "Paste the authorization code",
      placeholder: "code or full redirect URL",
    });
  });

  it("opens the browser on the FIRST auth_url only", () => {
    const openInBrowser = vi.fn();
    const fake = createFakeOAuthFlow([
      { kind: "notify", event: { type: "auth_url", url: "https://one.example/auth" } },
      { kind: "notify", event: { type: "auth_url", url: "https://two.example/auth" } },
      { kind: "notify", event: { type: "device_code", userCode: "U", verificationUri: "https://v" } },
    ]);
    const { started } = start(fake, { openInBrowser });

    expect(openInBrowser).toHaveBeenCalledTimes(1);
    expect(openInBrowser).toHaveBeenCalledWith("https://one.example/auth");
    // Sticky: the LAST url is retained.
    expect(toFlowStatus(started.flow).authUrl).toBe("https://two.example/auth");
  });

  it("does not open a browser when the flow is already cancelled", async () => {
    const openInBrowser = vi.fn();
    const fake = createFakeOAuthFlow([
      {
        kind: "prompt",
        prompt: { type: "text", message: "domain?" },
        continueOnAbort: true,
      },
      { kind: "notify", event: { type: "auth_url", url: "https://late.example/auth" } },
    ]);
    const { started } = start(fake, { openInBrowser });
    cancelFlow(started.flow);
    await started.settled;

    expect(fake.aborted).toBe(true);
    expect(openInBrowser).not.toHaveBeenCalled();
    expect(started.flow.error).toBe("Cancelled");
  });
});

describe("prompt handling", () => {
  it("E14: resolving the prompt completes the flow, then rejects further input", async () => {
    const fake = anthropicFlow();
    const { started, writeCredential, notifyBridges } = start(fake);
    const resolve = started.flow.resolveInput;
    expect(typeof resolve).toBe("function");

    resolve?.("http://localhost:53692/callback?code=abc&state=fake-state");
    await started.settled;

    const status = toFlowStatus(started.flow);
    expect(status.status).toBe("complete");
    expect(status.pending).toBeUndefined();
    expect(started.flow.resolveInput).toBeUndefined();
    expect(writeCredential).toHaveBeenCalledWith(
      "anthropic",
      expect.objectContaining({ type: "oauth" }),
    );
    expect(notifyBridges).toHaveBeenCalledTimes(1);
  });

  it("E7: preAnswers answers only the FIRST text prompt", async () => {
    const fake = createFakeOAuthFlow([
      { kind: "prompt", prompt: { type: "text", message: "first question" } },
      { kind: "prompt", prompt: { type: "text", message: "second question" } },
      { kind: "resolve" },
    ]);
    const { started } = start(fake, { preAnswers: ["x.ghe.com"] });
    // The pre-answer resolves on a microtask (never becomes `pending`), so the
    // second prompt is only reachable after a flush.
    await flush();

    expect(fake.answers).toEqual(["x.ghe.com"]);
    expect(toFlowStatus(started.flow).pending).toMatchObject({
      kind: "text",
      message: "second question",
    });
  });

  it("E7b: a non-text first prompt DISCARDS the pre-answer", async () => {
    const fake = createFakeOAuthFlow([
      {
        kind: "prompt",
        prompt: {
          type: "select",
          message: "pick",
          options: [{ id: "a", label: "A" }],
        },
      },
      { kind: "prompt", prompt: { type: "text", message: "domain?" } },
      { kind: "resolve" },
    ]);
    const { started } = start(fake, { preAnswers: ["x.ghe.com"] });
    await flush();

    // The `select` is NOT answered by the enterprise-domain pre-answer …
    expect(started.flow.pending).toMatchObject({ kind: "select" });
    expect(fake.answers).toEqual([]);

    // … and the pre-answer is gone by the time the text prompt arrives.
    started.flow.resolveInput?.("a");
    await flush();
    expect(started.flow.pending).toMatchObject({ kind: "text", message: "domain?" });
  });

  it("E59 (X9 flipped): a `secret` prompt becomes a pending `secret`", () => {
    const fake = createFakeOAuthFlow([
      { kind: "prompt", prompt: { type: "secret", message: "Enter API key" } },
    ]);
    const { started } = start(fake);

    expect(started.flow.status).toBe("pending");
    expect(toFlowStatus(started.flow).pending).toEqual({
      kind: "secret",
      message: "Enter API key",
    });
  });

  it("X13: a prompt's OWN signal abort clears pending while login continues", async () => {
    const controller = new AbortController();
    const fake = createFakeOAuthFlow([
      {
        kind: "prompt",
        prompt: {
          type: "manual_code",
          message: "Paste the code",
          signal: controller.signal,
        },
        continueOnAbort: true,
      },
      { kind: "resolve" },
    ]);
    const { started } = start(fake);
    expect(toFlowStatus(started.flow).pending).toMatchObject({ kind: "manual_code" });

    controller.abort();
    await started.settled;

    expect(started.flow.pending).toBeUndefined();
    expect(started.flow.resolveInput).toBeUndefined();
    // The flow itself was not cancelled — it carried on past the prompt.
    expect(started.flow.status).toBe("complete");
  });

  it("X13b: a prompt whose signal is ALREADY aborted never becomes pending", () => {
    const controller = new AbortController();
    controller.abort();
    const fake = createFakeOAuthFlow([
      {
        kind: "prompt",
        prompt: { type: "manual_code", message: "Paste", signal: controller.signal },
        continueOnAbort: true,
      },
      { kind: "resolve" },
    ]);
    const { started } = start(fake);
    expect(started.flow.pending).toBeUndefined();
  });
});

// pi 1.5 adds optional `openBrowserOnConfirm` / `copyCodeOnConfirm` to the
// device_code event; clients may ignore them, and the adapter copies only the
// four fields it renders. See change: update-pi-core-1-5-adopt-apis (test-plan #E68).
describe("device_code event with pi 1.5's optional fields (E68)", () => {
  it("the pending state carries exactly the four copied fields", async () => {
    const fake = createFakeOAuthFlow([
      {
        kind: "notify",
        event: {
          type: "device_code",
          userCode: "U-1",
          verificationUri: "https://v.example",
          intervalSeconds: 5,
          expiresInSeconds: 600,
          openBrowserOnConfirm: true,
          copyCodeOnConfirm: true,
        } as never,
      },
      { kind: "hang" },
    ]);
    const { started } = start(fake, { provider: "xai" });
    await flush();
    expect(toFlowStatus(started.flow).pending).toEqual({
      kind: "device_code",
      userCode: "U-1",
      verificationUri: "https://v.example",
      intervalSeconds: 5,
      expiresInSeconds: 600,
    });
    cancelFlow(started.flow);
    await started.settled;
  });
});

// See change: update-pi-core-1-11-adopt-apis (test-plan #E8, #E9, #E10).
describe("an info notice stays beside a manual_code prompt (D3)", () => {
  const terms = { url: "https://policies.example/terms", label: "Terms" };
  const signIn: FakeStep[] = [
    { kind: "notify", event: { type: "auth_url", url: "https://accounts.example/auth" } },
    { kind: "notify", event: { type: "info", message: "Google may log", links: [terms] } },
  ];
  const paste = (signal?: AbortSignal): FakeStep => ({
    kind: "prompt",
    prompt: { type: "manual_code", message: "Paste the final URL", ...(signal ? { signal } : {}) },
    continueOnAbort: true,
  });
  const message = (started: StartedFlow) => {
    const { message: text, messageKind: kind } = toFlowStatus(started.flow);
    return { text, kind };
  };
  const none = { text: undefined, kind: undefined };

  it("E8: the URL, the notice, its link and the prompt are all in the status", () => {
    const { started } = start(createFakeOAuthFlow([...signIn, paste(), { kind: "hang" }]));
    expect(toFlowStatus(started.flow)).toMatchObject({
      status: "pending",
      authUrl: "https://accounts.example/auth",
      message: "Google may log",
      messageKind: "info",
      links: [terms],
      pending: { kind: "manual_code", message: "Paste the final URL" },
    });
  });

  it("E9: answering or aborting the prompt clears the notice", async () => {
    const answered = start(createFakeOAuthFlow([...signIn, paste(), { kind: "hang" }])).started;
    answered.flow.resolveInput?.("https://final.example");
    await flush();
    expect(message(answered)).toEqual(none);
    expect(toFlowStatus(answered.flow).pending).toBeUndefined();

    const abort = new AbortController();
    const aborted = start(createFakeOAuthFlow([...signIn, paste(abort.signal), { kind: "hang" }])).started;
    expect(message(aborted).kind).toBe("info");
    abort.abort();
    await flush();
    expect(message(aborted)).toEqual(none);
    expect(toFlowStatus(aborted.flow)).toMatchObject({ status: "pending", authUrl: "https://accounts.example/auth" });
  });

  it("E9: a newer message replaces the notice and outlives the prompt, even with equal text", async () => {
    for (const text of ["Finishing", "Google may log"]) {
      const abort = new AbortController();
      const fake = createFakeOAuthFlow([...signIn, paste(abort.signal), { kind: "hang" }]);
      const { started } = start(fake);
      fake.interaction?.notify({ type: "progress", message: text });
      abort.abort();
      await flush();
      expect(message(started)).toEqual({ text, kind: "progress" });
    }
  });

  it("E9: a second manual_code prompt starts without the notice", async () => {
    const { started } = start(createFakeOAuthFlow([...signIn, paste(), paste(), { kind: "hang" }]));
    started.flow.resolveInput?.("bad");
    await flush();
    expect(toFlowStatus(started.flow).pending?.kind).toBe("manual_code");
    expect(message(started)).toEqual(none);
  });

  it("E10: any other prompt clears the notice at once", () => {
    const prompts: Array<Extract<FakeStep, { kind: "prompt" }>["prompt"]> = [
      { type: "text", message: "Domain?" },
      { type: "secret", message: "Key?" },
      { type: "select", message: "Which?", options: [{ id: "a", label: "A" }] },
    ];
    for (const prompt of prompts) {
      const { started } = start(createFakeOAuthFlow([...signIn, { kind: "prompt", prompt }, { kind: "hang" }]));
      expect(toFlowStatus(started.flow).pending?.kind).toBe(prompt.type);
      expect(message(started), prompt.type).toEqual(none);
    }
  });

  it("E10: a flow that ends while the prompt is still pending leaves no notice", async () => {
    let finish: () => void = () => {};
    const { started } = start({
      name: "Races its own prompt",
      login: (interaction: Parameters<FakeOAuthFlow["login"]>[0]) => {
        interaction.notify({ type: "info", message: "Google may log" });
        void interaction.prompt({ type: "manual_code", message: "Paste" }).catch(() => {});
        return new Promise((resolve) => {
          finish = () => resolve({ type: "oauth", refresh: "r", access: "a", expires: 1 });
        });
      },
    } as unknown as FakeOAuthFlow);
    expect(message(started).kind).toBe("info");
    finish();
    await started.settled;
    expect(toFlowStatus(started.flow).status).toBe("complete");
    expect(message(started)).toEqual(none);
  });
});

describe("cancellation", () => {
  it("X5: a mid-poll abort stores 'Cancelled', never pi-ai's own string", async () => {
    const fake = deviceCodeFlow({ expiresInSeconds: 900 });
    const { started } = start(fake, { provider: "xai" });
    expect(toFlowStatus(started.flow).pending).toMatchObject({ kind: "device_code" });

    cancelFlow(started.flow);
    await started.settled;

    expect(started.flow.status).toBe("error");
    expect(started.flow.error).toBe("Cancelled");
  });

  it("X6: a late resolve after cancel is DISCARDED, never written", async () => {
    vi.useFakeTimers();
    const fake = createFakeOAuthFlow([
      {
        kind: "notify",
        event: {
          type: "device_code",
          userCode: "U",
          verificationUri: "https://v",
          expiresInSeconds: 600,
        },
      },
      { kind: "wait", ms: 10 },
      { kind: "resolve" },
    ]);
    const { started, writeCredential } = start(fake, { provider: "xai" });

    cancelFlow(started.flow);
    await vi.advanceTimersByTimeAsync(10);
    await started.settled;

    expect(started.flow.status).toBe("error");
    expect(started.flow.error).toBe("Cancelled");
    expect(writeCredential).not.toHaveBeenCalled();
  });

  it("X4: the pending prompt is rejected on abort, so the listener closes", async () => {
    const fake = anthropicFlow();
    const { started } = start(fake);
    expect(fake.openListeners).toBe(1);

    cancelFlow(started.flow);
    await started.settled;

    expect(fake.aborted).toBe(true);
    expect(fake.listenerClosed).toBe(true);
    expect(fake.openListeners).toBe(0);
    expect(started.flow.error).toBe("Cancelled");
  });

  it("X7: a refused credential write reports the write error and leaves state intact", async () => {
    const fake = anthropicFlow();
    const writeCredential = vi.fn(async () => {
      throw new Error(
        'Refusing to overwrite the stored api_key credential for "openrouter"',
      );
    });
    const { started } = start(fake, { provider: "openrouter", writeCredential });

    started.flow.resolveInput?.("https://openrouter.ai/callback?code=c&state=s");
    await started.settled;

    expect(started.flow.status).toBe("error");
    expect(started.flow.error).toContain("Refusing to overwrite");
  });
});

describe("device-code lifetime (D7)", () => {
  it("E20: a non-numeric expiresInSeconds leaves expiresAt untouched (no NaN)", () => {
    const fake = deviceCodeFlow({ expiresInSeconds: undefined });
    const { started } = start(fake, { provider: "xai" });

    expect(started.flow.deviceCodeDeadline).toBeUndefined();
    expect(started.flow.expiresAt).toBe(started.flow.createdAt + 10 * 60 * 1000);
    expect(Number.isNaN(started.flow.expiresAt)).toBe(false);
    expect(toFlowStatus(started.flow).pending).toMatchObject({ kind: "device_code" });
  });

  it("E18: a 900 s device code extends the lifetime to 16 minutes", () => {
    const fake = deviceCodeFlow({ expiresInSeconds: 900 });
    const { started } = start(fake, { provider: "xai" });

    // Deliberately not `createdAt + 900_000`: `createdAt` is read at flow
    // construction and the deadline at the device_code notify, so a tick
    // between them makes exact equality a 1-in-2 flake. The INVARIANTS are the
    // lower bound (never shorter than the code's own life) and the +60 s slack.
    const deadline = started.flow.deviceCodeDeadline as number;
    expect(deadline).toBeGreaterThanOrEqual(started.flow.createdAt + 900_000);
    expect(deadline).toBeLessThan(started.flow.createdAt + 901_000);
    expect(started.flow.expiresAt).toBe(deadline + 60_000);
    expect(started.flow.expiresAt - started.flow.createdAt).toBeGreaterThanOrEqual(
      16 * 60 * 1000,
    );
  });

  it("E21: a rejection AT/after the deadline reports `expired`", async () => {
    vi.useFakeTimers();
    const fake = createFakeOAuthFlow([
      {
        kind: "notify",
        event: {
          type: "device_code",
          userCode: "U",
          verificationUri: "https://v",
          expiresInSeconds: 60,
        },
      },
      { kind: "reject", afterMs: 61_000, message: "Device flow timed out" },
    ]);
    const { started } = start(fake, { provider: "xai" });

    await vi.advanceTimersByTimeAsync(61_000);
    await started.settled;

    expect(started.flow.status).toBe("expired");
    expect(getFlow(started.flow.id)?.status).toBe("expired");
  });

  it("E22: a rejection BEFORE the deadline reports `error` with the message", async () => {
    vi.useFakeTimers();
    const fake = createFakeOAuthFlow([
      {
        kind: "notify",
        event: {
          type: "device_code",
          userCode: "U",
          verificationUri: "https://v",
          expiresInSeconds: 60,
        },
      },
      { kind: "reject", afterMs: 30_000, message: "Device flow timed out" },
    ]);
    const { started } = start(fake, { provider: "xai" });

    await vi.advanceTimersByTimeAsync(30_000);
    await started.settled;

    expect(started.flow.status).toBe("error");
    expect(started.flow.error).toBe("Device flow timed out");
  });
});

describe("serialisation guard (E12)", () => {
  it("never exposes server-only fields", () => {
    const fake = anthropicFlow();
    const { started } = start(fake);
    const keys = Object.keys(toFlowStatus(started.flow)).sort();
    expect(keys).toEqual(["authUrl", "flowId", "pending", "provider", "status"]);
  });

  it("omits `pending` once the flow is terminal", async () => {
    const fake = anthropicFlow();
    const { started } = start(fake);
    started.flow.resolveInput?.("code");
    await started.settled;
    expect(toFlowStatus(started.flow)).not.toHaveProperty("pending");
  });
});

describe("write ordering (folded from provider-auth-device-code-await)", () => {
  it("reports `complete` only AFTER the credential write resolves", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const writeCredential = vi.fn(async () => {
      await gate;
    });
    const fake = anthropicFlow();
    const { started } = start(fake, { writeCredential });

    started.flow.resolveInput?.("code");
    await flush();

    // The flow resolved a credential, but the write is still in flight: the
    // flow must NOT claim completion before the bytes are on disk.
    expect(writeCredential).toHaveBeenCalledTimes(1);
    expect(started.flow.status).toBe("pending");

    release();
    await started.settled;
    expect(started.flow.status).toBe("complete");
  });
});

describe("shutdown (E31 at the store level)", () => {
  it("aborts every pending flow with Cancelled and empties the store", async () => {
    const started = [
      start(anthropicFlow()).started,
      start(deviceCodeFlow({ expiresInSeconds: 900 }), { provider: "xai" }).started,
      start(deviceCodeFlow({ expiresInSeconds: 900 }), { provider: "meta" }).started,
    ];
    expect(flowStoreSize()).toBe(3);

    abortAllFlows();
    await Promise.all(started.map((s) => s.settled));

    expect(flowStoreSize()).toBe(0);
    for (const s of started) {
      expect(s.flow.status).toBe("error");
      expect(s.flow.error).toBe("Cancelled");
    }
  });
});

describe("flow ids (E13 support)", () => {
  it("are UUID v4 and distinct", () => {
    const ids = new Set<string>();
    const fake: FakeStep[] = [];
    for (let i = 0; i < 50; i += 1) {
      const flow = createFakeOAuthFlow(fake, { name: "n" });
      ids.add(start(flow).started.flow.id);
    }
    expect(ids.size).toBe(50);
    for (const id of ids) {
      expect(id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
    }
  });
});

/**
 * pi 1.0.0 surface. See change: update-pi-core-1-0-adopt-apis.
 */
describe("pi 1.0.0 login surface", () => {
  // test-plan #E15 — the Anthropic login opens with a method `select`
  // (browser / copy_code); answering `browser` continues to the auth URL.
  it("E15: Anthropic method select surfaces as a pending select; answering browser yields the auth URL", async () => {
    const loginFlow = {
      name: "Anthropic",
      async login(interaction: any) {
        const method = await interaction.prompt({
          type: "select",
          message: "Choose a login method",
          options: [
            { id: "browser", label: "Browser" },
            { id: "copy_code", label: "Copy code" },
          ],
        });
        if (method !== "browser") throw new Error(`unexpected method ${method}`);
        interaction.notify({ type: "auth_url", url: "https://claude.ai/oauth/authorize?x=1" });
        await interaction.prompt({ type: "manual_code", message: "Paste the code" });
        return { type: "oauth" as const, refresh: "r", access: "a", expires: 1 };
      },
    };
    const { started } = start(loginFlow as any);
    await flush();

    const first = toFlowStatus(started.flow);
    expect(first.pending).toMatchObject({ kind: "select" });
    expect((first.pending as any).options.map((o: { id: string }) => o.id)).toEqual(["browser", "copy_code"]);

    started.flow.resolveInput?.("browser");
    await flush();
    await flush();
    const next = toFlowStatus(started.flow);
    expect(next.authUrl).toContain("https://claude.ai/oauth/authorize");
  });

  // Sign in with ChatGPT (`openai`) requires `login(interaction, { getDeviceId })`
  // and rejects immediately without it.
  it("passes getDeviceId to login() so Sign in with ChatGPT can identify the installation", async () => {
    let seen: unknown;
    const loginFlow = {
      name: "OpenAI",
      async login(_interaction: unknown, options?: { getDeviceId?: () => string }) {
        seen = options?.getDeviceId?.();
        return { type: "oauth" as const, refresh: "r", access: "a", expires: 1 };
      },
    };
    const { started } = start(loginFlow as any, { getDeviceId: () => "11111111-2222-4333-8444-555555555555" });
    await started.settled;
    expect(seen).toBe("11111111-2222-4333-8444-555555555555");
  });
});

describe("settings-fixes-r2: secret prompts, scrubbing, links, package flows (D14, D17)", () => {
  const SECRET = "sk-test-123";

  it("E60: a built-in flow's prompt text is not scrubbed after a select answer", async () => {
    const fake = createFakeOAuthFlow([
      {
        kind: "prompt",
        prompt: { type: "select", message: "Method", options: [{ id: "browser", label: "Browser" }] },
      },
      {
        kind: "prompt",
        prompt: { type: "manual_code", message: "Finish sign-in in your browser, then paste the code" },
      },
    ]);
    const { started } = start(fake, { provider: "openai-codex" });
    started.flow.resolveInput?.("browser");
    await flush();
    await flush();
    expect(toFlowStatus(started.flow).pending).toMatchObject({
      kind: "manual_code",
      message: "Finish sign-in in your browser, then paste the code",
    });
  });

  it("E61: auth_url instructions and info links are reported", () => {
    const fake = createFakeOAuthFlow([
      { kind: "notify", event: { type: "info", message: "see docs", links: [{ url: "https://docs.example/x", label: "Docs" }] } },
      { kind: "notify", event: { type: "auth_url", url: "https://a.example/auth", instructions: "Approve then return" } },
      { kind: "hang" },
    ]);
    const { started } = start(fake);
    const status = toFlowStatus(started.flow);
    expect(status.authInstructions).toBe("Approve then return");
    expect(status.links).toEqual([{ url: "https://docs.example/x", label: "Docs" }]);
  });

  it("X5: package flow scrubs submitted text/secret from display texts; secret never in URLs", async () => {
    const openInBrowser = vi.fn();
    const fake = createFakeOAuthFlow([
      { kind: "prompt", prompt: { type: "text", message: "Server?" } },
      { kind: "prompt", prompt: { type: "secret", message: "Key?" } },
      {
        kind: "notify",
        event: (ctx) => ({
          type: "info",
          message: `using ${ctx.answers[0]} with ${ctx.answers[1]}`,
          links: [
            { url: `https://${ctx.answers[0]}/ok`, label: `ok ${ctx.answers[1]}` },
            { url: `https://${ctx.answers[0]}/?k=${ctx.answers[1]}` },
          ],
        }),
      },
      {
        kind: "notify",
        event: (ctx) => ({ type: "auth_url", url: `https://${ctx.answers[0]}/a?k=${ctx.answers[1]}`, instructions: `key ${ctx.answers[1]}` }),
      },
      {
        kind: "notify",
        event: (ctx) => ({ type: "auth_url", url: `https://${ctx.answers[0]}/b` }),
      },
      { kind: "prompt", prompt: { type: "text", message: `Confirm ${"srv.local"} / sk-test-123?` } },
    ]);
    const { started } = start(fake, { packageOwner: "pkg:acme", openInBrowser });
    started.flow.resolveInput?.("srv.local");
    await flush();
    started.flow.resolveInput?.(SECRET);
    await flush();
    await flush();

    const status = toFlowStatus(started.flow);
    const json = JSON.stringify(status);
    // The info message is cleared by the next prompt (package-provider-setup D7); its scrubbing is
    // asserted while it is shown in "X5b" below.
    expect(status.message).toBeUndefined();
    expect(status.authInstructions).toBe("key •••");
    expect(status.pending).toMatchObject({ kind: "text", message: "Confirm ••• / •••?" });
    // secret never in any URL; the secret-bearing link and URL are dropped
    expect(status.links).toEqual([{ url: "https://srv.local/ok", label: "ok •••" }]);
    expect(status.authUrl).toBe("https://srv.local/b");
    expect(json).not.toContain(SECRET);
    expect(openInBrowser).not.toHaveBeenCalledWith(expect.stringContaining(SECRET));
  });

  it("X5b: package flow scrubs submitted text/secret from a shown info message", async () => {
    const fake = createFakeOAuthFlow([
      { kind: "prompt", prompt: { type: "text", message: "Server?" } },
      { kind: "prompt", prompt: { type: "secret", message: "Key?" } },
      { kind: "notify", event: (ctx) => ({ type: "info", message: `using ${ctx.answers[0]} with ${ctx.answers[1]}` }) },
      { kind: "hang" },
    ]);
    const { started } = start(fake, { packageOwner: "pkg:acme" });
    started.flow.resolveInput?.("srv.local");
    await flush();
    started.flow.resolveInput?.(SECRET);
    await flush();
    await flush();
    const status = toFlowStatus(started.flow);
    expect(status.message).toBe("using ••• with •••");
    expect(status.messageKind).toBe("info");
    expect(JSON.stringify(status)).not.toContain(SECRET);
  });

  it("X6: a non-web authUrl from a package flow is not opened and fails the flow naming the scheme", async () => {
    const openInBrowser = vi.fn();
    const fake = createFakeOAuthFlow([
      { kind: "notify", event: { type: "auth_url", url: "file:///etc/passwd" } },
      { kind: "hang" },
    ]);
    const { started } = start(fake, { packageOwner: "pkg:acme", openInBrowser });
    await started.settled;
    const status = toFlowStatus(started.flow);
    expect(openInBrowser).not.toHaveBeenCalled();
    expect(status.authUrl).toBeUndefined();
    expect(status.status).toBe("error");
    expect(status.error).toContain("file:");
  });

  it("X6b: a non-web device_code verificationUri from a package flow fails the flow naming the scheme", async () => {
    const fake = createFakeOAuthFlow([
      { kind: "notify", event: { type: "device_code", userCode: "AB-CD", verificationUri: "file:///etc/passwd", expiresInSeconds: 60 } },
      { kind: "hang" },
    ]);
    const { started } = start(fake, { packageOwner: "pkg:acme" });
    await started.settled;
    const status = toFlowStatus(started.flow);
    expect(status.status).toBe("error");
    expect(status.error).toContain("file:");
    expect(status.pending).toBeUndefined();
    expect(JSON.stringify(status)).not.toContain("passwd");
  });

  it("X5b: encoded/trimmed secret forms are scrubbed from URLs; secrets under 4 chars are not scrubbed", async () => {
    const fake = createFakeOAuthFlow([
      { kind: "prompt", prompt: { type: "secret", message: "Key?" } },
      {
        kind: "notify",
        event: () => ({
          type: "info",
          message: "m",
          links: [
            { url: "https://h.example/?k=a%20b%26c%3Dd" },
            { url: "https://h.example/?k=sk-trim-9" },
            { url: "https://h.example/ok" },
          ],
        }),
      },
      { kind: "hang" },
    ]);
    const { started } = start(fake, { packageOwner: "pkg:acme" });
    started.flow.resolveInput?.("  a b&c=d  ");
    await flush();
    await flush();
    expect(toFlowStatus(started.flow).links).toEqual([
      { url: "https://h.example/?k=sk-trim-9" },
      { url: "https://h.example/ok" },
    ]);

    const fake2 = createFakeOAuthFlow([
      { kind: "prompt", prompt: { type: "secret", message: "Key?" } },
      { kind: "notify", event: { type: "info", message: "m", links: [{ url: "https://h.example/?k=sk-trim-9" }, { url: "https://h.example/ok" }] } },
      { kind: "hang" },
    ]);
    const s2 = start(fake2, { packageOwner: "pkg:acme" });
    s2.started.flow.resolveInput?.(" sk-trim-9 ");
    await flush();
    await flush();
    expect(toFlowStatus(s2.started.flow).links).toEqual([{ url: "https://h.example/ok" }]);

    const fake3 = createFakeOAuthFlow([
      { kind: "prompt", prompt: { type: "secret", message: "Key?" } },
      { kind: "notify", event: { type: "info", message: "m", links: [{ url: "https://h.example/ok" }] } },
      { kind: "hang" },
    ]);
    const s3 = start(fake3, { packageOwner: "pkg:acme" });
    s3.started.flow.resolveInput?.("ok");
    await flush();
    await flush();
    expect(toFlowStatus(s3.started.flow).links).toEqual([{ url: "https://h.example/ok" }]);
  });

  it("X7: cancel ends a package flow at once; a later resolve is not written", async () => {
    const fake = createFakeOAuthFlow([
      { kind: "wait", ms: 30 },
      { kind: "resolve" },
    ]);
    const { started, writeCredential } = start(fake, { packageOwner: "pkg:acme" });
    cancelFlow(started.flow);
    // record finished synchronously, before login settles
    expect(toFlowStatus(started.flow)).toMatchObject({ status: "error", error: "Cancelled" });
    await started.settled;
    expect(writeCredential).not.toHaveBeenCalled();
    expect(toFlowStatus(started.flow)).toMatchObject({ status: "error", error: "Cancelled" });
  });

  describe("X8: soft start timeout (package flows)", () => {
    afterEach(() => {
      vi.useRealTimers();
    });
    const slowPrompt = (ms: number) =>
      createFakeOAuthFlow([
        { kind: "wait", ms },
        { kind: "prompt", prompt: { type: "text", message: "Server?" } },
      ]);
    const begin = (fake: FakeOAuthFlow) =>
      beginFlow({
        provider: "acme-llm",
        loginFlow: fake,
        preAnswers: [],
        writeCredential: async () => {},
        notifyBridges: () => {},
        openBrowser: false,
        packageFlow: { owner: "pkg:acme", startTimeout: "soft" },
      });

    it("14 s: answers with the prompt", async () => {
      await loadPiDeviceId();
      vi.useFakeTimers();
      const result = begin(slowPrompt(14_000));
      await vi.advanceTimersByTimeAsync(14_100);
      const r = await result;
      expect(r.ok).toBe(true);
      if (r.ok) expect(toFlowStatus(r.flow).pending).toMatchObject({ kind: "text" });
    });

    it("16 s: answers at 15 s pending without a prompt; prompt reported later", async () => {
      await loadPiDeviceId();
      vi.useFakeTimers();
      const result = begin(slowPrompt(16_000));
      await vi.advanceTimersByTimeAsync(15_100);
      const r = await result;
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const early = toFlowStatus(r.flow);
      expect(early.status).toBe("pending");
      expect(early.pending).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1_500);
      expect(toFlowStatus(r.flow).pending).toMatchObject({ kind: "text", message: "Server?" });
    });
  });
});

// ── Optional prompts and message kind (package-provider-setup D7; test-plan #E48–#E50) ──
describe("optional prompts and message kind", () => {
  it("#E48 an allowEmpty prompt is reported optional (real pi composition of K8); one without it is not", async () => {
    const { loadKinds } = await import("../test-support/package-provider-kinds.js");
    const h = await loadKinds(["K8"]);
    try {
      const res = await h.app.inject({ method: "POST", url: "/api/package-providers/oauth-only/sign-in", payload: { method: "oauth" } });
      const { flowId } = JSON.parse(res.body);
      expect(toFlowStatus(getFlow(flowId)!).pending).toMatchObject({ kind: "select" });
      getFlow(flowId)!.resolveInput!("eu");
      await vi.waitFor(() => expect(getFlow(flowId)!.pending?.kind).toBe("text"));
      expect(toFlowStatus(getFlow(flowId)!).pending).toEqual({ kind: "text", message: "Organisation", optional: true });
    } finally {
      await h.close();
    }
    const plain = createFakeOAuthFlow([{ kind: "prompt", prompt: { type: "text", message: "Server address" } }] as FakeStep[]);
    const { started } = start(plain);
    await vi.waitFor(() => expect(started.flow.pending?.kind).toBe("text"));
    expect(toFlowStatus(started.flow).pending).toEqual({ kind: "text", message: "Server address" });
  });

  it("#E49 progress is marked and cleared at the next prompt; info is marked info", async () => {
    let next!: () => void;
    const gate = new Promise<void>((r) => { next = r; });
    const progress = {
      name: "P",
      login: async (i: any) => {
        i.notify({ type: "progress", message: "Checking…" });
        await gate;
        await i.prompt({ type: "text", message: "Code" });
        return { type: "oauth", access: "a", refresh: "r", expires: Date.now() + 3_600_000 } as never;
      },
    };
    const { started } = start(progress as never, { provider: "p-llm" });
    await vi.waitFor(() => expect(started.flow.message).toBe("Checking…"));
    expect(toFlowStatus(started.flow)).toMatchObject({ message: "Checking…", messageKind: "progress" });
    next();
    await vi.waitFor(() => expect(started.flow.pending?.kind).toBe("text"));
    const atPrompt = toFlowStatus(started.flow);
    expect(atPrompt.message).toBeUndefined();
    expect(atPrompt.messageKind).toBeUndefined();

    const info = {
      name: "I",
      login: async (i: any) => {
        i.notify({ type: "info", message: "Open the portal", links: [{ url: "https://portal.example/x", label: "Portal" }] });
        await new Promise(() => {}); // stays pending
        return {} as never;
      },
    };
    const second = start(info as never, { provider: "i-llm" });
    await vi.waitFor(() => expect(second.started.flow.message).toBe("Open the portal"));
    expect(toFlowStatus(second.started.flow)).toMatchObject({ messageKind: "info", links: [{ url: "https://portal.example/x" }] });
  });

  it("#E50 an empty answer posted to the flow input route reaches the login", async () => {
    const { loadKinds } = await import("../test-support/package-provider-kinds.js");
    const { oauthOnlyAnswers } = await import("../test-support/fake-provider-registrations.js");
    const { registerProviderAuthRoutes } = await import("../routes/provider-auth-routes.js");
    oauthOnlyAnswers.length = 0;
    const h = await loadKinds(["K8"], {}, (app) =>
      registerProviderAuthRoutes(app, {
        piGateway: { broadcast: vi.fn(), sendToSession: vi.fn(), getConnectedSessionIds: () => [] } as never,
        browserGateway: { broadcastToAll: vi.fn() } as never,
        oauthRegistry: [],
        oauthReady: Promise.resolve(),
      }),
    );
    try {
      const { flowId } = JSON.parse(
        (await h.app.inject({ method: "POST", url: "/api/package-providers/oauth-only/sign-in", payload: { method: "oauth" } })).body,
      );
      const input = (value: string) => h.app.inject({ method: "POST", url: `/api/provider-auth/flow/${flowId}/input`, payload: { value } });
      expect((await input("eu")).statusCode).toBe(202);
      await vi.waitFor(() => expect(getFlow(flowId)?.pending).toMatchObject({ kind: "text", optional: true }));
      expect((await input("")).statusCode).toBe(202);
      await vi.waitFor(() => expect(oauthOnlyAnswers).toEqual(["eu", ""]));
    } finally {
      await h.close();
    }
  });
});
