/**
 * A31 (task 7.7, seam: browser WS gateway unknown-type path): a stale cached
 * tab still sending the deleted role verbs (`role_set`, `role_preset_load`,
 * `request_roles`) is contained — no throw, the socket stays open, a following
 * valid `request_models` is still served (forwarded to the session bridge),
 * `providers.json` is untouched, and the error-log count equals the generic
 * unknown-type baseline. See change: extract-roles-from-core (D6, P7).
 */
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryEventStore } from "../../persistence/memory-event-store.js";
import type { PiGateway } from "../../pi/pi-gateway.js";
import { createMemorySessionManager } from "../../session/memory-session-manager.js";
import { createBrowserGateway } from "../browser-gateway.js";

function makeFakeWs() {
  const ws = new EventEmitter() as EventEmitter & {
    send: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
    readyState: number;
    OPEN: number;
  };
  ws.send = vi.fn();
  ws.close = vi.fn();
  ws.readyState = 1;
  ws.OPEN = 1;
  return ws;
}

function makeStubPiGateway(): PiGateway {
  return {
    start: vi.fn(),
    stop: vi.fn(),
    sendToSession: vi.fn(),
    getConnectedSessionIds: vi.fn(() => []),
    hasSession: vi.fn(() => false),
    onEvent: vi.fn(),
  } as unknown as PiGateway;
}

/** One connected browser socket; returns its sender + the stubs. */
function connect() {
  const piGateway = makeStubPiGateway();
  const gateway = createBrowserGateway(createMemorySessionManager(), createMemoryEventStore(() => false), piGateway);
  const ws = makeFakeWs();
  gateway.wss.emit("connection", ws, {});
  const send = async (msg: object) => {
    ws.emit("message", Buffer.from(JSON.stringify(msg)));
    await new Promise((r) => setImmediate(r));
  };
  return { ws, piGateway, send };
}

let home: string;
let file: string;
let errors: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "a31-home-"));
  file = path.join(home, ".pi", "agent", "providers.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ providers: { p: { apiKey: "k" } }, roles: { fast: "a/b" }, activePreset: null }));
  vi.spyOn(os, "homedir").mockReturnValue(home);
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(home, { recursive: true, force: true });
});

describe("A31: stale-client role verbs take the unknown-type path", () => {
  it("baseline + each removed verb: no throw, socket open, request_models still served, file unchanged, same error count", async () => {
    /** Connect, send `frames` then a valid `request_models`; returns the socket, forwards and error-log count. */
    const run = async (frames: object[]) => {
      errors.mockClear();
      const { ws, piGateway, send } = connect();
      for (const frame of frames) await expect(send(frame)).resolves.toBeUndefined();
      await send({ type: "request_models", sessionId: "s1" });
      const forwarded = (piGateway.sendToSession as ReturnType<typeof vi.fn>).mock.calls.map((c) => (c[1] as { type: string }).type);
      return { ws, forwarded, errorCount: errors.mock.calls.length };
    };

    // Generic unknown-type baseline: the same number of never-known frame types.
    const baseline = await run([1, 2, 3].map((i) => ({ type: `brand_new_unknown_type_${i}`, sessionId: "s1" })));

    const before = fs.readFileSync(file);
    const stale = await run([
      { type: "role_set", sessionId: "s1", role: "fast", modelId: "x/y" },
      { type: "role_preset_load", sessionId: "s1", presetName: "Proxy" },
      { type: "request_roles", sessionId: "s1" },
    ]);

    expect(stale.ws.readyState).toBe(stale.ws.OPEN);
    expect(stale.ws.close).not.toHaveBeenCalled();
    expect(stale.forwarded).toEqual(["request_models"]);
    expect(fs.readFileSync(file).equals(before)).toBe(true);
    expect(stale.errorCount).toBe(baseline.errorCount);
    expect(baseline.forwarded).toEqual(["request_models"]);
  });
});
