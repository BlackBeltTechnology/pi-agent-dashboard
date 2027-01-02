/** Soniox server half: every failure has its own reason, and no answer holds the key (test-plan #X2). See change: add-dictation-plugin. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type EngineServerHost, PrepareError } from "../../../shared/contract.js";
import { soniox } from "../../../shared/engines/index.js";
import { createSecretReader } from "../../secrets.js";
import { createSonioxServer } from "../soniox.js";

const KEY = "sk-test-123";
const REQUEST = { languages: ["hu"], settings: {} };

const credentials = (get: () => Promise<Record<string, unknown> | undefined>) => ({ get }) as never;
const withKey = credentials(async () => ({ value: KEY }));
const locked = credentials(async () => {
  throw Object.assign(new Error(`locked, near ${KEY}`), { code: "store_locked" });
});

function server(store: unknown, answer: typeof fetch, env: NodeJS.ProcessEnv = {}) {
  const fetchKey = vi.fn(answer);
  const host: EngineServerHost = { secret: createSecretReader(store as never, soniox, env), assets: () => ({ state: "ready" }), fetch: fetchKey, now: () => 0 };
  return { engine: createSonioxServer(host), fetchKey };
}
const answers = (status: number, body: unknown = { error_message: `bad key ${KEY}` }) => (async () => Response.json(body, { status })) as typeof fetch;
const reasonOf = async (p: Promise<unknown> | undefined) => {
  const err = await p?.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PrepareError);
  expect(JSON.stringify(err) + String(err)).not.toContain("sk-");
  return (err as PrepareError).reason;
};

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("Soniox preparation (#X2)", () => {
  it("asks for a single-use key that expires within a minute and is limited to 11 minutes", async () => {
    const { engine, fetchKey } = server(withKey, answers(201, { api_key: "temp", expires_at: "x" }));
    expect(await engine.prepare?.(REQUEST)).toEqual({ key: "temp" });
    const [url, init] = fetchKey.mock.calls[0]!;
    expect(url).toBe("https://api.soniox.com/v1/auth/temporary-api-key");
    expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(String(init?.body))).toEqual({ usage_type: "transcribe_websocket", single_use: true, expires_in_seconds: 60, max_session_duration_seconds: 660 });
    expect(await engine.status(REQUEST)).toEqual({ state: "ready", keySource: "store" });
  });

  it("no key: needs-key, nothing asked", async () => {
    const { engine, fetchKey } = server(
      credentials(async () => undefined),
      answers(201),
    );
    expect(await engine.status(REQUEST)).toEqual({ state: "needs-key" });
    expect(await reasonOf(engine.prepare?.(REQUEST))).toBe("needs-key");
    expect(fetchKey).not.toHaveBeenCalled();
  });

  it("store locked: says so, unless the environment has a key", async () => {
    const { engine, fetchKey } = server(locked, answers(201, { api_key: "temp" }));
    expect(await engine.status(REQUEST)).toEqual({ state: "error", reason: "store-locked" });
    expect(await reasonOf(engine.prepare?.(REQUEST))).toBe("store-locked");
    expect(fetchKey).not.toHaveBeenCalled();
    const env = server(locked, answers(201, { api_key: "temp" }), { SONIOX_API_KEY: KEY });
    expect(await env.engine.status(REQUEST)).toEqual({ state: "ready", keySource: "environment" });
  });

  it.each([
    [401, "key-refused"],
    [403, "key-lacks-permission"],
    [402, "quota-exceeded"],
    [429, "quota-exceeded"],
    [500, "provider-unreachable"],
  ])("provider %i: %s, also in status until an attempt succeeds", async (status, reason) => {
    let now = status;
    const { engine } = server(withKey, async () => Response.json({ api_key: "temp" }, { status: now }));
    expect(await reasonOf(engine.prepare?.(REQUEST))).toBe(reason);
    expect(await engine.status(REQUEST)).toEqual({ state: "error", reason, keySource: "store" });
    now = 201;
    await engine.prepare?.(REQUEST);
    expect(await engine.status(REQUEST)).toMatchObject({ state: "ready" });
  });

  it("a provider that hangs is given up on", async () => {
    vi.useRealTimers();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => AbortSignal.abort(new DOMException("late", "TimeoutError")));
    const { engine } = server(withKey, (_url, init) => new Promise((_, reject) => (init?.signal?.aborted ? reject(init.signal.reason) : undefined)));
    expect(await reasonOf(engine.prepare?.(REQUEST))).toBe("provider-unreachable");
    expect(timeout).toHaveBeenCalledWith(8_000);
    timeout.mockRestore();
  });
});
