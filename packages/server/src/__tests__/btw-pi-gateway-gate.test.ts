/**
 * The side-thread gate at the ONE server send point, `piGateway.sendToSession`
 * (real gateway + real sockets): every sender — browser, REST, plugin, initial
 * prompt — funnels through it, so a `/btw` prompt never reaches a bridge that
 * did not report `capabilities.btw === 1`, whichever caller forgot its own
 * pre-check. Also pins `session_register.capabilities` normalisation.
 *
 * Socket glue follows `pi-gateway-duplicate-register.test.ts`.
 * See change: add-btw-side-thread (task 4.1, design D2).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { createPiGateway } from "../pi/pi-gateway.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("piGateway.sendToSession — side-thread gate", () => {
  let gateway: ReturnType<typeof createPiGateway> | undefined;
  const sockets: WebSocket[] = [];

  afterEach(() => {
    for (const ws of sockets.splice(0)) ws.terminate();
    gateway?.stop();
    gateway = undefined;
    vi.restoreAllMocks();
  });

  async function bridge(id: string, capabilities?: unknown) {
    const sessionManager = createMemorySessionManager();
    if (!gateway) {
      gateway = createPiGateway(sessionManager, { pingInterval: 0 });
      gateway.start(0, "127.0.0.1");
      for (let i = 0; i < 200 && typeof gateway.address() !== "number"; i++) await delay(10);
    }
    const port = gateway.address() as number;
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    sockets.push(ws);
    const received: Array<Record<string, any>> = [];
    ws.on("message", (raw) => {
      try { received.push(JSON.parse(raw.toString())); } catch { /* */ }
    });
    await new Promise<void>((resolve, reject) => {
      ws.on("open", () => resolve());
      ws.on("error", reject);
    });
    ws.send(JSON.stringify({ type: "session_register", sessionId: id, cwd: "/tmp/btw-gate", source: "tui", ...(capabilities !== undefined ? { capabilities } : {}) }));
    await delay(120);
    return { ws, received, prompts: () => received.filter((m) => m.type === "send_prompt") };
  }

  const prompt = (id: string, text: string) => ({ type: "send_prompt" as const, sessionId: id, text });

  it("refuses `/btw…` prompts to a bridge without the capability (returns false, nothing on the wire); plain prompts pass", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const b = await bridge("old");
    for (const text of ["/btw hello", "/btw", "/btw:inject", "  /btw:summarize x", "/btw:bogus"]) {
      expect(gateway!.sendToSession("old", prompt("old", text)), text).toBe(false);
    }
    expect(gateway!.sendToSession("old", prompt("old", "/btwx not ours"))).toBe(true);
    expect(gateway!.sendToSession("old", prompt("old", "hello"))).toBe(true);
    await delay(100);
    expect(b.prompts().map((m) => m.text)).toEqual(["/btwx not ours", "hello"]);
  });

  it("forwards `/btw…` prompts once the bridge registered with btw:1, and only for exactly 1", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const ok = await bridge("cap", { btw: 1 });
    const loose = await bridge("loose", { btw: true });
    const junk = await bridge("junk", "yes");
    expect(gateway!.sendToSession("cap", prompt("cap", "/btw why?"))).toBe(true);
    expect(gateway!.sendToSession("loose", prompt("loose", "/btw why?"))).toBe(false);
    expect(gateway!.sendToSession("junk", prompt("junk", "/btw why?"))).toBe(false);
    await delay(100);
    expect(ok.prompts().map((m) => m.text)).toEqual(["/btw why?"]);
    expect(loose.prompts()).toHaveLength(0);
    expect(junk.prompts()).toHaveLength(0);
  });

  it("an unknown session id is refused for `/btw…` and not found for anything else", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await bridge("some");
    expect(gateway!.sendToSession("ghost", prompt("ghost", "/btw hi"))).toBe(false);
    expect(gateway!.sendToSession("ghost", prompt("ghost", "hi"))).toBe(false);
  });

  it("does not log the prompt text when it refuses", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await bridge("quiet");
    gateway!.sendToSession("quiet", prompt("quiet", "/btw SECRET-QUESTION"));
    expect(warn).toHaveBeenCalled();
    expect(warn.mock.calls.flat().join(" ")).not.toContain("SECRET-QUESTION");
  });
});
